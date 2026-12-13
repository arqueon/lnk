// Dux: which of a Hermes' boards the panel shows. Hermes keeps one board per project (default, forja,
// microcredenciales…); the panel shows one per machine and remembers the last pick per machine (shared and stored
// "hermes-kanban.board": Record<machine, slug>). Pure functions.

// The board to show on a machine: the remembered pick while that board exists, else `default` when it has cards,
// else the preferred one (settings board.default, "forja"), else the first with cards, else the first. Before the
// list arrives: the remembered pick, else the preferred one, else default.
export function pickBoard(remembered, boards, preferred = null) {
  const list = Array.isArray(boards) ? boards : null;
  if (!list || !list.length) return remembered || preferred || "default";
  const has = (slug) => typeof slug === "string" && list.some((b) => b.slug === slug);
  if (has(remembered)) return remembered;
  const def = list.find((b) => b.slug === "default");
  if (def && def.total > 0) return "default";
  if (has(preferred)) return preferred;
  return (list.find((b) => b.total > 0) ?? list[0]).slug;
}

// The picks map with one machine's pick, or the same map when nothing changes.
export function rememberBoard(picks, machine, slug) {
  const base = picks && typeof picks === "object" && !Array.isArray(picks) ? picks : {};
  if (!machine || typeof slug !== "string" || !slug || base[machine] === slug) return base;
  return { ...base, [machine]: slug };
}

// A board's name as the selector shows it: its name, shortened at the first " (" ("Microcredenciales (Base · UDG+ ·
// Trama)" → "Microcredenciales"); the slug when it has none.
export const boardLabel = (b) => (b ? String(b.name || b.slug).replace(/\s*\(.*$/, "") || b.slug : "");

// What waits for a person on a board, from its counts: blocked and review.
export const waiting = (b) => (b ? (b.blocked ?? 0) + (b.review ?? 0) : 0);
