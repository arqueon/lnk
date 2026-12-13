// The settings of the mod, defined in one place: key, type, default and what it does. Pattern of ghchecker's
// lib/settings.js. They live in hermes-kanban.json in the herdr app folder (~/.config/herdr-app/hermes-kanban.json),
// as nested objects:
//   { "toast": { "done": false }, "single_agent": ["devbox"] }
// A dotted key ("toast.done") works too. A missing or broken file, or a value of the wrong type, means the default.

export const CONFIG_FILE = "hermes-kanban.json";

export const SETTINGS = [
  // Dux: the Hermes the panel shows when the focused pane is not on a machine with Hermes (oficina, casa-cachyos).
  { key: "machine.target", type: "text", default: "sinope-hermes", label: "Máquina de Hermes",
    about: "La máquina (hc machine ls) cuyo Hermes muestra el panel cuando el panel enfocado no está en una máquina con Hermes. Se vigila aunque no tenga un espacio abierto." },
  { key: "machine.follow_focus", type: "boolean", default: true, label: "Seguir al panel enfocado",
    about: "Encendido: si el panel enfocado está en otra máquina con Hermes, se muestra ese. Apagado: siempre la máquina de Hermes." },
  { key: "board.default", type: "text", default: "forja", label: "Board inicial",
    about: "El board que se abre la primera vez en una máquina, si existe. Después se recuerda el último elegido. Si falta y default está vacío, el primero con tarjetas." },
  { key: "access.transport", type: "choice", choices: ["auto", "http", "bridge"], default: "auto", label: "Acceso",
    about: "auto: HTTP con la llave del mod si la hay; si el gateway pide sesión y no hay llave, el puente local (el router Kanban de Hermes en proceso, sin reiniciar nada). http: solo HTTP. bridge: siempre el puente." },
  { key: "refs.local_aliases", type: "machines", default: ["oficina", "cachyos-ofi"], label: "Nombres de esta computadora",
    about: "Cómo nombran los agentes a esta computadora en las tarjetas (oficina/t27): sus terminales se buscan aquí." },
  { key: "single_agent", type: "machines", default: [], label: "Modo de un solo agente",
    about: "Por instancia: desaparecen el filtro y la elección de agente. Las tareas nuevas van al agente por defecto y se ocultan los nombres de agente." },
  { key: "status.color", type: "choice", choices: ["color", "mono"], default: "color", label: "Colores de estado",
    about: "Mono dibuja cada estado en un solo tono discreto. Lo que te espera sigue en rojo." },
  { key: "toast.needs_you", type: "boolean", default: true, label: "Aviso cuando una tarea te espera",
    about: "Un aviso cuando una tarea pasa a Blocked o a Review. Las tareas fallidas también siguen este interruptor." },
  { key: "toast.done", type: "boolean", default: true, label: "Aviso cuando una tarea termina",
    about: "Un aviso cuando una tarea pasa a Done." },
  { key: "sound.needs_you", type: "boolean", default: true, label: "Sonido cuando una tarea te espera",
    about: "Un sonido con el aviso de una tarea bloqueada, en revisión o fallida." },
  { key: "sound.done", type: "boolean", default: false, label: "Sonido cuando una tarea termina",
    about: "Un sonido cuando una tarea termina." },
  { key: "badge", type: "boolean", default: false, label: "Insignia de la app",
    about: "Un punto en el icono de Herdr mientras haya algo sin ver que te espera. Sin número." },
  { key: "poll_seconds", type: "choice", choices: [15, 30, 60, 120], default: 30, label: "Revisar cada",
    about: "Segundos entre dos revisiones baratas de cada instancia. El board solo se pide cuando cambió." },
  // Dux: off by default. This copy is a fork (Srv-02/herdr-hermeskanban + Dux patches): updating from upstream would
  // drop the patches.
  { key: "update_check", type: "boolean", default: false, label: "Buscar actualizaciones del original",
    about: "Una vez al día pregunta a GitHub si hay versión nueva del mod original. Esta copia lleva parches Dux: no la sustituyas sin portar los parches." },
  { key: "author.custom", type: "boolean", default: false, label: "Cambiar nombre",
    about: "Apagado: los comentarios llevan el nombre completo de tu usuario del sistema. Encendido: un nombre que escribes." },
  { key: "author.name", type: "text", default: null, label: "Autor de comentarios",
    about: "El nombre de tus comentarios mientras Cambiar nombre está encendido. De 1 a 64 caracteres." },
];

const CHECK = {
  boolean: (v) => typeof v === "boolean" ? v : undefined,
  // One of the setting's choices (checked in parseSettings and withSettings with the setting at hand).
  choice: (v, s) => s?.choices?.includes(v) ? v : undefined,
  // A list of herdr machine names: strings only, trimmed, empty ones and duplicates dropped.
  machines: (v) => Array.isArray(v) && v.every((x) => typeof x === "string")
    ? [...new Set(v.map((x) => x.trim()).filter(Boolean))] : undefined,
  // A name: trimmed, 1 to 64 characters (code points); empty or longer is invalid, never cut.
  text: (v) => {
    if (typeof v !== "string") return undefined;
    const s = v.trim(), n = Array.from(s).length;
    return n >= 1 && n <= 64 ? s : undefined;
  },
};

// Deletes a key, dotted or nested.
function removeAt(cfg, key) {
  if (key in cfg) { delete cfg[key]; return; }
  const parts = key.split("."), last = parts.pop();
  const node = parts.reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), cfg);
  if (node && typeof node === "object") delete node[last];
}

const fresh = (v) => Array.isArray(v) ? [...v] : v; // a default list is never shared between loads
const at = (cfg, key) => key in cfg ? cfg[key] : key.split(".").reduce((o, k) => o && typeof o === "object" ? o[k] : undefined, cfg);

// The settings from the file's text: every key of SETTINGS, each its default when missing or wrong.
// `problems` names the keys that were present but unusable, and a file that is not a JSON object.
export function parseSettings(text) {
  let cfg = null;
  const problems = [];
  if (text != null && String(text).trim() !== "") {
    try { cfg = JSON.parse(text); } catch { problems.push(CONFIG_FILE); }
    if (cfg !== null && (typeof cfg !== "object" || Array.isArray(cfg))) { problems.push(CONFIG_FILE); cfg = null; }
  }
  const values = {};
  for (const s of SETTINGS) {
    const raw = cfg ? at(cfg, s.key) : undefined, value = raw === undefined ? undefined : CHECK[s.type](raw, s);
    if (raw !== undefined && value === undefined) problems.push(s.key);
    values[s.key] = value ?? fresh(s.default);
  }
  return { values, problems };
}

export const defaults = () => parseSettings(null).values;

// Reads the file through herdr's readTextFile (null when absent); a read that fails means the defaults.
export async function loadSettings(readTextFile, appHome) {
  const text = await readTextFile(`${appHome()}/${CONFIG_FILE}`).catch(() => null);
  return parseSettings(text);
}

// The machine the panel falls back to (settings machine.target), or null.
export const targetMachine = (settings) => (typeof settings?.["machine.target"] === "string" && settings["machine.target"].trim()) || null;

// Single agent mode holds per instance: the machine is in the list.
export function isSingleAgent(settings, machine) {
  const list = settings?.single_agent;
  return Array.isArray(list) && list.includes(machine);
}

// The file's new text with `edits` ({ key: value }) written in: a dotted key as a nested object, other keys kept as
// they are. null removes a setting whose default is none (the custom comment author). A broken file is never
// overwritten: it throws, and the dialog says so.
export function withSettings(text, edits) {
  let cfg = {};
  if (text != null && String(text).trim() !== "") {
    cfg = JSON.parse(text);
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) throw new Error(`${CONFIG_FILE} is not a JSON object`);
  }
  for (const [key, value] of Object.entries(edits)) {
    const s = SETTINGS.find((x) => x.key === key);
    if (s && value === null && s.default === null) { removeAt(cfg, key); continue; }
    if (!s || CHECK[s.type](value, s) === undefined) throw new Error(`not a setting: ${key}`);
    if (key in cfg) { cfg[key] = value; continue; } // a dotted key the person wrote stays dotted
    const parts = key.split("."), last = parts.pop();
    let node = cfg;
    for (const p of parts) node = node[p] = node[p] && typeof node[p] === "object" && !Array.isArray(node[p]) ? node[p] : {};
    node[last] = value;
  }
  return `${JSON.stringify(cfg, null, 2)}\n`;
}

// Writes `edits` with herdr's writeTextFile, which refuses when the file changed since it was read.
export async function saveSettings(edits, { readTextFile, writeTextFile, appHome }) {
  const path = `${appHome()}/${CONFIG_FILE}`, text = await readTextFile(path);
  await writeTextFile(path, withSettings(text, edits), text);
}

// The keys whose value differs between two value sets (what Save writes).
export function changedSettings(before, after) {
  return Object.fromEntries(SETTINGS.map((x) => x.key).filter((k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])).map((k) => [k, after[k]]));
}
