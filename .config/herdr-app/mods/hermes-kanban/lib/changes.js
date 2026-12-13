// Change detection: the stamp that tells when a board may have changed, the diff of two boards, the title bar dot and
// the toast texts. Pure functions.
import { taskKey } from "./board.js";
import { NEEDS_YOU } from "./view.js";

// Modification time (nanoseconds) and size of each board's database and its WAL: the default board's in ~/.hermes, the
// others' in ~/.hermes/kanban/boards/<slug>/ (Hermes boards, Dux). Cheap to read, and the content is never opened.
// Needs GNU find (-printf); a missing WAL is normal. One line per file: "<slug>/<file> <mtime> <size>".
export const STAMP_SCRIPT = `find "$HOME/.hermes" -maxdepth 1 \\( -name kanban.db -o -name kanban.db-wal \\) -printf 'default/%f %T@ %s\\n'
if [ -d "$HOME/.hermes/kanban/boards" ]; then
  find "$HOME/.hermes/kanban/boards" -mindepth 2 -maxdepth 2 \\( -name kanban.db -o -name kanban.db-wal \\) -printf '%P %T@ %s\\n'
fi
exit 0`;

const FILES = ["kanban.db", "kanban.db-wal"];
// Per board, its sorted, normalized lines as one string, so two stamps compare with ===: { slug: stamp }. Null when
// the default kanban.db is missing: no Hermes here. A board without its own kanban.db has no stamp.
export function parseStamps(stdout) {
  const by = {};
  for (const line of String(stdout).split("\n")) {
    const p = line.trim().split(/\s+/);
    if (p.length !== 3) continue;
    const cut = p[0].indexOf("/"), slug = p[0].slice(0, cut), file = p[0].slice(cut + 1);
    if (cut <= 0 || !FILES.includes(file)) continue;
    // An empty WAL's time moves with every reader's checkpoint on some setups, while nothing changed: it counts only by size.
    (by[slug] ??= []).push(file === "kanban.db-wal" && p[2] === "0" ? `${file} - 0` : `${file} ${p[1]} ${p[2]}`);
  }
  if (!by.default?.some((l) => l.startsWith("kanban.db "))) return null;
  return Object.fromEntries(Object.entries(by).filter(([, l]) => l.some((x) => x.startsWith("kanban.db "))).map(([k, l]) => [k, l.sort().join("\n")]));
}

const CYCLING = "block_unblock_cycling";

// What happened between two snapshots. No previous snapshot sets the baseline: nothing is reported. Tasks are matched
// by machine and ID together. A task missing from the previous snapshot counts as a change from nothing, so one created
// already blocked, or created and finished within one poll, still reports. One change per task: failed (it carries the
// reason) before needs_you before done.
export function diffBoards(prev, next) {
  if (!prev) return [];
  const before = new Map(prev.tasks.map((t) => [taskKey(t), t]));
  const out = [];
  for (const t of next.tasks) {
    const old = before.get(taskKey(t)) ?? { status: null, failures: 0, warnings: [] };
    const change = (kind, text) => out.push({ machine: t.machine, board: t.board ?? null, id: t.id, title: t.title, agent: t.assignee, kind, text, failure: t.failure });
    if (t.failures > old.failures) change("failed", "failed");
    else if (t.status !== old.status && NEEDS_YOU.includes(t.status)) change("needs_you", t.status);
    else if (t.warnings.includes(CYCLING) && !old.warnings.includes(CYCLING)) change("needs_you", "keeps cycling between blocked and unblocked");
    else if (t.status !== old.status && t.status === "done") change("done", "done");
  }
  return out;
}

// Red for whatever needs you or failed, as the dot and the strip; green for done. No yellow.
const TOAST = {
  needs_you: { verb: "te espera", level: "error" },
  done: { verb: "terminó", level: "success" },
  failed: { verb: "falló", level: "error" },
};

// In single agent mode the instance is the subject and no agent is named: "sinope-hermes te espera".
// Dux: the board goes with the machine ("sinope-hermes · forja"), since one Hermes keeps several.
const SINGLE = { needs_you: (m) => `${m} te espera`, done: (m) => `${m}: tarea terminada`, failed: (m) => `${m}: tarea fallida` };
export function toastOf(change, { single = false } = {}) {
  const { verb, level } = TOAST[change.kind];
  const body = change.kind === "failed" && change.failure ? `${change.title}: ${change.failure}` : change.title;
  const where = change.board ? `${change.machine} · ${change.board}` : change.machine;
  const title = single ? SINGLE[change.kind](where) : `${where}: ${change.agent || "una tarea"} ${verb}`;
  return { title, body, level };
}

// The dot over all visible instances, from what is new and not seen yet (countUnseen): red for a needs-you event
// (blocked, review, a block loop, a failure), else green for a finished task, else none. No count, nothing for running
// agents, nothing for a task that just stays blocked.
export function dotOf(unseen) {
  const all = Object.values(unseen ?? {});
  if (all.some((u) => u?.needs > 0)) return { tone: "red" };
  if (all.some((u) => u?.done > 0)) return { tone: "green" };
  return { tone: null };
}

// What one watcher pass tells the person: the toasts their switches allow (failed follows "needs you") and at most one
// sound, herdr's "blocked" before its "done". Sounds have their own switches, independent of the toasts.
export function alertsOf(changes, settings) {
  const urgent = (c) => c.kind !== "done";
  const toasts = changes.filter((c) => settings?.[urgent(c) ? "toast.needs_you" : "toast.done"] === true);
  let sound = null;
  if (settings?.["sound.needs_you"] === true && changes.some(urgent)) sound = "blocked";
  else if (settings?.["sound.done"] === true && changes.some((c) => !urgent(c))) sound = "done";
  return { toasts, sound };
}

// What happened per machine since its panel was last opened: needs-you events (needs_you and failed) and finished
// tasks. Only visible machines keep counts, so a machine whose last space closed loses its dot too. The panel's mark
// "seen" zeroes a machine (watcher.js).
const count = (n) => (Number.isInteger(n) && n >= 0 ? n : null);
export function countUnseen(unseen, changes, machines) {
  const out = {};
  for (const m of machines) {
    const u = unseen?.[m], needs = count(u?.needs), done = count(u?.done);
    if (needs !== null && done !== null) out[m] = { needs, done };
  }
  for (const c of changes) {
    if (!machines.includes(c.machine)) continue;
    const u = out[c.machine] ??= { needs: 0, done: 0 };
    if (c.kind === "done") u.done += 1; else u.needs += 1;
  }
  return out;
}

// One pass of the counts: a machine whose mark "seen" (Record<machine, at>, one per machine, written by the panel)
// is new since the last pass starts from zero; the instances a panel shows now (`shown`, shownMachines) collect
// nothing, so their dot never flashes. Returns the counts and the marks handled.
export function nextUnseen({ unseen, seen, seenAt, shown, changes, machines }) {
  let out = { ...(unseen ?? {}) };
  const marks = seen && typeof seen === "object" && !Array.isArray(seen) ? seen : {};
  for (const [m, at] of Object.entries(marks)) if (at !== seenAt?.[m]) out[m] = { needs: 0, done: 0 };
  out = countUnseen(out, changes.filter((c) => !(shown ?? []).includes(c.machine)), machines);
  return { unseen: out, seenAt: { ...marks } };
}

// hermes-kanban.shown: Record<copy, { machine, at }>, one entry per panel copy (a panel can show in several windows
// and layouts). A copy writes only when its machine changes, and renews its time at most every SHOWN_RENEW_MS; an
// entry older than SHOWN_TTL_MS belongs to a copy that is gone. shownNext gives the record to write, or null for none.
const SHOWN_RENEW_MS = 30000, SHOWN_TTL_MS = 120000;
const fresh = (e, now) => e && typeof e === "object" && typeof e.machine === "string" && typeof e.at === "number" && now - e.at <= SHOWN_TTL_MS;
export function shownNext(record, copy, machine, now) {
  const mine = record?.[copy];
  if (machine == null) {
    if (!mine) return null;
    const { [copy]: _gone, ...rest } = record;
    return rest;
  }
  if (mine?.machine === machine && now - mine.at < SHOWN_RENEW_MS) return null;
  const others = Object.fromEntries(Object.entries(record ?? {}).filter(([k, e]) => k !== copy && fresh(e, now)));
  return { ...others, [copy]: { machine, at: now } };
}
// The machines a panel copy shows now: those of the fresh entries.
export const shownMachines = (record, now) => [...new Set(Object.values(record ?? {}).filter((e) => fresh(e, now)).map((e) => e.machine))];

// The record with that machine's counts zeroed, for the panel and the button to clear its dot at once (the watcher
// zeroes it again at its next pass from the seen mark); null when nothing is there to clear.
export function clearUnseen(unseen, machine) {
  const u = unseen?.[machine];
  if (!u || ((u.needs ?? 0) === 0 && (u.done ?? 0) === 0)) return null;
  return { ...unseen, [machine]: { needs: 0, done: 0 } };
}

// An unseen needs-you event on that machine: its red strip in the panel of another instance.
export const needsYou = (unseen, machine) => unseen?.[machine]?.needs > 0;

// The Dock badge: one marker without a number while a needs-you event is unseen, else none (null clears it).
const BADGE = "•";
export function badgeOf(unseen) {
  return Object.values(unseen ?? {}).some((u) => u?.needs > 0) ? BADGE : null;
}
