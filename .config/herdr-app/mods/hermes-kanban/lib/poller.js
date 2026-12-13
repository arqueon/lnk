// The poller: one state per visible machine, polled on its own beat (poll_seconds). Each poll first reads the cheap
// stamp of kanban.db; /board (then, after a 200, /diagnostics for the problems count) follows only when the stamp
// changed, when a refresh was asked, and every FULL_EVERY as a safety net. /api/status, /workflow and /orchestration
// come at the start, after an error and every META_EVERY. The probe runs only on trouble (401 or gateway down), never
// in normal operation. Boards are kept unfiltered, as Hermes returns them; filters belong to the view.
//
// Changes are reported against the last good board of the same machine. A machine's first board, also after it left
// the list and came back, only sets the baseline. A failed poll keeps the last snapshot and reports nothing.
// A new poller (a new button copy after a Herdr restart, a mod update or a lease takeover) may get `seed`: the
// snapshots the previous copy shared (hermes-kanban.boards). A seeded machine continues from that snapshot, so what
// changed in the gap between the two copies reports once, against the last board anyone reported. A seed counts only
// when it is at most SEED_MAX_AGE_MS old, only for a machine visible at the first tick, and only once.
// Dependencies are injected: api (createApi), run (exec of a { cmd, args, opts } spec), now, settings, seed, and
// boardOf(machine): the board the panel picked there (lib/boards.js), or null.
//
// Dux: a Hermes keeps several boards (default, forja, microcredenciales…), each in its own kanban.db. The stamp lists
// them all. The snapshot shows one: the picked board (snap.boardSlug, snap.board), with the list of boards and their
// counts (snap.boards) for the selector. The other boards are watched too, for the toasts and the dot: each one is
// fetched only when its stamp changed, and its first board sets the baseline. Switching the shown board continues from
// that board's last state, so a switch reports nothing by itself. All the requests of one poll go out together: one
// process on the bridge.
// Transport: access.transport auto uses HTTP with the mod's key (gated) or the web app's token (open); when the
// gateway asks for a session and refuses (401), or does not answer, the bridge is tried and, when it reads the board,
// kept for that machine (mode "bridge"). http never uses the bridge, bridge always does.
import { checkBoard, checkWorkflow, normalizeBoard, normalizeBoards, normalizeStatus, normalizeWorkflow, problemIds } from "./board.js";
import { STAMP_SCRIPT, diffBoards, parseStamps } from "./changes.js";
import { pickBoard } from "./boards.js";
import { PROBE_SCRIPT, accessState, parseProbe, scriptSpec } from "./setup.js";
import { SETTINGS } from "./settings.js";

export const FULL_EVERY = 300000;
export const META_EVERY = 300000;
// 10 minutes: well past the lease's 3 minutes plus a Herdr restart, so a quick restart or a mod update loses nothing;
// short enough that a copy starting after a long pause (the Mac asleep, Herdr closed) does not toast old news.
export const SEED_MAX_AGE_MS = 600000;
// The panel's refresh waits this long for a poll before it says that none came.
export const REFRESH_WAIT_MS = 30000;

const PACES = SETTINGS.find((s) => s.key === "poll_seconds");
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const message = (e) => String(e?.message ?? e);

function blank(machine) {
  return {
    machine, at: 0, board: null, boardSlug: null, boards: null, status: null, workflow: null, defaultAssignee: "", resolvedAssignee: "", mode: null, problems: null, problemIds: null,
    access: { state: "unknown" }, error: null, unsupported: null, hermes: false,
  };
}

const paceOf = (values) => {
  const s = values?.poll_seconds;
  return (PACES.choices.includes(s) ? s : PACES.default) * 1000;
};

// How long ago the snapshot's last poll was, when that is longer than three of its paces (no poll came: the copy that
// polls stopped, or another one has not taken over yet), else null.
export function staleFor(snap, now, values) {
  if (!isObj(snap) || typeof snap.at !== "number") return null;
  const age = now - snap.at;
  return age > 3 * (snap.hermes ? paceOf(values) : META_EVERY) ? age : null;
}

// The refresh button for `machine`: "busy" while its refresh `r` ({ machine, at }) waits for a poll, "nopoll" when
// none came within REFRESH_WAIT_MS, null otherwise.
export function refreshState(r, machine, snap, now) {
  if (!r || !machine || r.machine !== machine || (snap?.at ?? 0) >= r.at) return null;
  return now - r.at < REFRESH_WAIT_MS ? "busy" : "nopoll";
}

// A shared snapshot of `machine` that a new poller may continue from: its own machine and tasks, a board of the
// poller's shape (or none), and at most SEED_MAX_AGE_MS old (a stamp in the future counts as too old).
function seedOf(snap, machine, t) {
  if (!isObj(snap) || snap.machine !== machine || typeof snap.at !== "number" || snap.at > t || t - snap.at > SEED_MAX_AGE_MS) return null;
  if (snap.board !== null && !(isObj(snap.board) && Array.isArray(snap.board.tasks) && snap.board.tasks.every((x) => isObj(x) && x.machine === machine && typeof x.id === "string" && Array.isArray(x.warnings)))) return null;
  return { ...blank(machine), ...snap };
}

export function createPoller({ api, run, now, settings, seed, boardOf = () => null }) {
  const states = new Map();
  // Set only by a new /api/status or a gateway found down; never cleared when a machine leaves the list.
  const modes = new Map();
  // The previous copy's snapshots, until the first tick takes or drops them.
  let seeds = isObj(seed) ? seed : null;

  const pace = () => paceOf(settings());

  function due(st, t) {
    if (!st.snap || st.fullDue) return true;
    return t - st.lastPoll >= (st.snap.hermes ? pace() : META_EVERY);
  }

  async function probe(machine) {
    try {
      const r = await run(scriptSpec(machine, PROBE_SCRIPT, [], 15000));
      return parseProbe(r?.stdout);
    } catch {
      return null;
    }
  }

  const transport = () => {
    const v = settings()?.["access.transport"];
    return v === "http" || v === "bridge" ? v : "auto";
  };

  // One poll of one machine: the next snapshot and the changes it brings. Never throws.
  async function poll(machine, st) {
    const t = now();
    const snap = { ...(st.snap ?? blank(machine)), at: t };
    const done = (changes = []) => ({ snap, changes });
    const failed = (error) => {
      snap.error = error;
      st.metaDue = true;
      return done();
    };
    try {
      const stamped = await run(scriptSpec(machine, STAMP_SCRIPT, [], 15000));
      const stamps = parseStamps(stamped?.stdout ?? "");
      if (stamps === null) {
        // No kanban.db: no Hermes here (now). Its old data goes, so a later Hermes starts with a new baseline.
        Object.assign(st, { stamps: {}, others: {}, rawStatus: null, metaDue: true, fullDue: false, bridge: false });
        return { snap: { ...blank(machine), at: t }, changes: [] };
      }
      snap.hermes = true;
      const how = transport();

      const meta = st.metaDue || !modes.get(machine) || t - st.lastMeta >= META_EVERY;
      if (meta) {
        const s = await api.status(machine);
        if (s.code !== 200 || !isObj(s.json)) {
          st.rawStatus = null;
          snap.status = null;
          // The bridge needs no gateway: the board stays readable while it is down, when the bridge reads it.
          const tried = how === "http" ? null : (await api.many(machine, [["/boards"]], "bridge"))[0];
          if (tried?.code !== 200) {
            modes.set(machine, null);
            snap.mode = null;
            snap.access = accessState({ status: null, probe: await probe(machine), statsCode: 0 });
            return failed(`gateway down${s.error ? `: ${s.error}` : ` (HTTP ${s.code})`}`);
          }
          st.bridge = true;
          const list = normalizeBoards(tried.json);
          if (list) snap.boards = list;
        } else {
          st.rawStatus = s.json;
          snap.status = normalizeStatus(s.json);
        }
      }
      const mode = how === "bridge" || (how === "auto" && st.bridge) ? "bridge" : snap.status?.gated ? "gated" : snap.status ? "open" : null;
      if (!mode) return failed("gateway down");
      modes.set(machine, mode);
      snap.mode = mode;

      // The board list first when none is known yet: the pick needs it.
      let viaBridge = mode === "bridge";
      const ask = async (reqs) => {
        let r = await api.many(machine, reqs, viaBridge ? "bridge" : mode);
        if (!viaBridge && how === "auto" && mode === "gated" && r.some((x) => x.code === 401)) {
          const b = await api.many(machine, reqs, "bridge");
          if (b.every((x) => x.code !== 0)) { viaBridge = true; st.bridge = true; modes.set(machine, "bridge"); snap.mode = "bridge"; r = b; }
        }
        return r;
      };
      const takeList = (r) => {
        if (r?.code !== 200) return;
        const list = normalizeBoards(r.json);
        if (list) snap.boards = list;
      };
      if (!Array.isArray(snap.boards)) {
        const [l] = await ask([["/boards"]]);
        if (l.code === 401) return unauthorized(machine, st, snap, done);
        if (l.code !== 200) return failed(l.error || `HTTP ${l.code}`);
        takeList(l);
      }

      const slugs = Object.keys(stamps);
      const active = pickBoard(boardOf(machine), snap.boards, settings()?.["board.default"]);
      st.others ??= {};
      for (const k of Object.keys(st.others)) if (!slugs.includes(k)) delete st.others[k];
      // A switch: the board shown so far joins the watched ones, the new one continues from its last state.
      if (snap.boardSlug !== active) {
        if (snap.boardSlug && snap.board) st.others[snap.boardSlug] = snap.board;
        snap.board = st.others[active] ?? null;
        delete st.others[active];
        snap.boardSlug = active;
        snap.problems = null;
        snap.problemIds = null;
        st.fullDue = true;
      }
      const changed = (k) => stamps[k] !== st.stamps?.[k];
      const full = meta || st.fullDue || changed(active) || t - st.lastFull >= FULL_EVERY || snap.board === null;
      const others = slugs.filter((k) => k !== active && (changed(k) || !st.others[k]));
      const list = meta || slugs.some(changed);

      const reqs = [];
      if (full) reqs.push(["/board", active], ["/diagnostics?severity=warning", active]);
      if (meta) reqs.push(["/workflow", active], ["/orchestration", active]);
      for (const k of others) reqs.push(["/board", k]);
      if (list) reqs.push(["/boards"]);
      if (!reqs.length) {
        snap.error = null;
        return done();
      }
      const res = await ask(reqs);
      let i = 0;
      const next = () => res[i++];
      const changes = [];

      if (full) {
        st.fullDue = false;
        const b = next(), d = next();
        if (b.code === 401) return unauthorized(machine, st, snap, done);
        if (b.code !== 200) return failed(b.error || `HTTP ${b.code}`);
        snap.access = accessState({ status: st.rawStatus ?? { auth_required: false }, probe: null, statsCode: 200 });
        snap.error = null;
        (st.stamps ??= {})[active] = stamps[active];
        st.lastFull = t;
        if (checkBoard(b.json)) {
          const nb = normalizeBoard(b.json, machine, active);
          changes.push(...diffBoards(snap.board, nb));
          snap.board = nb;
          snap.unsupported = null;
        } else {
          snap.board = null;
          snap.unsupported = `Hermes ${snap.status?.version ?? "?"} not supported yet`;
        }
        snap.problemIds = d.code === 200 ? problemIds(d.json) : null;
        snap.problems = snap.problemIds ? snap.problemIds.length : null;
      }
      if (meta) {
        const w = next(), o = next();
        if (w.code === 200 && checkWorkflow(w.json)) snap.workflow = normalizeWorkflow(w.json);
        // default_assignee: what the dispatcher gives unassigned ready tasks (kanban.default_assignee, often unset).
        // resolved_default_assignee: the instance's default agent as Hermes' own board shows and assigns it (the
        // configured one, else the active profile, which may itself be called "default").
        if (o.code === 200 && isObj(o.json)) {
          const str = (v) => (typeof v === "string" ? v.trim() : "");
          snap.defaultAssignee = str(o.json.default_assignee);
          snap.resolvedAssignee = str(o.json.resolved_default_assignee) || snap.defaultAssignee;
        }
        st.metaDue = false;
        st.lastMeta = t;
      }
      for (const k of others) {
        const b = next();
        if (b.code !== 200 || !checkBoard(b.json)) continue;
        const nb = normalizeBoard(b.json, machine, k);
        changes.push(...diffBoards(st.others[k] ?? null, nb));
        st.others[k] = nb;
        (st.stamps ??= {})[k] = stamps[k];
      }
      if (list) takeList(next());
      if (!full) snap.error = null;
      return done(changes);
    } catch (e) {
      return failed(message(e));
    }
  }

  // A 401 that the bridge could not answer either: what access needs (the probe tells), as before the bridge.
  async function unauthorized(machine, st, snap, done) {
    snap.access = accessState({ status: st.rawStatus, probe: await probe(machine), statsCode: 401 });
    snap.error = null;
    st.metaDue = true;
    return done();
  }

  return {
    async tick(machines) {
      const list = [...new Set(machines)];
      for (const m of [...states.keys()]) if (!list.includes(m)) states.delete(m);
      const t = now();
      const first = seeds;
      seeds = null;
      const results = await Promise.all(list.map(async (m) => {
        let st = states.get(m);
        if (!st) states.set(m, st = { snap: first && Object.hasOwn(first, m) ? seedOf(first[m], m, t) : null, stamps: {}, others: {}, rawStatus: null, lastPoll: 0, lastFull: 0, lastMeta: 0, metaDue: true, fullDue: false, busy: false, bridge: false });
        if (st.busy || !due(st, t)) return [];
        st.busy = true;
        st.lastPoll = t;
        try {
          const r = await poll(m, st);
          if (states.get(m) !== st) return []; // it left the list while being polled
          st.snap = r.snap;
          return r.changes;
        } finally {
          st.busy = false;
        }
      }));
      const snapshots = {};
      for (const m of list) {
        const snap = states.get(m)?.snap;
        if (snap) snapshots[m] = snap;
      }
      return { snapshots, changes: results.flat() };
    },
    refresh(machine) {
      const st = states.get(machine);
      if (st) st.fullDue = true;
    },
    // The access mode of a machine from its last /api/status, for createApi: "gated", "open", "bridge" or null. It outlives the
    // machine leaving the list, so an open overlay can still act on its task.
    mode: (machine) => modes.get(machine) ?? null,
  };
}
