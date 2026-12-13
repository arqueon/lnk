// The Hermes Kanban API of one instance, as plain calls. Every call names its machine first and goes only there
// (exec on: machine); an action on a task takes the machine and the board from the task, never from the focus. exec is
// injected (herdr's exec in the mod, a fake in tests). Kanban calls carry board=<slug> (Dux: one board per call, picked
// in the panel, never a fixed "default"); /api/status is public and goes without key and board. Hard delete
// (DELETE /tasks/{id}) is deliberately missing: archiving is a PATCH.
// Transports per machine (mode(machine)): "gated" and "open" go through curl to the gateway, "bridge" runs Hermes'
// own router in-process on the machine (lib/request.js bridgeSpec), several requests in one process.

import { BASE, KANBAN, parseResponse, requestSpec, withBoard, bridgeSpec, parseBridge } from "./request.js";
import { normalizeTask, problemCount } from "./board.js";
import { cleanAuthor } from "./author.js";

export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const MODES = new Set(["gated", "open", "bridge"]);

function needMachine(machine) {
  if (typeof machine !== "string" || !machine) throw new Error("a Hermes call needs a machine");
}

// Checked before the URL is built, and encoded anyway: an ID never reaches the path or the query unchecked.
function idPath(id) {
  if (typeof id !== "string" || !SAFE_ID.test(id)) throw new Error("unsafe task id");
  return encodeURIComponent(id);
}

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));
const failedAll = (n, e) => Array.from({ length: n }, () => ({ code: 0, json: null, error: String(e?.message ?? e) }));

export function createApi(exec, mode) {
  // Synchronous checks first (they throw before any request), then the request.
  function send(machine, reqMode, method, url, body) {
    if (reqMode === "bridge") return sendMany(machine, [{ method, url, body }]).then((r) => r[0]);
    const spec = requestSpec(machine, { mode: reqMode, method, url, body });
    return Promise.resolve()
      .then(() => exec(spec.cmd, spec.args, spec.opts))
      .then(parseResponse, (e) => ({ code: 0, json: null, error: String(e?.message ?? e) }));
  }
  function sendMany(machine, requests) {
    const spec = bridgeSpec(machine, requests);
    return Promise.resolve()
      .then(() => exec(spec.cmd, spec.args, spec.opts))
      .then((r) => parseBridge(r, requests.length), (e) => failedAll(requests.length, e));
  }
  function modeOf(machine) {
    needMachine(machine);
    const m = mode(machine);
    if (!MODES.has(m)) throw new Error(`no access mode for ${machine}`);
    return m;
  }
  const url = (path, board) => `${BASE}${KANBAN}${withBoard(path, board)}`;
  function kanban(machine, method, path, body, board) {
    return send(machine, modeOf(machine), method, url(path, board), body);
  }
  const withTask = (machine, board) => (r) => ({ ...r, task: normalizeTask(r.json?.task, machine, board) });

  const api = {
    status(machine) {
      needMachine(machine);
      return send(machine, "none", "GET", `${BASE}/api/status`);
    },
    // Several GETs at once: one bridge process, or parallel curls. reqs: [[path, board?]] → [{ code, json, error }].
    // `force` overrides the machine's mode (the poller tries the bridge before it switches to it).
    many(machine, reqs, force = null) {
      const m = force ?? modeOf(machine);
      if (!reqs.length) return Promise.resolve([]);
      if (m === "bridge") return sendMany(machine, reqs.map(([path, board]) => ({ method: "GET", url: url(path, board) })));
      return Promise.all(reqs.map(([path, board]) => send(machine, m, "GET", url(path, board))));
    },
    boards: (machine) => kanban(machine, "GET", "/boards"),
    board: (machine, board) => kanban(machine, "GET", "/board", undefined, board),
    workflow: (machine, board) => kanban(machine, "GET", "/workflow", undefined, board),
    orchestration: (machine, board) => kanban(machine, "GET", "/orchestration", undefined, board),
    diagnostics: (machine, board) => kanban(machine, "GET", "/diagnostics?severity=warning", undefined, board).then((r) => ({ ...r, problems: problemCount(r.json) })),
    task: (machine, id, board) => kanban(machine, "GET", `/tasks/${idPath(id)}`, undefined, board),
    // status "archived" archives (plugin_api.py _patch_status); the answer carries the task as Hermes left it.
    // Hermes reads assignee null as "not sent" and unassigns only with "", so null goes out as "".
    patch(machine, id, fields, board) {
      const path = `/tasks/${idPath(id)}`;
      const body = pick(fields, ["status", "assignee", "priority"]);
      if (body.assignee === null) body.assignee = "";
      if (!Object.keys(body).length) throw new Error("a patch needs status, assignee or priority");
      return kanban(machine, "PATCH", path, body, board).then(withTask(machine, board));
    },
    // `author` (lib/author.js authorOf) is trimmed and cut to 64 characters; without one the comment is herdr's.
    comment(machine, id, body, author, board) {
      const path = `/tasks/${idPath(id)}/comments`;
      if (typeof body !== "string" || !body.trim()) throw new Error("a comment needs a text body");
      return kanban(machine, "POST", path, { body, author: cleanAuthor(author) ?? "herdr" }, board);
    },
    create(machine, fields, board) {
      return kanban(machine, "POST", "/tasks", pick(fields, ["title", "body", "priority", "assignee"]), board).then(withTask(machine, board));
    },
    // An action on a task: the machine and the board come from the task alone.
    act(task, verb, payload) {
      if (typeof task?.machine !== "string" || !task.machine) throw new Error("the task has no machine");
      if (verb === "patch") return api.patch(task.machine, task.id, payload, task.board);
      if (verb === "comment") return api.comment(task.machine, task.id, payload?.body, payload?.author, task.board);
      throw new Error(`unknown verb ${verb}`);
    },
  };
  return api;
}
