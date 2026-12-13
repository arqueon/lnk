// Hermes Kanban: the Kanban board of the Hermes instance on the focused pane's machine, as a side panel, and a button in the
// tab bar that tells when an agent finished or needs you.
// One mod, several roles by props, as ghchecker: the panel (none), its button in the tab bar ({ button: true }), and
// as overlays of the panel the task ({ task }), the new task ({ create }), the settings ({ settings: true }) and the
// small menus ({ menu }). The button's block is always in the layout, so it carries the watcher (watcher.js): it polls
// every visible instance also while the panel is hidden, and runs the daily update check. The panel only reads what
// the watcher shares (hermes-kanban.boards) and follows the focused pane's machine.
//
// Dux (Rubén, cachyos-ofi): the button role also comes as a chip of the status bar ({ button: true, chip: true }) in the
// dux layout, whose tab bar (dux-tabs) draws its own "Hermes" panel button; the chip is the block that is always shown,
// so it carries the watcher. Without a Hermes on the focused pane's machine the panel shows the target machine's
// (settings machine.target, sinope-hermes). A Hermes keeps several boards: the header picks one per machine
// (lib/boards.js), and every list, new task, move, comment and alert names its board.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, v_virtual_list, Scrollbar } from "gpui-base";
import { spaces, panes, focused, layout, theme, openOverlay, closeOverlay, props, shared, setShared, run, nextCommand, checking, readTextFile, appHome, window as hostWindow } from "herdr";
import { watchPass } from "./watcher.js";
import { TaskViewer } from "./viewer.js";
import { CreateDialog } from "./create.js";
import { SettingsDialog } from "./settings.js";
import { Access } from "./access.js";
import { tones, alpha, glyph, glyphOf, segmented, chip, blankslate, look, goldOf, activeBg } from "./ui.js";
import { dotOf, needsYou, shownNext, clearUnseen } from "./lib/changes.js";
import { loadSettings, defaults, isSingleAgent, targetMachine } from "./lib/settings.js";
import { createUpdateGate, updateCheck, fetchLatest, localVersion, gearState } from "./lib/update.js";
import { leaseNext } from "./lib/lease.js";
import { focusedInstance, visibleMachines, jumpTarget, rememberPane, buttonAction, parseToastCommand } from "./lib/instances.js";
import { pickBoard, rememberBoard, boardLabel, waiting } from "./lib/boards.js";
import { filterTasks, groupTasks, hintOf, prioLabel, agentsLabel, toggleAgent, pickedAgents, shownTime, sortOf, attentionOrder } from "./lib/view.js";
import { NEEDS_YOU } from "./lib/view.js";
import { taskKey } from "./lib/board.js";
import { shownId } from "./lib/text.js";
import { ago } from "./lib/time.js";
import { refreshState, staleFor } from "./lib/poller.js";

const MOD = "hermes-kanban";
const WATCH = 5000; // the watcher's beat; each instance is polled on its own pace (poll_seconds) within it
const TICK = 3000;  // how often the panel looks at the focused pane (follow me, as ghchecker)
const ROW = 46, HEADING = 32;
const CLEAR = "#00000000";
// Hermes' column order (hermes_cli/kanban_workflow.py), for a board whose /workflow has not come yet.
const ORDER = ["triage", "todo", "scheduled", "ready", "running", "blocked", "review", "done"];
const FILTERS = { state: "open", agents: [], prio: "all", group: "status", sort: "newest" };
// Where the panel's focus settings come from, for every role: the settings file, read by the panel and the button.
const focusOpts = (settings) => ({ target: targetMachine(settings), follow: settings?.["machine.follow_focus"] !== false });

const remembered = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback; } catch { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full: memory only */ } };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}

// As one of the side panels, only the shown one works. The panel's block is found by its mod, whatever its id.
// Adapted from ghchecker (MIT), mods/ghchecker/main.js hidden(), itself from jankeesvw/herdr-issues (MIT).
function hidden() {
  const root = layout(), body = find(root, "panel-body"), mine = body?.children?.find((c) => c.content?.mod === MOD && !c.content?.props?.button);
  if (!mine) return false;
  if (body.type !== "stack") return Boolean(find(root, "panel")?.hidden || mine.hidden);
  return Boolean(find(root, "panel")?.hidden || body.active !== mine.id);
}

export default class HermesKanban extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.button) {
      // The tab bar restores each space's panel only if it is one of these.
      const panels = shared("workspace.panels") ?? ["files", "changes"];
      if (!panels.includes(MOD)) setShared("workspace.panels", [...panels, MOD]);
      this.button = true;
      this.chip = Boolean(p.chip);
      this.last = null; // the focus of the last look, as the panel's
      this.settings = defaults();
      if (checking()) return; // herdr-app check runs init: no polling, no update check there
      cx.spawn(async (cx) => { this.settings = (await loadSettings(readTextFile, appHome)).values; cx.notify(); });
      this.me = (Math.random().toString(36).slice(2) + "00000000").slice(0, 8);
      this.gate = createUpdateGate(Date.now);
      this.watch = {};
      this.refreshAt = shared("hermes-kanban.refresh")?.at;
      this.beat(cx);
      cx.timer.every(WATCH, (cx) => this.beat(cx));
      this.listen(cx);
      return;
    }
    if (p.menu) { this.menu = { ...p.menu, overlay: p.overlay }; return; }
    // The task overlay (viewer.js) and the new task (create.js) take their machine from the props, never the focus.
    if (p.task) { this.viewer = new TaskViewer(p.task, p.overlay, cx); return; }
    // The new task goes to the machine and board the panel showed (props.create { machine, board }).
    if (p.create) { this.creator = new CreateDialog(p.create, p.overlay, cx); return; }
    // The settings edit the instance in their props (the one the panel showed), never the focus.
    if (p.settings) { this.dialog = new SettingsDialog(p, p.overlay, cx); return; }
    this.panel(cx);
  }

  // ---- the panel ----
  panel(cx) {
    this.settings = defaults(); // hermes-kanban.json, read at start and after Save in the settings
    this.access = new Access(); // the flows of "Set up access", one per machine (access.js)
    this.f = { ...FILTERS, ...remembered("filters", {}) };
    this.f.sort = sortOf(this.f.sort); // the stored filters merge unchecked: an unknown order is newest
    this.filtering = remembered("filtering", false);
    this.query = "";
    this.input = InputState.new({ placeholder: "Buscar" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    // Dux: the search's border turns accent while it has the keyboard, as dux-triage's reply field.
    this.inputFocused = false;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.onlyProblems = false; // Dux: the status bar's "N problemas" narrows the list to those tasks
    this.last = null;          // the focus of the last look (focusedInstance keeps it while this panel has the keyboard)
    this.pickedAt = shared("hermes-kanban.pick")?.at;
    this.configAt = shared("hermes-kanban.config")?.at;
    if (checking()) return; // herdr-app check runs init: no timer, no reads there
    this.readSettings(cx);
    readTextFile(`${appHome()}/mods/hermes-kanban/mod.json`).then((text) => { this.version = localVersion(text); cx.notify(); }, () => null);
    cx.timer.every(TICK, (cx) => this.tick(cx));
    // keys.json: "alt-h r": "hermes-kanban.refresh", or filter (show or hide the second filter row: priority, grouping and sorting), settings, new (a new task
    // on the shown instance), open (the first row).
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const m = this.shownMachine();
        if (c === "refresh") this.refresh(m);
        else if (c === "filter") this.setFiltering(!this.filtering);
        else if (c === "settings") this.openSettings(m);
        else if (c === "new" && m) this.openCreate(m, this.boardOf(m));
        else if (c === "open") this.openFirst();
        cx.notify();
      }
    });
  }

  readSettings(cx) {
    cx.spawn(async (cx) => { this.settings = (await loadSettings(readTextFile, appHome)).values; cx.notify(); });
  }

  // The focus now: the focused pane and its machine when that machine runs Hermes, or none. A click into this panel
  // keeps the last one.
  focusNow() {
    return focusedInstance({ spaces: spaces(), panes: panes(), focused: focused(), boards: shared("hermes-kanban.boards"), ...focusOpts(this.settings) }, this.last);
  }
  tick(cx) {
    // Nothing to do while the panel is hidden or the window can't be seen (minimized, covered, another Space).
    if (hidden() || hostWindow()?.visible === false) { this.away = true; this.setShown(null); return; }
    const key = JSON.stringify(this.focusNow());
    // The focus moved, the panel came back, or the ages in the rows ("14m") move on.
    if (key !== this.focusKey || this.away || Date.now() - (this.drawnAt ?? 0) > 30000) { this.away = false; cx.notify(); }
  }
  // The machine whose board the panel shows (for the header buttons and the key commands), or null.
  shownMachine() { return this.last?.hermes ? this.last.machine : null; }

  setFiltering(on) { this.filtering = on; keep("filtering", on); }
  setFilter(patch) { this.f = { ...this.f, ...patch }; keep("filters", this.f); }
  // A refresh polls that machine now: the watcher (in the button) reads shared "hermes-kanban.refresh".
  refresh(machine) {
    if (!machine) return;
    this.refreshing = { machine, at: Date.now() };
    setShared("hermes-kanban.refresh", this.refreshing);
  }

  // ---- the board of each machine (Dux) ----
  // The panel's pick: shared for the watcher and the button, stored for the next start.
  picks() { return shared("hermes-kanban.board") ?? remembered("board", {}); }
  boardOf(machine) {
    const snap = shared("hermes-kanban.boards")?.[machine];
    return snap?.boardSlug ?? pickBoard(this.picks()?.[machine], snap?.boards, this.settings?.["board.default"]);
  }
  setBoard(machine, slug) {
    const next = rememberBoard(this.picks(), machine, slug);
    keep("board", next);
    setShared("hermes-kanban.board", next);
    this.refresh(machine);
  }

  // ---- opening ----
  openTask(task) {
    openOverlay({ mod: MOD, kind: "dialog", width: 0.88, height: 0.9, props: { task: { machine: task.machine, board: task.board ?? null, id: task.id } } });
  }
  openCreate(machine, board) {
    openOverlay({ mod: MOD, kind: "dialog", modal: true, frame: "none", width: 560, props: { create: { machine, board } } });
  }
  // The settings edit the instance the panel shows (null: none, only the settings of all instances).
  openSettings(machine) {
    openOverlay({ mod: MOD, kind: "dialog", modal: true, frame: "none", width: 620, height: 0.9, props: { settings: true, machine } });
  }
  openFirst() {
    const first = this.entries?.find((x) => x.open);
    if (first) first.open();
  }
  // A popup menu under the pointer; the pick comes back through shared "hermes-kanban.pick".
  openMenu(kind, items, value, width = 220) {
    openOverlay({ mod: MOD, kind: "popup", width, height: 12 + Math.min(items.length, 10) * 30, props: { menu: { kind, items, value } } });
  }

  // ---- the watcher and the update check, in the copy that holds the lease ----
  // Herdr can show the button in several windows and layouts: one copy holds shared "hermes-kanban.lease"
  // (lib/lease.js) and polls; the others draw what it shares. The update pass is ghchecker's watchUpdates/updatePass.
  beat(cx) {
    const next = leaseNext(shared("hermes-kanban.lease"), this.me, Date.now());
    if (!next.mine) {
      // Another copy polls now. Its boards go, so taking the lease back later continues from what the other copy
      // shared last (watcher.js start) instead of toasting again what it already reported.
      if (this.mine) this.watch = {};
      this.mine = false; this.gate.take(false);
      return;
    }
    this.mine = true;
    if (next.write) setShared("hermes-kanban.lease", { owner: next.owner, at: next.at });
    if (this.gate.take(true)) cx.spawn(async (cx) => { try { await this.updatePass(cx); } catch { /* silent: a failed check counts as one */ } finally { this.gate.done(); } });
    this.pass(cx);
  }
  pass(cx, queue = false) {
    cx.spawn(async () => { try { await watchPass(this.watch, queue); } catch { /* the next beat tries again */ } });
  }
  async updatePass(cx) {
    const enabled = (await loadSettings(readTextFile, appHome)).values.update_check;
    const local = enabled ? localVersion(await readTextFile(`${appHome()}/mods/hermes-kanban/mod.json`).catch(() => null)) : null;
    const out = await updateCheck({ enabled, state: shared("hermes-kanban.update"), local, now: Date.now(), fetch: () => fetchLatest(globalThis.fetch, (ms) => cx.sleep(ms)) });
    if (out.state !== undefined) setShared("hermes-kanban.update", out.state);
  }

  // ---- the tab bar button ----
  // Adapted from ghchecker (MIT), mods/ghchecker/main.js toolbar(), itself from jankeesvw/herdr-issues (MIT).
  // A click jumps to another instance with a dot (needs you before finished), else toggles the panel on a pane of a
  // machine that runs Hermes, else only closes a shown panel (lib/instances.js buttonAction). The focus keeps the last
  // one while a mod block (the panel) has the keyboard, as the panel's, so the button stays on while the panel is used.
  // The panel's place in the layout now: whether it shows, and a toggle that shows or hides it.
  panelState() {
    const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
    const id = body?.children?.find((c) => c.content?.mod === MOD && !c.content?.props?.button)?.id ?? MOD;
    // panel-body is a stack (one panel at a time) or a column (panels stacked, each toggled).
    const stack = body?.type === "stack", ids = stack ? [body?.active] : (body?.children ?? []).filter((c) => !c.hidden).map((c) => c.id);
    const on = Boolean(panel) && !panel.hidden && ids.includes(id);
    const toggle = (open) => {
      if (stack) {
        if (!open) run("layout.hide", { id: "panel" });
        else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        return;
      }
      const now = panel?.hidden ? [] : ids, want = open ? [...now.filter((x) => x !== id), id] : now.filter((x) => x !== id);
      if (!want.length) { run("layout.hide", { id: "panel" }); return; }
      for (const child of body.children) run(want.includes(child.id) ? "layout.show" : "layout.hide", { id: child.id });
      run("layout.show", { id: "panel" });
    };
    return { on, toggle };
  }
  // Go to an instance: its last focused pane (lib/instances.js jumpTarget), then the panel there. The jump clears that
  // machine's dot at once (red and green go together); the panel there marks it seen. Without a pane to land on, the
  // dot goes all the same and the jump returns false.
  jump(machine, cx) {
    const target = jumpTarget(machine, { spaces: spaces(), panes: panes() }, shared("hermes-kanban.lastPanes"));
    const cleared = clearUnseen(shared("hermes-kanban.unseen"), machine);
    if (cleared) setShared("hermes-kanban.unseen", cleared);
    if (!target) return false;
    run("pane.focus", target);
    this.opening = { machine, until: Date.now() + 1500 };
    this.panelState().toggle(true);
    // The restore may come without a render of this block: look again while the window lasts.
    for (const ms of [300, 800, 1400]) cx.timer.after(ms, (cx) => cx.notify());
    return true;
  }
  // A click on a toast (watcher.js) sends "toast:<machine>/<id>" (lib/instances.js toastCommand) to every shown copy;
  // the lease holder answers it: the jump to that instance, then the task in its overlay. Without a pane there, the
  // overlay opens all the same.
  listen(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // Dux: keys.json "alt-k": "hermes-kanban.toggle" shows or hides the panel (as Alt+D the triage). Only the copy
        // holding the lease acts, so two button copies never toggle twice.
        if (c === "toggle") { if (this.mine) { const { on, toggle } = this.panelState(); toggle(!on); } continue; }
        const task = parseToastCommand(c);
        if (!task || !this.mine) continue;
        this.jump(task.machine, cx);
        // The board of the toast becomes the shown one there, so the panel shows the task's row.
        if (task.board) {
          const next = rememberBoard(shared("hermes-kanban.board") ?? remembered("board", {}), task.machine, task.board);
          keep("board", next);
          setShared("hermes-kanban.board", next);
          setShared("hermes-kanban.refresh", { machine: task.machine, at: Date.now() });
        }
        openOverlay({ mod: MOD, kind: "dialog", width: 0.88, height: 0.9, props: { task: { machine: task.machine, board: task.board, id: task.id } } });
        cx.notify();
      }
    });
  }

  toolbar(t) {
    const { on, toggle } = this.panelState();
    // After a jump the panel opens in the target space. The tab bar restores each space's panel once it sees the new
    // space, which can hide it again: until `opening.until` the panel is shown again whenever that space hides it.
    const space = spaces().find((s) => s.active);
    if (this.opening && Date.now() > this.opening.until) this.opening = null;
    if (this.opening && !on && space?.machine === this.opening.machine) toggle(true);
    const focus = this.last = focusedInstance({ spaces: spaces(), panes: panes(), focused: focused(), boards: shared("hermes-kanban.boards"), ...focusOpts(this.settings) }, this.last);
    const act = buttonAction({ focus, machines: visibleMachines(spaces()), unseen: shared("hermes-kanban.unseen"), on });
    const off = act.kind === "off", ink = on ? t.foreground : t.muted;
    const tip = act.kind === "jump" ? `Ir a ${act.machine}` : off ? "No hay Hermes en esta máquina" : on ? "Ocultar el panel de Hermes" : "Mostrar el panel de Hermes";
    const click = (_e, cx) => {
      let kind = act.kind;
      if (kind === "jump") {
        if (this.jump(act.machine, cx)) return;
        kind = act.otherwise;
      }
      if (kind === "toggle") toggle(!on);
      else if (kind === "close") toggle(false);
    };
    if (this.chip) return this.statusChip(t, focus, on, off, tip, click);
    return h_flex().size_full().pr(10).items_center().justify_end().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("panel-hermes-kanban").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? activeBg(t) : t.chrome).border_1().border_color(on ? t.accent : CLEAR).text_color(ink)
        .when(Boolean(tip), (e) => e.tooltip(tip))
        .when(off, (e) => e.cursor_default()).when(!off, (e) => e.cursor_pointer())
        .hover((s) => s.bg(off ? t.chrome : t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(click)
        .child(this.mark(t, ink)).child("Hermes"));
  }

  // Dux: the chip at the right end of the status bar (dux-status' look: 20 px, radius 4, 11.5 px): the icon with its
  // dot, the shown machine's board and the key that toggles the panel. The count of what waits lives in dux-tabs'
  // Hermes button (one alarm, not two); the chip only names the board, and turns red when access or the poll fails.
  // A click toggles the panel, or jumps.
  statusChip(t, focus, on, off, tip, click) {
    const c = tones(t), snap = focus?.hermes ? shared("hermes-kanban.boards")?.[focus.machine] : null;
    const shown = snap?.boards?.find((b) => b.slug === snap.boardSlug) ?? null, n = waiting(shown);
    const bad = Boolean(snap?.error) || (snap?.access?.state && !["ok", "unknown"].includes(snap.access.state));
    const label = !focus?.hermes ? "Hermes" : shown ? boardLabel(shown) : snap ? "Hermes" : "Hermes…";
    const why = bad ? `Hermes: ${snap?.error ?? snap?.access?.state}` : `${tip} (Alt+K)${n > 0 ? `. ${n} te esperan en ${label}` : ""}`;
    return h_flex().size_full().pl(4).pr(12).justify_end().items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.5)
      .child(h_flex().id("status-hermes-kanban").h(20).min_w(0).px(7).gap(6).items_center().rounded(4)
        .text_color(bad ? c.red : on ? t.foreground : off ? t.dim : t.muted)
        .tooltip(why)
        .when(off, (e) => e.cursor_default()).when(!off, (e) => e.cursor_pointer())
        .hover((s) => s.bg(off ? t.chrome : t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(click)
        .child(this.mark(t, bad ? c.red : on ? t.accent : t.muted))
        .child(div().min_w(0).truncate().child(label))
        .child(div().flex_none().text_color(t.dim).child("Alt+K")));
  }

  // The icon with the dot over all visible instances on its top right corner (the pill keeps ghchecker's size): only
  // what is new since the panel of that instance was last opened (lib/changes.js dotOf). Red and glowing for a task
  // that needs you, green for one that finished; no count, nothing for running agents or tasks that stay blocked.
  mark(t, ink) {
    const dot = dotOf(shared("hermes-kanban.unseen")), c = tones(t);
    const box = div().relative().size(14).flex_none().child(glyph("kanban", 14, ink));
    if (dot.tone === "red") {
      return box
        .child(div().absolute().top(-5).right(-5).size(11).rounded(6).bg(alpha(c.red, "66")).loop("opacity", { from: 0.15, to: 1, period: 1600 }))
        .child(div().absolute().top(-3).right(-3).size(7).rounded(4).bg(c.red));
    }
    if (dot.tone === "green") return box.child(div().absolute().top(-3).right(-3).size(7).rounded(4).bg(c.green));
    return box;
  }

  // ---- drawing: the panel ----
  shell(t) {
    return v_flex().id(MOD).size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13);
  }

  // The top, as ghchecker's: the icon, the board selector (Dux) and the machine dim, then +, refresh, filter and
  // settings. The refresh icon turns until the next poll of the machine and turns red when the last one failed, or
  // when no poll came within 30 s (no copy polls right now: a new one waits up to 3 minutes for the old lease).
  header(t, c, machine, snap) {
    const gear = gearState(shared("hermes-kanban.update"), this.version);
    const state = refreshState(this.refreshing, machine, snap, Date.now()), busy = state === "busy", nopoll = state === "nopoll";
    const failed = Boolean(snap?.error) && !busy;
    const tip = busy ? "Actualizando…" : failed ? `Falló la sincronización: ${snap.error}. Clic para reintentar.`
      : nopoll ? "No llegó ninguna revisión en 30 s. Tras reiniciar Herdr o actualizar el mod se reanuda en menos de 3 minutos. Clic para reintentar." : "Actualizar";
    // As ghchecker's: a grey dot on the filter icon while the closed second row holds a value other than its default.
    // The sort order is a view, not a filter: it never sets the dot.
    const hiddenSet = !this.filtering && (this.f.prio !== "all" || this.f.group !== "status");
    // Dux: 36 px as dux-triage's and dux-pane's heads; the machine is named only when the panel follows the focus
    // away from the fixed one (machine.target): otherwise the board button's tooltip and the status bar say it.
    const pinned = Boolean(this.last?.pinned) || (machine && machine === targetMachine(this.settings));
    return h_flex().h(36).flex_none().px(8).gap(6).items_center().border_b(1).border_color(t.border).bg(t.chrome ?? t.background)
      .child(div().pl(2).child(glyph("kanban", 14, t.accent)))
      .when(!snap?.boards?.length, (x) => x.child(div().flex_none().font_semibold().child("Hermes")))
      .when(Boolean(snap?.boards?.length), (x) => x.child(this.boardButton(t, c, machine, snap)))
      .child(h_flex().flex_1().min_w(0).justify_end().text_size(11.5).text_color(t.dim)
        .when(!pinned, (e) => e.child(div().min_w(0).truncate().child(machine ?? ""))))
      .when(Boolean(machine), (x) => x
        .child(this.headButton("new", "plus", false, "Nueva tarea en este board", () => this.openCreate(machine, snap?.boardSlug ?? null), t, c))
        .child(this.headButton("refresh", "refresh", false, tip, (cx) => { this.refresh(machine); cx.notify(); }, t, c, { spin: busy, alarm: failed || nopoll }))
        .child(this.headButton("filter", "filter", this.filtering, this.filtering ? "Ocultar prioridad, agrupación y orden" : "Prioridad, agrupación y orden",
          (cx) => { this.setFiltering(!this.filtering); cx.notify(); }, t, c, { marked: hiddenSet })))
      // Settings, also without a Hermes; gold with a slow shine while a newer release is out.
      .child(this.headButton("settings", "settings", false, gear.tip === "Settings" ? "Ajustes" : gear.tip, () => this.openSettings(machine), t, c, { gold: gear.update }));
  }

  // Dux: the board selector, a dropdown as the agent button: the board's short name and a red count of what waits for
  // a person on it (Blocked + Review). The menu lists every board with its counts; a pick is remembered per machine.
  boardButton(t, c, machine, snap) {
    const shown = snap.boards.find((b) => b.slug === snap.boardSlug) ?? null, n = waiting(shown);
    const others = snap.boards.filter((b) => b.slug !== snap.boardSlug).reduce((k, b) => k + waiting(b), 0);
    const items = snap.boards.map((b) => [b.slug, boardLabel(b), [b.total ? `${b.total}` : "vacío", waiting(b) ? `${waiting(b)} te esperan` : null].filter(Boolean).join(" · "), waiting(b) > 0]);
    return h_flex().id("board-pick").h(26).min_w(0).px(8).gap(6).flex_shrink(1).items_center().rounded(6).text_size(13).font_semibold()
      .border_1().border_color(t.border).bg(t.background).text_color(t.foreground)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${shown?.name ?? snap.boardSlug} en ${machine}${n ? `: ${n} te esperan` : ""}${others ? `. En otros boards: ${others}` : ""}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.openMenu("board", items, snap.boardSlug, 280))
      .child(div().min_w(0).truncate().child(shown ? boardLabel(shown) : snap.boardSlug ?? "—"))
      .when(n > 0, (e) => e.child(h_flex().h(16).px(5).flex_none().items_center().rounded(4).bg(alpha(c.red, "26"))
        .text_size(10.5).font_semibold().text_color(c.red).child(String(n))))
      // What waits on the other boards, said as a number ("+16"), quieter than this board's count.
      .when(others > 0, (e) => e.child(div().flex_none().text_size(10.5).font_medium().text_color(alpha(c.red, "bb")).child(`+${others}`)))
      .child(glyph("chevron-down", 12, t.muted));
  }

  // A header button as ghchecker's: a 14 px icon in a 24 px hit area; on: the selected background. `marked`: a grey
  // dot (a hidden filter is set); `alarm`: the icon and a dot in red; `gold`: an update is out (icon, dot, shine).
  headButton(id, name, on, tip, onClick, t, c, { spin = false, alarm = false, gold = false, marked = false } = {}) {
    const G = goldOf(t), icon = glyph(name, 14, alarm ? c.red : gold ? G : on ? t.accent : t.muted);
    return div().id(id).relative().w(24).h(24).flex_none().flex().items_center().justify_center().rounded(6)
      .border_1().border_color(on ? t.accent : CLEAR)
      .when(on, (e) => e.bg(activeBg(t))).when(gold, (e) => e.bg(alpha(G, "1a"))).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .cursor_pointer().hover((s) => s.bg(gold ? alpha(G, "33") : on ? activeBg(t) : t.hover)).on_click((_e, cx) => onClick(cx))
      // The shine: a gold layer that breathes every 2.4 s, natively (no render runs for it).
      .when(gold, (e) => e.child(div().absolute().top(0).left(0).size(22).rounded(6).bg(alpha(G, "38")).loop("opacity", { from: 0.15, to: 1, period: 2400 })))
      .child(spin ? icon.spin(900) : icon)
      .when(marked || alarm || gold, (e) => e.child(div().absolute().top(2).right(2).size(6).rounded(3).bg(gold ? G : alarm ? c.red : t.muted)));
  }

  // One red strip per other visible instance with a needs-you event not seen yet (a task that stays blocked does not
  // count). "Go to pane" reads spaces and panes at the click, so it lands where that machine's Hermes is now; the panel
  // then follows by itself and opening it there clears the event.
  strips(t, c, shown) {
    const unseen = shared("hermes-kanban.unseen");
    return visibleMachines(spaces()).filter((m) => m !== shown && needsYou(unseen, m)).map((m) =>
      h_flex().id(`needs-${m}`).h(32).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .bg(alpha(c.red, "14")).text_size(12).cursor_pointer().hover((s) => s.bg(alpha(c.red, "26")))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => {
          const target = jumpTarget(m, { spaces: spaces(), panes: panes() }, shared("hermes-kanban.lastPanes"));
          if (target) run("pane.focus", target);
        })
        .child(div().size(7).flex_none().rounded(4).bg(c.red).loop("opacity", { from: 0.35, to: 1, period: 1600 }))
        .child(div().flex_1().min_w(0).truncate().child(`${m} te espera`))
        .child(div().flex_none().text_color(t.muted).child("Ir al panel →")));
  }

  // The agent button: 24 px, the selected background while agents are picked.
  dropButton(id, label, on, t, onClick) {
    return h_flex().id(id).h(24).max_w(130).px(8).gap(4).flex_none().items_center().rounded(6).text_size(12)
      .bg(on ? activeBg(t) : CLEAR).border_1().border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.muted)
      .cursor_pointer().hover((s) => s.bg(on ? activeBg(t) : t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(onClick)
      .child(div().min_w(0).truncate().child(label)).child(glyph("chevron-down", 12, on ? t.accent : t.muted));
  }

  // The filter bar. Dux: the search on its own full-width row (Spanish labels do not fit beside it in a 400 px panel),
  // then state and the agents (a menu that picks several; not in single agent mode). The filter button adds a row
  // below a divider: priority, grouping (by agent not in single agent mode) and the sort toggle; it wraps when the
  // panel is narrow. A "solo problemas" chip shows while the status bar's problems narrow the list.
  filterBar(t, agents, picked, single) {
    const label = (text) => div().flex_none().mr(4).text_size(11).text_color(t.muted).child(text);
    const pick = (patch) => (_k, cx) => { this.setFilter(patch(_k)); cx.notify(); };
    const typed = this.query !== "", c = tones(t);
    return v_flex().flex_none().border_b(1).border_color(t.border)
      .child(h_flex().px(8).pt(8)
        .child(h_flex().id("search").flex_1().min_w(0).h(26).px(8).gap(6).items_center().rounded(6).bg(t.surface ?? CLEAR)
          .border_1().border_color(this.inputFocused ? t.accent : t.input ?? t.border).cursor_text()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(glyph("search", 12, this.inputFocused ? t.accent : t.muted))
          .child(Input.new(this.input).flex_1().min_w(0).h_full().text_size(12).text_color(t.foreground))
          .when(typed, (e) => e.child(div().id("search-clear").size(16).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
            .tooltip("Borrar búsqueda").hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { this.input.set_value(""); this.query = ""; cx.notify(); })
            .child(glyph("close", 12, t.muted))))))
      .child(h_flex().gap(8).items_center().px(8).pt(6).pb(6).when(this.filtering, (e) => e.border_b(1).border_color(t.border))
        .child(segmented("state", [["open", "Abiertas"], ["done", "Hechas"], ["all", "Todas"]], this.f.state, t, pick((k) => ({ state: k }))))
        .child(div().flex_1())
        .when(this.onlyProblems, (e) => e.child(h_flex().id("only-problems").h(22).px(7).gap(4).flex_none().items_center().rounded(6)
          .bg(alpha(c.red, "1f")).border_1().border_color(alpha(c.red, "66")).text_size(11.5).text_color(c.red).cursor_pointer()
          .tooltip("Ver todas las tareas otra vez").hover((s) => s.bg(alpha(c.red, "33")))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { this.onlyProblems = false; cx.notify(); })
          .child("Problemas").child(glyph("close", 11, c.red))))
        .when(!single, (e) => e.child(this.dropButton("agent", agentsLabel(picked), picked.length > 0, t,
          () => this.openMenu("agents", [["all", "Todos los agentes"], ...agents.map((a) => [a, a]), ["none", "sin agente"]], picked)))))
      .when(this.filtering, (e) => e.child(h_flex().flex_wrap().gap_x(10).gap_y(6).items_center().px(8).pt(6).pb(6)
        .child(h_flex().flex_none().items_center()
          .child(label("Prio"))
          .child(segmented("prio", [["all", "Todas"], ["p1", "P1"], ["p2", "P2"], ["p3+", "P3+"]], this.f.prio, t, pick((k) => ({ prio: k })))))
        .child(h_flex().flex_none().items_center()
          .child(label("Agrupar"))
          .child(segmented("group", [["status", "Estado"], ...(single ? [] : [["agent", "Agente"]]), ["none", "No"]], single && this.f.group === "agent" ? "status" : this.f.group, t, pick((k) => ({ group: k }))))
          .child(div().w(4).flex_none())
          .child(this.headButton("sort", "arrow-up-down", false, this.f.sort === "oldest" ? "Más antiguas primero" : "Más recientes primero",
            (cx) => { this.setFilter({ sort: this.f.sort === "oldest" ? "newest" : "oldest" }); cx.notify(); }, t, tones(t))))));
  }

  // ---- drawing: the list ----
  // Rows have a fixed height so the list can be virtual. A virtual list's rows take no handlers; the list reports
  // clicks by key. Each row carries its key (lib/board.js taskKey: machine and ID) as id: GPUI repaints a hover change
  // only for an element with an identity (scripts/hoverids.mjs).
  // Dux: a row that needs a person (blocked, review) carries dux-triage's tint of a blocked agent; every row keeps a
  // 1 px border so the tinted ones do not shift.
  row(key, size, t, urgent = null) {
    return h_flex().id(key).h(size).w_full().flex_none().px(8).gap(9).items_center().rounded(7).cursor_pointer().overflow_hidden()
      .border_1().border_color(urgent ? alpha(urgent, "40") : CLEAR).when(Boolean(urgent), (e) => e.bg(alpha(urgent, "12")))
      .hover((s) => s.bg(urgent ? alpha(urgent, "24") : t.hover));
  }
  taskRow(task, key, size, x) {
    const { t, c, mono } = x, s = look(task.status, t, c, mono), hint = hintOf(task, x.defaultAssignee, { single: x.single }), prio = prioLabel(task.priority);
    const age = ago(shownTime(task), Date.now() / 1000);
    // Dux: the hint (why it is blocked, what waits) leads the second line where the eye lands; the agent and the age
    // follow. The ID moved to the overlay's head (and search still finds it).
    const meta = [x.single ? null : task.assignee ?? "—", age].filter(Boolean).join(" · ");
    const tint = hint && (hint.tone === "red" ? c.red : mono ? t.muted : c[hint.tone] ?? t.muted);
    const urgent = NEEDS_YOU.includes(task.status) ? c.red : null;
    return this.row(key, size, t, urgent).child(glyphOf(s.icon, 15, s.color))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().truncate().font_medium().child(task.title))
        .child(h_flex().gap(4).items_center().overflow_hidden().text_size(11).text_color(t.muted)
          .when(Boolean(hint), (e) => e.child(div().min_w(0).truncate().text_color(tint).child(hint.text)).child(div().flex_none().child("·")))
          .child(div().flex_none().child(meta || shownId(task.id)))))
      .child(h_flex().flex_none().gap(8).items_center().text_size(11).text_color(t.muted)
        // Dux: the worker terminal the task names (lib/terminals.js); the overlay has the button that goes there.
        .when(Boolean(task.refs?.length), (e) => e.child(h_flex().gap(3).items_center().text_color(t.accent)
          .child(glyph("terminal", 12, t.accent)).child(div().font_family("JetBrains Mono").child(task.refs[0].split("/").pop()))))
        .when(task.comments > 0, (e) => e.child(h_flex().gap(3).items_center().child(glyph("comment", 12, t.muted)).child(String(task.comments))))
        .when(Boolean(prio), (e) => e.child(chip(prio, t))));
  }
  // A group's heading: its status color (grouped by status), name and count, and the red alert when it needs you.
  heading(g, size, x) {
    const { t, c, mono } = x, status = x.group === "status";
    return h_flex().h(size).w_full().flex_none().px(8).pt(8).gap(7).items_center().text_size(12)
      .when(status, (e) => e.child(div().size(7).flex_none().rounded(4).bg(look(g.key, t, c, mono).color)))
      .child(div().min_w(0).truncate().font_semibold().child(g.label))
      // Dux: the count in a pill beside the name (red tint when the group needs you), as dux-triage's head badge.
      .child(h_flex().h(16).px(5).flex_none().items_center().rounded(4).text_size(10.5).font_semibold()
        .bg(g.needsYou ? alpha(c.red, "26") : t.raised ?? t.hover).text_color(g.needsYou ? c.red : t.muted)
        .child(String(g.count)))
      .when(g.needsYou, (e) => e.child(glyph("alert", 12, c.red)))
      .child(div().flex_1());
  }

  // The rows as entries { key, size, draw, open }: what the virtual list places and what a click opens.
  entriesOf(groups, x) {
    const entry = (key, draw, open) => ({ key, size: ROW, draw: (sz) => draw(sz, key), open });
    return groups.flatMap((g, i) => [
      { key: `g:${i}:${g.key}`, size: HEADING, draw: (sz) => this.heading(g, sz, x), open: null },
      ...g.tasks.map((task) => entry(taskKey(task), (sz, key) => this.taskRow(task, key, sz, x), () => this.openTask(task))),
    ]);
  }

  list(t, c, snap, agents, machine, single) {
    // Single agent mode never groups by agent: the names stay hidden.
    const group = single && this.f.group === "agent" ? "status" : this.f.group;
    const only = this.onlyProblems && Array.isArray(snap.problemIds) ? snap.problemIds : null;
    const tasks = filterTasks(snap.board.tasks, { state: only ? "all" : this.f.state, query: this.query, agents, prio: this.f.prio, single, only });
    const box = v_flex().flex_1().min_h(0).relative().px(6).py(4);
    if (!tasks.length) {
      this.entries = [];
      const narrowed = this.query.trim() !== "" || agents.length > 0 || this.f.prio !== "all";
      const text = narrowed ? "Ninguna tarea coincide" : { open: "No hay tareas abiertas en este board", done: "No hay tareas hechas en este board" }[this.f.state] ?? "Este board no tiene tareas";
      return box.child(div().px(16).py(28).text_size(12).text_center().text_color(t.dim).child(text));
    }
    const groups = groupTasks(tasks, group, attentionOrder(snap.workflow?.order ?? ORDER), snap.workflow?.labels ?? {}, this.f.sort);
    const items = this.entries = this.entriesOf(groups, { t, c, mono: this.settings["status.color"] === "mono", defaultAssignee: snap.defaultAssignee, single, group });
    const byKey = new Map(items.map((x) => [x.key, x]));
    const id = `list-${machine}-${snap.boardSlug ?? ""}`;
    return box
      .child(v_virtual_list(id, items.length, items.map((x) => x.size), (n) => items[n].key,
        (range) => items.slice(range.start, range.end).map((x) => x.draw(x.size)))
        .size_full()
        .on_item_click((key) => byKey.get(key)?.open?.()))
      .child(Scrollbar.vertical(id).absolute().inset_0());
  }

  // One line: running tasks and problems (red above 0) on the left, or a warning when the last poll failed; the
  // gateway's dot (green running, red stopped) and the Hermes version on the right. No sync time, unless no poll came
  // for three paces: then a quiet "synced 4m ago" says the board may be old.
  statusBar(t, c, snap) {
    const running = (snap.board?.tasks ?? []).filter((x) => x.status === "running").length, n = snap.problems;
    const stale = staleFor(snap, Date.now(), this.settings);
    const gw = snap.status, up = gw?.running === true, version = gw?.version ? String(gw.version).replace(/^v/i, "") : null;
    const bridge = snap.mode === "bridge";
    return h_flex().id("status-bar").h(28).flex_none().px(12).gap(12).items_center().border_t(1).border_color(t.border).bg(t.chrome ?? t.background)
      .text_size(11.5).text_color(t.muted)
      .child(snap.error
        ? h_flex().id("sync-warning").min_w(0).gap(5).items_center().text_color(c.red).tooltip(snap.error)
          .child(glyph("alert", 12, c.red)).child(div().min_w(0).truncate().child(`Falló la sincronización: ${snap.error}`))
        : h_flex().flex_none().gap(5).items_center()
          .when(running > 0, (e) => e.text_color(t.working ?? t.muted))
          .child(`${running} en curso`)
          // Dux: the problems are a filter: a click shows only those tasks (Hermes' diagnostics of severity warning
          // or worse), another shows all again.
          .when(typeof n === "number", (e) => e.child("·").child(div().id("problems").text_color(n > 0 ? c.red : t.muted)
            .when(n > 0, (x) => x.font_medium().cursor_pointer().hover((s) => s.underline())
              .tooltip(this.onlyProblems ? "Ver todas las tareas" : "Ver solo las tareas con diagnósticos de Hermes (aviso o peor)")
              .on_click((_e, cx) => { this.onlyProblems = !this.onlyProblems; cx.notify(); }))
            .child(`${n} ${n === 1 ? "problema" : "problemas"}`))))
      .when(stale !== null && !snap.error, (x) => x.child(div().id("sync-stale").flex_none().text_color(t.dim)
        .tooltip("No llegó ninguna revisión en un rato: este board puede estar viejo. Tras reiniciar Herdr o actualizar el mod se reanuda en menos de 3 minutos.")
        .child(`sincronizado hace ${ago(snap.at / 1000, Date.now() / 1000).replace(/^ahora$/, "1m")}`)))
      .child(div().flex_1())
      // Dux: the machine, and how this panel reads the board in the tooltip ("puente": Hermes' Kanban router run on the
      // machine, without the gateway's sign-in).
      .child(h_flex().id("gateway").min_w(0).gap(5).items_center()
        .tooltip(`${snap.machine ?? ""}: ${up ? "gateway en marcha" : `gateway ${gw?.state ?? "detenido"}`}${bridge ? ". Acceso por puente local: el router Kanban de Hermes corre en la máquina con su Python; sin llave, sin sesión y sin reiniciar el gateway." : ""}`)
        .child(div().min_w(0).truncate().text_color(t.dim).child(snap.machine ?? ""))
        .child(div().size(7).flex_none().rounded(4).bg(up ? c.green : c.red)).child(div().flex_none().child(version ? `Hermes v${version}` : "Gateway")));
  }

  // ---- the agent menu (a popup of this mod) ----
  // Picks several: each row toggles its agent with a checkbox and the menu stays open; "All agents" clears the picks.
  // Every change goes to the panel through shared "hermes-kanban.pick".
  renderMenu(t) {
    const m = this.menu;
    if (m.kind === "board") return this.renderBoardMenu(t);
    const picked = m.value ?? [];
    const box = (on) => div().size(14).flex_none().flex().items_center().justify_center().rounded(4)
      .when(on, (e) => e.bg(t.accent).child(glyph("check", 11, t.accent_foreground ?? t.background)))
      .when(!on, (e) => e.border_1().border_color(t.border));
    return v_flex().id("menu").size_full().p(6).gap(1).overflow_y_scroll().bg(t.popover).text_color(t.foreground).text_size(12)
      .children(m.items.map(([value, label], i) => h_flex().id(`menu-${i}`).h(28).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          m.value = toggleAgent(picked, value);
          setShared("hermes-kanban.pick", { kind: m.kind, value: m.value, at: Date.now() });
          cx.notify();
        })
        .when(value === "all", (e) => e.text_color(t.muted).child(div().w(14).flex_none()))
        .when(value !== "all", (e) => e.child(box(picked.includes(value))))
        .child(div().flex_1().truncate().child(label))));
  }
  // Dux: the boards of a machine, one pick: name, how many cards and what waits; the menu closes on a pick.
  renderBoardMenu(t) {
    const m = this.menu, c = tones(t);
    return v_flex().id("menu").size_full().p(6).gap(1).overflow_y_scroll().bg(t.popover).text_color(t.foreground).text_size(12.5)
      .children(m.items.map(([value, label, detail, alert], i) => {
        const on = value === m.value;
        return h_flex().id(`menu-${i}`).h(28).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer()
          .bg(on ? t.hover : CLEAR).hover((s) => s.bg(t.hover))
          .on_click(() => {
            setShared("hermes-kanban.pick", { kind: "board", value, at: Date.now() });
            if (m.overlay) closeOverlay(m.overlay);
          })
          .child(div().w(14).flex_none().child(on ? glyph("check", 13, t.accent) : div()))
          .child(div().flex_1().min_w(0).truncate().when(on, (e) => e.font_semibold()).child(label))
          .child(div().flex_none().text_size(11).text_color(alert ? c.red : t.muted).child(detail));
      }));
  }

  // Opening the panel on an instance clears its dot: the watcher zeroes the counts of a machine marked seen. One mark
  // per machine (Record<machine, at>), so switching quickly loses none. Marked once per state of the counts, so the
  // write (which re-renders every mod) does not repeat.
  markSeen(machine) {
    const unseen = shared("hermes-kanban.unseen") ?? {}, key = (m) => `${unseen[m]?.needs ?? 0}/${unseen[m]?.done ?? 0}`;
    if (this.seenFor && key(this.seenFor.machine) === "0/0") this.seenFor = null;
    const k = key(machine);
    if (k !== "0/0" && !(this.seenFor?.machine === machine && this.seenFor.k === k)) {
      this.seenFor = { machine, k };
      const marks = shared("hermes-kanban.seen"), base = marks && typeof marks === "object" && typeof marks.machine !== "string" ? marks : {};
      setShared("hermes-kanban.seen", { ...base, [machine]: Date.now() });
      // The dot goes at once, not at the watcher's next beat.
      const cleared = clearUnseen(unseen, machine);
      if (cleared) setShared("hermes-kanban.unseen", cleared);
    }
  }
  // The instance this panel copy shows now, for the watcher (it counts nothing new there); null while hidden or no
  // Hermes. One entry per copy, written only on a change or to renew it (lib/changes.js shownNext).
  setShown(machine) {
    this.copy ??= (Math.random().toString(36).slice(2) + "00000000").slice(0, 8);
    const next = shownNext(shared("hermes-kanban.shown"), this.copy, machine, Date.now());
    if (next) setShared("hermes-kanban.shown", next);
  }

  render(cx) {
    const t = theme();
    if (this.button) {
      // A refresh after an action (panel or overlay) polls that machine now instead of at the next beat.
      const refresh = shared("hermes-kanban.refresh");
      if (this.watch && refresh?.at && refresh.at !== this.refreshAt) {
        this.refreshAt = refresh.at;
        if (this.mine) this.pass(cx, true);
      }
      // The settings (machine.target, follow) again after a Save.
      const config = shared("hermes-kanban.config");
      if (config?.at && config.at !== this.configAt && !checking()) {
        this.configAt = config.at;
        cx.spawn(async (cx) => { this.settings = (await loadSettings(readTextFile, appHome)).values; cx.notify(); });
      }
      return this.toolbar(t);
    }
    if (this.menu) return this.renderMenu(t);
    if (this.viewer) return this.viewer.render(cx);
    if (this.creator) return this.creator.render(cx);
    if (this.dialog) return this.dialog.render(cx);

    this.drawnAt = Date.now();
    if (hidden()) { this.away = true; this.setShown(null); return this.shell(t); }
    const c = tones(t);
    const pick = shared("hermes-kanban.pick");
    if (pick?.at && pick.at !== this.pickedAt) {
      this.pickedAt = pick.at;
      if (pick.kind === "agents" && Array.isArray(pick.value)) this.setFilter({ agents: pick.value.filter((x) => typeof x === "string") });
      if (pick.kind === "board" && typeof pick.value === "string" && this.last?.machine) this.setBoard(this.last.machine, pick.value);
    }
    // The stored picks go to the watcher when nothing is shared yet (localStorage is per mod and props).
    if (!shared("hermes-kanban.board")) { const stored = remembered("board", null); if (stored) setShared("hermes-kanban.board", stored); }
    const config = shared("hermes-kanban.config");
    if (config?.at && config.at !== this.configAt) { this.configAt = config.at; this.readSettings(cx); }

    // Follow me: the board of the Hermes on the focused pane's machine, and nothing else. Any pane there counts, a
    // shell as well. Only a click into this panel (a mod block has the keyboard) keeps the last one (lib/instances.js).
    const view = { spaces: spaces(), panes: panes() };
    const boards = shared("hermes-kanban.boards") ?? {};
    const focus = this.last = focusedInstance({ ...view, focused: focused(), boards, ...focusOpts(this.settings) }, this.last);
    this.focusKey = JSON.stringify(focus);
    if (!focus.hermes) {
      this.setShown(null);
      this.entries = [];
      const target = targetMachine(this.settings);
      return this.shell(t).child(this.header(t, c, null, null)).children(this.strips(t, c, null))
        .child(blankslate(t, { icon: "kanban", title: target ? `${target} no tiene Hermes` : "No hay Hermes en esta máquina", tone: t.muted,
          body: target ? [`La última revisión no encontró un tablero de Hermes (~/.hermes/kanban.db) en ${target}.`, "Cambia la máquina de Hermes en Ajustes, o enfoca un panel de otra máquina con Hermes."]
            : ["El panel muestra el Hermes de la máquina del panel enfocado.", "Fija una máquina de Hermes en Ajustes para verla desde cualquier panel."] }));
    }
    const before = shared("hermes-kanban.lastPanes") ?? {}, lastPanes = rememberPane(before, focus, view.panes);
    if (lastPanes !== before) setShared("hermes-kanban.lastPanes", lastPanes);
    const visible = hostWindow()?.visible !== false;
    this.setShown(visible ? focus.machine : null);
    if (visible) this.markSeen(focus.machine);

    const snap = boards?.[focus.machine];
    const shell = this.shell(t).child(this.header(t, c, focus.machine, snap)).children(this.strips(t, c, focus.machine));
    this.entries = [];
    if (!snap) return shell.child(blankslate(t, { icon: "running", title: `Leyendo ${focus.machine}…`, body: "La primera lectura por el puente local tarda unos segundos." }));
    const access = snap.access?.state ?? "unknown";
    if (snap.unsupported) {
      return shell.child(blankslate(t, { icon: "alert", title: snap.unsupported, body: "Su board responde con una forma que esta versión de Hermes Kanban no conoce." }))
        .child(this.statusBar(t, c, snap));
    }
    // Access to set up or fix, or a setup running on this machine (access.js). A gateway that went down keeps its last
    // board, unless its restart is one this panel asked for.
    if (this.access.showing(focus.machine, snap) || (access !== "ok" && access !== "unknown" && !(access === "gateway_down" && snap.board))) {
      return shell.child(this.access.draw(t, c, focus.machine, snap));
    }
    if (!snap.board) {
      return shell.child(blankslate(t, snap.error ? { icon: "alert", title: "No se puede leer el board", body: snap.error }
        : snap.hermes ? { icon: "running", title: `Leyendo ${snap.boardSlug ?? "el board"}…` }
          : { icon: "kanban", title: "Sin board en esta máquina", body: `Hermes aún no tiene board Kanban en ${focus.machine}.` }));
    }
    // Single agent mode hides the agent filter and lifts it; an agent this board does not have filters nothing.
    const single = isSingleAgent(this.settings, focus.machine), agents = snap.board.assignees;
    const picked = pickedAgents(this.f.agents, agents, single);
    return shell
      .child(this.filterBar(t, agents, picked, single))
      .child(this.list(t, c, snap, picked, focus.machine, single))
      .child(this.statusBar(t, c, snap));
  }
}
