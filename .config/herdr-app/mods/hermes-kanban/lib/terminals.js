// Dux: the herdr terminals a Hermes task names, and where "Ir al worker" goes. Hermes' coordinators write the hc address
// of the worker they started into a task (title, description, a comment, an event or a run): "t27" (a terminal on the
// computer that wrote it, usually the office one), "oficina/t27", "casa-cachyos/t42", "sinope-hermes/t7". Pure
// functions: the live terminal list comes in from herdr (terminals(), agents()).

// An hc address: an optional machine and "/", then "t", a digit and up to three base-36 characters. Not inside a word,
// a path or an ID (t_a1b2, cm2461, file/t2.txt); lower case only, as hc writes them.
const REF = /(?<![\w/.:@-])(?:([a-z][a-z0-9-]{0,62})\/)?(t[0-9][0-9a-z]{0,3})(?![\w/-]|\.\w)/g;

// The addresses named in `texts` (strings; others are skipped), each once, in the order they first appear, at most `max`.
export function termRefs(texts, max = 8) {
  const out = [];
  for (const text of texts ?? []) {
    if (typeof text !== "string" || !text) continue;
    for (const m of text.matchAll(REF)) {
      const ref = m[1] ? `${m[1]}/${m[2]}` : m[2];
      if (!out.includes(ref)) out.push(ref);
      if (out.length >= max) return out;
    }
  }
  return out;
}

// Where a named terminal is now. `local`: the names this computer goes by in Hermes' text (settings
// refs.local_aliases, e.g. oficina and cachyos-ofi), whose terminals herdr lists without a machine; `home`: the
// machine of the task's Hermes, where a bare address is looked up when this computer has no such terminal;
// `terminals`: herdr's terminals() and agents() addresses; `machines`: the machines herdr knows (hc machine ls).
// → { ref, address, machine, known, agent }: `known` when herdr lists it now, `agent` when it reports a status
// (agent.focus) rather than being a plain terminal (pane.focus { terminal }).
export function resolveRef(ref, { local = [], home = null, terminals = [], agents = [], machines = [] } = {}) {
  const cut = ref.indexOf("/");
  const machine = cut < 0 ? null : ref.slice(0, cut), id = cut < 0 ? ref : ref.slice(cut + 1);
  const listed = new Set([...terminals, ...agents]);
  const at = (m) => (m == null || local.includes(m) ? id : `${m}/${id}`);
  let address = at(machine);
  if (machine == null && !listed.has(address) && home && listed.has(`${home}/${id}`)) address = `${home}/${id}`;
  const where = address.includes("/") ? address.slice(0, address.indexOf("/")) : null;
  const known = listed.has(address);
  // A machine herdr does not know (a path that looked like an address) is no worker.
  if (!known && where != null && !machines.includes(where)) return null;
  return { ref, address, machine: where, known, agent: agents.includes(address) };
}

// The refs of a task as buttons: resolved, without unknown machines, each address once.
export function workerTargets(refs, ctx) {
  const seen = new Set();
  return (refs ?? []).map((r) => resolveRef(r, ctx)).filter((x) => x && !seen.has(x.address) && seen.add(x.address));
}

// The command that brings a target to the front: an agent through agent.focus (it finds the pane or block showing
// it, sub-agents too), any other terminal through pane.focus { terminal }.
export const focusCommand = (target) => (target.agent ? ["agent.focus", { terminal: target.address }] : ["pane.focus", { terminal: target.address }]);
