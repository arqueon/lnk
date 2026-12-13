// Shared pieces of the panel, its button and its overlays: theme colors for the states, alpha tints, icons, the
// segmented control, buttons, the status pill, the priority chip and the blankslate.
// Adapted from ghchecker by Michael Mayer (MIT), mods/ghchecker/ui.js; segmented control and blankslate there come
// from herdr-github by alarboulletmarin (MIT), mods/github/ui.js at 75a2b40. Only what this mod draws so far.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec } from "herdr";
import { NEEDS_YOU } from "./lib/view.js";
import { safeLink } from "./lib/text.js";

const CLEAR = "#00000000";
// The one color not taken from the theme: the gold of an available update (the Settings button and the dialog's box).
const GOLD = "#f0c85a";
// Dux: the theme's yellow first (dark and light DMS modes), the fixed gold only without one.
export const goldOf = (t) => t?.ansi3 ?? GOLD;

// Dux: the active face of a control. matugen's `selected` is a light primary_container meant for dark text; white,
// accent and muted on it fall to 1.2-2.6:1. As dux-tabs' active tab and dux-triage's picked agent: the raised surface
// with an accent border (16:1 with the foreground). Every control keeps a 1 px border so turning on does not move it.
export const activeBg = (t) => t.raised ?? t.hover;

// Tone (lib/changes.js dotOf, lib/view.js hintOf, the status colors) to a color of the theme: ANSI red, green,
// yellow, blue and magenta, so every theme, light or dark, draws the states in its own palette. ANSI has no orange:
// bright yellow stands in.
// Dux: the theme's own status tokens first (matugen: blocked = error, done, working = primary), as dux-tabs,
// dux-triage and dux-status draw them, so a blocked task here has the red of a blocked agent there; ANSI after.
export function tones(t) {
  const red = t.blocked ?? t.ansi1, green = t.done ?? t.ansi2, yellow = t.ansi3 ?? t.working;
  return { red, green, yellow, blue: t.accent ?? t.ansi4, magenta: t.ansi5 ?? t.accent, orange: t.ansi11 ?? yellow };
}

// A status's icon and color: blocked and review the red alert ("needs you", red also in Mono), running turns, done
// checked, the others a dot. Mono draws everything else in the theme's muted color. `c` is tones(t).
export function look(status, t, c, mono) {
  if (NEEDS_YOU.includes(status)) return { icon: "alert", color: c.red };
  // Dux: the grammar of matugen and the Dux mods: working blue (running), done green, idle for ready; triage dim,
  // todo and scheduled muted (ansi5 is the same blue as the accent in matugen). Review joins blocked in red.
  const color = mono ? t.muted : ({ triage: t.dim, scheduled: t.muted, ready: t.idle ?? c.blue, running: t.working ?? c.blue, done: c.green }[status] ?? t.muted);
  return { icon: status === "running" ? "running" : status === "done" ? "check-circle" : "circle-dot", color };
}

// Opens a link in the browser of this computer, only an https one (lib/text.js safeLink) and only on a click.
// From ghchecker (MIT), mods/ghchecker/ui.js openUrl.
// Dux/Linux: xdg-open first (on Linux `open` may be openvt), macOS's open after it.
export function openUrl(url) {
  if (!safeLink(url)) return;
  exec("xdg-open", [url]).then((r) => (r?.code === 0 ? null : exec("open", [url])), () => exec("open", [url])).catch(() => null);
}

// A theme color with an alpha, for tinted layers. Only #rrggbb gets one.
export const alpha = (color, a) => /^#[0-9a-f]{6}$/i.test(color ?? "") ? `${color}${a}` : color;

const icon = (name) => `mods/hermes-kanban/icons/${name}.svg`;
export const glyph = (name, size, color) => svg(icon(name)).size(size).flex_none().text_color(color);
// "running" turns: the icon of a running task and of a loading state.
export const glyphOf = (name, size, color) => name === "running" ? glyph(name, size, color).spin(900) : glyph(name, size, color);

// A segmented control: items [[key, label]], the one equal to `value` selected.
export function segmented(id, items, value, t, onPick) {
  return h_flex().id(id).flex_none().gap(1)
    .children(items.map(([key, label]) => {
      const on = key === value;
      return h_flex().id(`${id}-${key}`).h(22).px(7).items_center().rounded(6).text_size(12).cursor_pointer()
        .bg(on ? activeBg(t) : CLEAR).border_1().border_color(on ? t.accent : CLEAR).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(on ? activeBg(t) : t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => onPick(key, cx)).child(label);
    }));
}

// Buttons as ghchecker's: default (bordered), primary (the theme's accent), filled with a tone color (Comment &
// unblock, Confirm archive), outlined in a tone (Archive). buttonFace is the button without its handler, for a click
// that must be written out where it is drawn (the gateway restart, rows.test.js).
export function buttonFace(id, label, t, { primary = false, tone = null, outline = null, enabled = true, icon: name = null, small = false, tooltip = null } = {}) {
  const fill = enabled ? (tone ?? (primary ? t.accent : null)) : null, h = small ? 26 : 30;
  const ink = fill ? (tone ? t.solid_foreground ?? t.background : t.accent_foreground ?? t.background) : enabled ? (outline ?? t.foreground) : t.dim;
  return h_flex().id(id).h(h).px(label === "" ? (small ? 6 : 8) : (small ? 10 : 12)).gap(6).flex_none().items_center().justify_center().rounded(7)
    .text_size(12).font_medium()
    .bg(fill ?? CLEAR).border_1().border_color(fill ?? t.border)
    .text_color(ink)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .when(enabled, (e) => e.cursor_pointer().hover((s) => s.bg(fill ? alpha(fill, "dd") : t.hover)))
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip))
    .when(Boolean(name), (e) => e.child(glyph(name, 14, ink)))
    .when(label !== "", (e) => e.child(label));
}
export function button(id, label, t, onClick, opts = {}) {
  return buttonFace(id, label, t, opts).when(opts.enabled !== false, (e) => e.on_click(onClick));
}

// A pill filled with a tint of the color: the status in the overlay's head.
export const pill = (label, color) => h_flex().flex_none().h(24).px(10).items_center().rounded(12).bg(alpha(color, "2e"))
  .text_size(12).font_medium().text_color(color).child(label);

// The priority chip of a row: a quiet outline, not a filled badge.
export const chip = (label, t) => h_flex().h(18).px(6).flex_none().items_center().rounded(9).border_1().border_color(t.border)
  .text_size(11).text_color(t.muted).child(label);

// An empty or failed state: an icon, a heading and one or more lines.
export function blankslate(t, { icon: name = null, title, body = [], tone = null }) {
  const lines = (Array.isArray(body) ? body : [body]).filter(Boolean);
  return v_flex().flex_1().w_full().items_center().justify_center().px(32).gap(10)
    .when(Boolean(name), (e) => e.child(glyphOf(name, 22, tone ?? t.dim)))
    .child(div().font_semibold().text_color(t.foreground).text_center().child(title))
    .children(lines.map((line) => div().max_w(320).text_size(12).text_color(t.muted).text_center().child(line)));
}

// Dux: inputs show their focus as dux-triage's reply field: the accent border while they have the keyboard, the
// theme's input border otherwise. trackFocus marks `owner.focusOn` with the key of the focused field.
export function trackFocus(state, owner, key) {
  state.on("focus", (_e, cx) => { owner.focusOn = key; cx.notify(); });
  state.on("blur", (_e, cx) => { if (owner.focusOn === key) owner.focusOn = null; cx.notify(); });
}
export const fieldBorder = (t, on) => (on ? t.accent : t.input ?? t.border);
