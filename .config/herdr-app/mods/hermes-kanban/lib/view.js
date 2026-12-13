// What the board and the task overlay show: filter, group and sort tasks, the one-line hint of a row, and a task's
// activity, runs and priorities. Pure functions.
import { duration } from "./time.js";

// Statuses where Hermes waits for a person.
export const NEEDS_YOU = ["blocked", "review"];

export const OPEN_DONE = { open: (t) => t.status !== "done", done: (t) => t.status === "done", all: () => true };

const PRIO = { all: () => true, p1: (p) => p === 1, p2: (p) => p === 2, "p3+": (p) => p >= 3 };

// `agents`: the picked agents, "none" for tasks without one; none picked means all.
// `single`: single agent mode, where the agent is hidden and the search does not look at it either.
// Dux: `only` (a list of task IDs, the status bar's problems) narrows to those tasks; null keeps all.
export function filterTasks(tasks, { state, query, agents, prio, single = false, only = null }) {
  const q = query.trim().toLowerCase();
  return tasks.filter((t) => (!only || only.includes(t.id)) && (OPEN_DONE[state] ?? OPEN_DONE.all)(t)
    && (PRIO[prio] ?? PRIO.all)(t.priority)
    && (!agents.length || agents.includes(t.assignee || "none"))
    && (q === "" || [t.id, t.title, single ? "" : t.assignee ?? ""].some((s) => s.toLowerCase().includes(q))));
}

// The agent menu picks several: a pick toggles one agent ("none": tasks without one), "all" clears the picks.
export const toggleAgent = (picked, value) => (value === "all" ? [] : picked.includes(value) ? picked.filter((x) => x !== value) : [...picked, value]);

// The agent button's label: "All agents", the one picked, or how many.
export const agentsLabel = (picked) => (!picked.length ? "Agentes" : picked.length === 1 ? (picked[0] === "none" ? "sin agente" : picked[0]) : `${picked.length} agentes`);

// The picks that apply on a board: only its agents and "none"; single agent mode (no agent names) applies none.
export function pickedAgents(picked, agents, single) {
  if (single || !Array.isArray(picked)) return [];
  return picked.filter((x) => x === "none" || agents.includes(x));
}

// The time a row shows and sorts by: a done task's completion (its creation when Hermes has none), any other task's
// creation. Null without one. One rule for both, so the order and the ages never drift apart.
export function shownTime(task) {
  const at = task.status === "done" ? task.completedAt ?? task.createdAt : task.createdAt;
  return typeof at === "number" && Number.isFinite(at) ? at : null;
}

// The sort order of the rows: "newest" (the default) or "oldest". A stored value of an older version counts as newest.
export const sortOf = (value) => (value === "oldest" ? "oldest" : "newest");

// By the shown time in that direction; tasks without a time last either way, equal times by id.
const byTime = (sort) => (a, b) => {
  const x = shownTime(a), y = shownTime(b);
  const byId = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  if (x === null || y === null) return x === y ? byId : x === null ? 1 : -1;
  return (sortOf(sort) === "oldest" ? x - y : y - x) || byId;
};

// Groups without tasks are left out. `labels` (normalizeWorkflow().labels) is optional: the key shows without one.
// Inside each group the rows go by time (`sort`: newest or oldest first); priority only filters.
export function groupTasks(tasks, by, order, labels = {}, sort = "newest") {
  const sorted = [...tasks].sort(byTime(sort));
  const make = (key, label, list) => ({ key, label, count: list.length, needsYou: by === "status" && NEEDS_YOU.includes(key), tasks: list });
  if (by === "none") return sorted.length ? [make("all", "Todas", sorted)] : [];
  if (by === "agent") {
    const names = [...new Set(sorted.map((t) => t.assignee).filter(Boolean))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const groups = names.map((n) => make(n, n, sorted.filter((t) => t.assignee === n)));
    const none = sorted.filter((t) => !t.assignee);
    return none.length ? [...groups, make("none", "sin agente", none)] : groups;
  }
  const seen = [...new Set(sorted.map((t) => t.status))];
  const keys = [...order.filter((k) => seen.includes(k)), ...seen.filter((k) => !order.includes(k))];
  return keys.map((k) => make(k, labels[k] ?? k, sorted.filter((t) => t.status === k)));
}

// Dux: the order of the status groups in the panel's vertical list: what waits for a person first (blocked, review),
// then what moves (running, ready), then the backlog, done last; statuses Hermes adds keep their workflow place after
// these. dux-triage puts blocked first too. Hermes' column order stays for the moves in the overlay.
const ATTENTION = ["blocked", "review", "running", "ready", "scheduled", "todo", "triage"];
export function attentionOrder(order) {
  const list = Array.isArray(order) ? order : [];
  const rest = list.filter((k) => !ATTENTION.includes(k) && k !== "done");
  return [...ATTENTION, ...rest, "done"];
}

// In single agent mode no agent is named: a task that goes to the default agent just starts.
export function hintOf(task, defaultAssignee, { single = false } = {}) {
  if (task.status === "blocked") return { text: task.summary || task.failure || "bloqueada", tone: "red" };
  if (task.status === "review") return { text: task.summary || "espera tu revisión", tone: "red" };
  if (task.status !== "ready") return null;
  if (task.assignee) return { text: "arranca en el próximo despacho", tone: "blue" };
  if (!defaultAssignee) return { text: "sin agente, no arrancará", tone: "orange" };
  return single ? { text: "arranca en el próximo despacho", tone: "blue" } : { text: `va a ${defaultAssignee}`, tone: "blue" };
}

export const prioLabel = (n) => (n > 0 ? `P${n}` : null);

// ---- the task overlay ----

// Hermes' event kinds (kanban_db.py): crashed, timed_out, gave_up, reclaimed, blocked, claimed, spawned, status,
// unblocked, completed, assigned, reprioritized, promoted, heartbeat, commented. Others show as their kind.
const RED_EVENTS = new Set(["blocked", "crashed", "timed_out", "gave_up", "reclaimed"]);
const YELLOW_EVENTS = new Set(["claimed", "spawned"]);
// Dux: Hermes' event kinds in Spanish; an unknown kind shows as itself.
const KINDS = { crashed: "Se cayó", timed_out: "Se agotó el tiempo", gave_up: "Se rindió", reclaimed: "Reclamada", blocked: "Bloqueada",
  claimed: "Tomada", spawned: "Worker lanzado", unblocked: "Desbloqueada", completed: "Completada", assigned: "Asignada",
  reprioritized: "Cambio de prioridad", promoted: "Promovida", commented: "Comentario", created: "Creada", imported: "Importada",
  archived: "Archivada", review_requested: "Revisión pedida", changes_requested: "Cambios pedidos", scheduled: "Programada" };
const sentence = (kind) => { if (KINDS[kind]) return KINDS[kind]; const s = kind.replace(/_/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); };
// The reason an event carries, if it carries one.
const reasonOf = (p) => [p?.reason, p?.summary, p?.error].find((x) => typeof x === "string" && x.trim()) ?? null;

// The activity of a task (normalizeDetail): its events and comments in one list, newest first. Heartbeats stay out;
// a "commented" event only when the comments themselves are not listed (else it would show twice). In single agent mode
// (`agents`: the instance's agent names) a comment of an agent is the instance's.
export function activityOf(detail, { agents = null, instance = null } = {}) {
  const comments = detail.comments ?? [];
  const events = (detail.events ?? []).filter((e) => e.kind !== "heartbeat" && !(e.kind === "commented" && comments.length)).map((e) => {
    if (e.kind === "status" && typeof e.payload?.status === "string") return { at: e.at, text: `Estado: ${e.payload.status}`, tone: null };
    const why = reasonOf(e.payload);
    return { at: e.at, text: why ? `${sentence(e.kind)}: ${why}` : sentence(e.kind), tone: RED_EVENTS.has(e.kind) ? "red" : YELLOW_EVENTS.has(e.kind) ? "yellow" : null };
  });
  const who = (a) => (agents && instance && agents.includes(a) ? instance : a || "alguien");
  // A comment's body comes apart from its line: the overlay renders it as Markdown, as Hermes' web app does.
  const said = comments.map((c, i) => ({ at: c.at, text: `${who(c.author)} comentó`, body: c.body, key: `comment-${c.id ?? `i${i}`}`, tone: "blue" }));
  return [...events, ...said].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

// Why a task is blocked: the reason of its newest "blocked" event, else latest_summary, else last_failure_error
// (a task parked by the breaker has no event). Null when none says.
export function blockReason(detail, task) {
  const last = (detail?.events ?? []).filter((e) => e.kind === "blocked").sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
  const reason = typeof last?.payload?.reason === "string" && last.payload.reason.trim() ? last.payload.reason : null;
  return reason || task?.summary || task?.failure || null;
}

// One run of the overlay's list: "#7 blocked · 4m 12s"; a run still going counts to now.
export function runLine(run, nowSeconds) {
  const took = duration(run.startedAt, run.endedAt ?? (run.startedAt != null ? nowSeconds : null));
  return [`#${run.id} ${run.outcome || run.status}`, took].filter(Boolean).join(" · ");
}

// The priorities to pick from: none and P1-P4 as Hermes' raw values (higher starts first), and a present value above 4.
export function prioChoices(current) {
  const list = [[0, "ninguna"], [1, "P1"], [2, "P2"], [3, "P3"], [4, "P4"]];
  return current > 4 ? [...list, [current, `P${current}`]] : list;
}
