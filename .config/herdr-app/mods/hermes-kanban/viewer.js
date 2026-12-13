// The task overlay: one task of one machine in a large dialog. The head with title, ID, status, agent and age; the
// blocked box, the description, the activity and the comment box on the left; agent, moves, priority, runs and
// archive on the right. Layout after ghchecker's viewer (MIT), mods/ghchecker/viewer.js.
//
// The machine comes from the props and stays: every read goes to it, every write goes through api.act() on the task,
// which carries that machine. The focus is never read here. After each action the line at the bottom tells what
// Hermes answered (the status of the PATCH answer, not the one sent), the task is read again and the watcher polls
// the machine now (shared "hermes-kanban.refresh").
//
// Dux: the task's board comes from the props as its machine does, and goes with every read and write. "Ir al worker"
// (the aside's first part): the herdr terminals the task, its comments, its events and its runs name
// (lib/terminals.js), each a button that brings that terminal to the front as dux-triage does (agent.focus, or
// pane.focus { terminal } for a plain one) and closes the overlay.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextView, TextareaState, Textarea } from "gpui-base";
import { theme, closeOverlay, shared, setShared, exec, notify, checking, readTextFile, appHome, run, terminals, agents, hc } from "herdr";
import { tones, alpha, glyph, glyphOf, segmented, button, pill, look, openUrl, activeBg, trackFocus, fieldBorder } from "./ui.js";
import { boardLabel } from "./lib/boards.js";
import { safeMarkdown, safeLink, shownId } from "./lib/text.js";
import { createApi } from "./lib/api.js";
import { normalizeDetail } from "./lib/board.js";
import { allowedMoves, outcomeText, commentAndUnblock, mergePatched, failureOf } from "./lib/moves.js";
import { loadSettings, isSingleAgent } from "./lib/settings.js";
import { authorOf } from "./lib/author.js";
import { activityOf, blockReason, runLine, prioChoices, prioLabel } from "./lib/view.js";
import { ago } from "./lib/time.js";
import { workerTargets, focusCommand } from "./lib/terminals.js";

const CLEAR = "#00000000";
const ok = (r) => r?.code >= 200 && r?.code < 300;
const message = (e) => String(e?.message ?? e);
const nowSeconds = () => Date.now() / 1000;
// Dux: herdr's agent states in Spanish, for the worker buttons' tooltips.
const ST = { blocked: "bloqueado", working: "trabajando", done: "terminó", idle: "en espera", unknown: "desconocido" };
const since = (at) => { const a = ago(at, nowSeconds()); return a === "" ? "" : a === "ahora" ? "ahora" : `hace ${a}`; };

export class TaskViewer {
  // { machine, board, id }: the task's source machine, its board and its ID.
  constructor({ machine, board = null, id }, overlay, cx) {
    this.machine = machine;
    this.board = board;
    this.id = id;
    this.overlay = overlay;
    this.api = createApi(exec, (m) => this.modeOf(m));
    this.detail = null; this.error = null; this.note = null; this.busy = null; this.archiving = false; this.settings = null;
    // The row of the board, drawn until the full task is in.
    this.task = (this.snap()?.board?.tasks ?? []).find((t) => t.id === id && (t.board ?? null) === board) ?? null;
    this.box = TextareaState.new({ placeholder: "Escribe un comentario" });
    this.box.set_auto_grow(3, 10);
    this.box.on("change", (_e, cx) => { const any = Boolean(this.box.value().trim()); if (any !== this.typed) { this.typed = any; cx.notify(); } });
    this.box.on("submit", (e, cx) => { if (e.secondary) this.comment(cx); });
    trackFocus(this.box, this, "box");
    if (checking()) return;
    cx.spawn(async (cx) => { this.settings = (await loadSettings(readTextFile, appHome)).values; cx.notify(); });
    this.loadMachines(cx);
    this.load(cx);
  }

  // The watcher's snapshot of this overlay's machine (workflow, assignees, access mode).
  snap() { return shared("hermes-kanban.boards")?.[this.machine] ?? null; }
  // The access mode for createApi; the last one seen stays when the machine leaves the visible list.
  modeOf(machine) {
    const m = shared("hermes-kanban.boards")?.[machine]?.mode ?? null;
    if (machine === this.machine && m) this.mode = m;
    return m ?? (machine === this.machine ? this.mode ?? null : null);
  }
  labels() { return this.snap()?.workflow?.labels ?? {}; }
  label(status) { return this.labels()[status] ?? status; }

  // The machines herdr knows (hc machine ls), so an address on an unknown one is no worker.
  loadMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        const list = JSON.parse(r.stdout || "{}")?.machines;
        this.machines = Array.isArray(list) ? list.map((m) => m?.name).filter((n) => typeof n === "string") : [];
      } catch { this.machines = []; }
      cx.notify();
    });
  }

  load(cx) {
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await this.api.task(this.machine, this.id, this.board);
        if (r.code === 200 && r.json?.task) {
          this.detail = normalizeDetail(r.json, this.machine, this.board);
          this.task = this.detail.task;
          this.error = null;
        } else {
          this.error = r.code === 404 ? "Esta tarea ya no está en el board." : `No se puede leer la tarea: ${failureOf(r)}`;
        }
      } catch (e) {
        this.error = `No se puede leer la tarea: ${message(e)}`;
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  // After an action: the watcher polls this machine now, and the task is read again.
  done(cx) {
    const machine = this.machine;
    setShared("hermes-kanban.refresh", { machine, at: Date.now() });
    this.load(cx);
  }

  // One PATCH through act() (the task's machine). `say(task)` makes the line from the task Hermes answered with.
  patch(fields, say, cx) {
    if (this.busy || !this.task) return;
    const before = this.task;
    this.busy = "Guardando"; this.note = null; this.archiving = false;
    cx.spawn(async (cx) => {
      try {
        const r = await this.api.act(this.task, "patch", fields);
        if (!ok(r)) this.note = { text: `Hermes lo rechazó: ${failureOf(r)}`, tone: "red" };
        else if (!r.task) this.note = { text: "La tarea ya no está en el board.", tone: "red" };
        else {
          this.task = mergePatched(before, r.task);
          this.note = { text: say(this.task, before), tone: null };
        }
      } catch (e) {
        this.note = { text: message(e), tone: "red" };
      } finally {
        this.busy = null;
        this.done(cx);
        cx.notify();
      }
    });
    cx.notify();
  }
  move(status, cx) {
    this.patch({ status }, (t) => {
      const text = outcomeText(status, t, this.labels());
      return text === this.label(t.status) ? `Movida a ${text}` : text;
    }, cx);
  }
  // null unassigns (the api sends "", the only value Hermes reads as unassign).
  assign(name, cx) {
    this.patch({ assignee: name }, (t, before) => `${name ? `Asignada a ${name}` : "Sin asignar"}. ${outcomeText(before.status, t, this.labels())}`, cx);
  }
  prioritize(n, cx) {
    this.patch({ priority: n }, (t, before) => `Prioridad ${prioLabel(t.priority) ?? "ninguna"}. ${outcomeText(before.status, t, this.labels())}`, cx);
  }
  // Two clicks: the first asks, the second archives (a PATCH; this mod never deletes).
  archive(cx) {
    if (!this.archiving) { this.archiving = true; cx.notify(); return; }
    this.patch({ status: "archived" }, (t) => (t.status === "archived" ? "Archivada. La tarea sale del board." : outcomeText("archived", t, this.labels())), cx);
  }

  typedText() { return this.box.value().trim(); }
  // Who the comment comes from: the settings' name, else the Mac user's (lib/author.js).
  author() { return authorOf(this.settings, shared("hermes-kanban.osName")); }
  clearBox() { this.box.set_value(""); this.typed = false; }
  comment(cx) {
    const text = this.typedText();
    if (!text || this.busy || !this.task) return;
    this.busy = "Comentando"; this.note = null;
    cx.spawn(async (cx) => {
      try {
        const r = await this.api.act(this.task, "comment", { body: text, author: this.author() });
        if (ok(r)) { this.clearBox(); this.note = { text: "Comentario añadido.", tone: null }; }
        else this.note = { text: `Comentario no añadido: ${failureOf(r)}`, tone: "red" };
      } catch (e) {
        this.note = { text: `Comentario no añadido: ${message(e)}`, tone: "red" };
      } finally {
        this.busy = null;
        this.done(cx);
        cx.notify();
      }
    });
    cx.notify();
  }
  // Comment first, then PATCH to ready; a refused PATCH keeps the comment, and the line says so.
  commentAndUnblock(cx) {
    const text = this.typedText();
    if (!text || this.busy || !this.task) return;
    this.busy = "Comentando"; this.note = null;
    cx.spawn(async (cx) => {
      try {
        const r = await commentAndUnblock(this.api, this.task, text, this.author());
        if (r.commented) this.clearBox();
        if (r.moved) {
          this.task = mergePatched(this.task, r.moved);
          this.note = { text: `Comentario añadido. ${outcomeText("ready", r.moved, this.labels())}`, tone: null };
        } else if (r.commented) {
          this.note = { text: `Comentario añadido, pero la tarea sigue bloqueada: ${r.error}`, tone: "red" };
        } else {
          this.note = { text: `Comentario no añadido: ${r.error}`, tone: "red" };
        }
      } finally {
        this.busy = null;
        this.done(cx);
        cx.notify();
      }
    });
    cx.notify();
  }

  // ---- the top ----
  top(task, t, c) {
    const mono = this.settings?.["status.color"] === "mono";
    const single = !this.settings || isSingleAgent(this.settings, this.machine);
    const meta = task ? [single ? null : task.assignee ?? "sin asignar", task.createdAt != null ? `creada ${since(task.createdAt)}` : null,
      `${task.comments} ${task.comments === 1 ? "comentario" : "comentarios"}`].filter(Boolean).join(" · ") : "";
    return v_flex().flex_none().gap(10).px(20).pt(18).pb(14).border_b(1).border_color(t.border)
      .child(h_flex().gap(10).items_center()
        .child(h_flex().flex_1().min_w(0).gap(8).flex_wrap().items_center().text_size(17).font_semibold()
          .child(div().child(task?.title || `Cargando ${shownId(this.id)}…`))
          // The ID without Hermes' "t_": a click copies it. Dux: a small mono pill, as the terminal badges of dux-pane.
          .child(div().id("copy-id").h(20).px(6).flex().items_center().rounded(4).border_1().border_color(t.border).bg(t.raised ?? CLEAR)
            .font_normal().font_family("JetBrains Mono").text_size(11).text_color(t.muted).cursor_pointer().tooltip("Copiar ID")
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { cx.write_to_clipboard(shownId(this.id)); notify({ title: "Copiado", body: shownId(this.id), level: "success", timeout: 2500 }); })
            .child(shownId(this.id))))
        .when(Boolean(this.busy) || this.loading, (e) => e.child(h_flex().flex_none().gap(6).items_center().text_size(12).text_color(t.muted)
          .child(glyphOf("running", 12, t.muted)).child(this.busy ?? "Leyendo")))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(this.where()))
        .child(button("close-overlay", "", t, () => closeOverlay(this.overlay), { icon: "close", tooltip: "Cerrar (Esc)" })))
      .when(Boolean(task), (e) => e.child(h_flex().gap(10).items_center()
        .child(pill(this.label(task.status), look(task.status, t, c, mono).color))
        .child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(meta))))
      .when(Boolean(this.error), (e) => e.child(div().text_size(12).text_color(c.red).child(this.error)));
  }

  // Dux: where the task lives, as the panel names it: "Estudio Forja · sinope-hermes" (the board's name, its slug
  // until the list arrives).
  where() {
    if (!this.board) return this.machine;
    const b = this.snap()?.boards?.find((x) => x.slug === this.board);
    return `${b ? boardLabel(b) : this.board} · ${this.machine}`;
  }

  // ---- the left column ----
  // Dux: review waits for a person as blocked does, so it gets its box too: what the agent left (its summary) and the
  // moves that settle it, right there: Done first when Hermes allows it, the others after; "send back" is a comment.
  reviewBox(task, t, c) {
    const busy = Boolean(this.busy), workflow = this.snap()?.workflow ?? null;
    const moves = workflow ? allowedMoves(workflow, task.status) : [];
    const ordered = [...moves.filter((s) => s === "done"), ...moves.filter((s) => s !== "done" && s !== "archived")];
    const summary = task.summary || null;
    return v_flex().flex_none().gap(8).px(14).py(12).rounded(9).border_1().border_color(alpha(c.red, "73")).bg(alpha(c.red, "14"))
      .child(div().font_semibold().text_color(c.red).child("Espera tu revisión"))
      .child(div().text_color(summary ? t.foreground : t.muted).child(summary ?? "El agente no dejó resumen."))
      .when(ordered.length > 0, (e) => e.child(h_flex().gap(6).flex_wrap().children(ordered.map((s) => button(`review-${s}`,
        s === "done" ? "Aprobar (Hecha)" : this.label(s), t, (_e, cx) => this.move(s, cx),
        { small: true, enabled: !busy, ...(s === "done" ? { tone: c.green } : {}) })))))
      .child(div().text_size(11).text_color(t.muted).child("Para pedir cambios, comenta abajo y muévela."));
  }

  blockedBox(task, t, c) {
    const single = !this.settings || isSingleAgent(this.settings, this.machine);
    const reason = blockReason(this.detail, task) ?? "Hermes no dio motivo.";
    return v_flex().flex_none().gap(6).px(14).py(12).rounded(9).border_1().border_color(alpha(c.red, "73")).bg(alpha(c.red, "14"))
      .child(div().font_semibold().text_color(c.red).child(!single && task.assignee ? `${task.assignee} está bloqueado` : "Bloqueada"))
      .child(div().text_color(t.foreground).child(reason))
      .child(div().text_size(11).text_color(t.muted)
        .child(`Responde con un comentario y desbloquea.${task.assignee ? " El agente sigue en el próximo despacho." : ""}`));
  }

  // Hermes' text is untrusted (anyone who reaches the instance can write a task). The description and each comment
  // render as Markdown, as in Hermes' web app, all through here: raw HTML as literal text, no image loaded
  // (lib/text.js safeMarkdown), a click opens only an https link. safeMarkdown once per text, not on every render.
  markdown(id, text) {
    this.md ??= new Map();
    let m = this.md.get(id);
    if (m?.text !== text) this.md.set(id, m = { text, md: safeMarkdown(text) });
    return TextView.markdown(id, m.md).raw_html(false).selectable(true).on_link_click((url) => openUrl(safeLink(url)));
  }
  description(task, t) {
    const body = task?.body?.trim();
    return v_flex().flex_none().rounded(9).border_1().border_color(t.border).overflow_hidden()
      .child(h_flex().h(36).px(12).items_center().bg(t.raised).text_size(12).text_color(t.muted).child("Descripción"))
      .child(div().px(14).py(12).child(!this.detail ? div().text_color(t.muted).child("Cargando…")
        : body ? this.markdown(`body-${this.id}`, body) : div().italic().text_color(t.muted).child("Sin descripción.")));
  }

  activity(t, c) {
    // Single agent mode: an agent's comment is the instance's (no agent names).
    const single = !this.settings || isSingleAgent(this.settings, this.machine), snap = this.snap();
    const agents = single ? [...(snap?.board?.assignees ?? []), snap?.resolvedAssignee, this.task?.assignee].filter(Boolean) : null;
    const items = this.detail ? activityOf(this.detail, { agents, instance: this.machine }) : [];
    const list = v_flex().flex_none();
    if (!this.detail) return list.child(div().py(6).text_size(12).text_color(t.muted).child("Cargando…"));
    if (!items.length) return list.child(div().py(6).text_size(12).text_color(t.muted).child("Sin actividad todavía."));
    return list.children(items.map((a) => h_flex().gap(10).py(7).items_start()
      .child(div().size(8).mt(5).flex_none().rounded(4).bg(a.tone ? c[a.tone] : t.muted))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().child(a.text))
        // A comment's body as Markdown, as in Hermes' web app (safeMarkdown: no image is loaded).
        .when(a.body != null, (e) => e.child(this.markdown(a.key, a.body)))
        .child(div().text_size(11).text_color(t.muted).child(since(a.at))))));
  }

  composer(task, t, c) {
    const busy = Boolean(this.busy), blocked = task.status === "blocked";
    return v_flex().flex_none().mt(4).rounded(9).border_1().border_color(fieldBorder(t, this.focusOn === "box")).overflow_hidden()
      .child(h_flex().h(32).px(12).items_center().bg(t.raised).text_size(12).text_color(t.muted).child("Comentario"))
      .child(div().id("box").px(12).py(10).cursor_text().child(Textarea.new(this.box).w_full().text_size(13).text_color(t.foreground)))
      .child(h_flex().px(10).py(8).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().text_size(11).text_color(t.muted).child("Ctrl+Enter comenta"))
        .child(button("comment", "Comentar", t, (_e, cx) => this.comment(cx), { enabled: Boolean(this.typed) && !busy }))
        .when(blocked, (e) => e.child(button("comment-unblock", "Comentar y desbloquear", t, (_e, cx) => this.commentAndUnblock(cx),
          { primary: true, enabled: Boolean(this.typed) && !busy, tooltip: "Añade el comentario y pide a Hermes mover la tarea a Ready" }))));
  }

  // ---- the right column ----
  // Dux: "Ir al worker". The task's terminals as buttons: a live one (herdr lists it now) brings it to the front and
  // closes the overlay; one herdr does not list (finished, or on a machine without a space) stays grey with a reason.
  workers(task, t, c) {
    const live = terminals().map((x) => x?.address).filter((a) => typeof a === "string");
    const list = agents();
    const targets = workerTargets(this.detail?.refs ?? task.refs ?? [], {
      local: this.settings?.["refs.local_aliases"] ?? ["oficina", "cachyos-ofi"], home: this.machine,
      terminals: live, agents: list.map((a) => a.address), machines: this.machines ?? [],
    });
    if (!targets.length) return null;
    const status = (address) => list.find((a) => a.address === address)?.status ?? null;
    return v_flex().gap(4).children(targets.map((x, i) => {
      const st = status(x.address), tone = st === "blocked" ? c.red : st === "working" ? t.working ?? c.blue : st === "done" ? c.green : t.muted;
      return h_flex().id(`worker-${i}`).h(30).px(8).gap(7).items_center().rounded(7).border_1()
        .border_color(x.known ? alpha(t.accent, "66") : t.border).bg(x.known ? alpha(t.accent, "14") : CLEAR)
        .text_color(x.known ? t.foreground : t.dim)
        .tooltip(x.known ? `Enfocar ${x.address}${st ? ` (${ST[st] ?? st})` : ""}` : `${x.address}: herdr no lo tiene abierto ahora`)
        .when(x.known, (e) => e.cursor_pointer().hover((s) => s.bg(alpha(t.accent, "26")))
          .on_click(() => { run(...focusCommand(x)); closeOverlay(this.overlay); }))
        .child(glyph("terminal", 13, x.known ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().font_family("JetBrains Mono").text_size(12).child(x.address))
        .when(Boolean(st), (e) => e.child(div().size(7).flex_none().rounded(4).bg(tone)))
        .when(x.known, (e) => e.child(div().flex_none().text_size(11).text_color(t.accent).child("Ir →")));
    }));
  }

  aside(task, t, c) {
    const busy = Boolean(this.busy), snap = this.snap(), workflow = snap?.workflow ?? null;
    const quiet = (text) => div().text_size(12).text_color(t.muted).child(text);
    const workers = this.workers(task, t, c);
    const part = (title, body) => v_flex().flex_none().gap(6).child(div().text_size(12).text_color(t.muted).child(title)).child(body);
    const single = !this.settings || isSingleAgent(this.settings, this.machine);

    // Agents: the board's profiles and the current one, with what each runs now, and Unassigned.
    const tasks = snap?.board?.tasks ?? [];
    const names = [...new Set([...(snap?.board?.assignees ?? []), task.assignee].filter(Boolean))];
    const load = (n) => { const k = tasks.filter((x) => x.assignee === n && x.status === "running").length; return k ? `${k} en curso` : "libre"; };
    const agents = v_flex().gap(2).children([...names.map((n) => [n, n, load(n)]), [null, "Sin asignar", ""]].map(([value, label, note], i) => {
      const on = (task.assignee ?? null) === value;
      return h_flex().id(`agent-${i}`).h(28).px(8).gap(6).items_center().rounded(6).text_size(12.5)
        .bg(on ? activeBg(t) : CLEAR).border_1().border_color(on ? t.accent : CLEAR).cursor_pointer().hover((s) => s.bg(on ? activeBg(t) : t.hover))
        .on_click((_e, cx) => { if (!on && !busy) this.assign(value, cx); })
        .child(div().w(14).flex_none().child(on ? glyph("check", 13, t.accent) : div()))
        .child(div().flex_1().min_w(0).truncate().child(label))
        .child(div().flex_none().text_size(11).text_color(t.muted).child(note));
    }));

    const moves = workflow ? allowedMoves(workflow, task.status) : [];
    const moveBox = !workflow ? quiet("Los movimientos llegan con la próxima revisión.")
      : !moves.length ? quiet("Hermes no permite moverla desde este estado.")
        : v_flex().gap(6)
          .child(h_flex().gap(6).flex_wrap().children(moves.map((s) => button(`move-${s}`, this.label(s), t, (_e, cx) => this.move(s, cx),
            { small: true, enabled: !busy, ...(s === "ready" ? { tone: c.blue } : {}) }))))
          .child(div().text_size(11).text_color(t.muted).child("Solo los movimientos que Hermes permite desde el estado actual."));

    const runs = [...(this.detail?.runs ?? [])].sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
    const runBox = !this.detail ? quiet("Cargando…") : !runs.length ? quiet("Sin ejecuciones todavía.")
      : v_flex().gap(4).children(runs.map((r, i) => div().text_size(12).text_color(i === 0 ? t.foreground : t.muted).child(runLine(r, nowSeconds()))));

    return v_flex().id("aside").w(280).flex_none().min_h(0).overflow_y_scrollbar().border_l(1).border_color(t.border).bg(t.surface ?? t.background).p(16).gap(18)
      .when(Boolean(workers), (e) => e.child(part("Ir al worker", workers)))
      .when(!single, (e) => e.child(part("Agente", agents)))
      .child(part("Mover a", moveBox))
      .child(part("Prioridad", segmented("prio", prioChoices(task.priority), task.priority, t, (n, cx) => { if (n !== task.priority && !busy) this.prioritize(n, cx); })))
      .child(part("Ejecuciones", runBox))
      .child(div().flex_1())
      .when(task.status !== "archived", (e) => e.child(this.archiving
        ? h_flex().gap(6)
          .child(button("archive-cancel", "Cancelar", t, (_e, cx) => { this.archiving = false; cx.notify(); }))
          .child(button("archive", "Confirmar archivo", t, (_e, cx) => this.archive(cx), { tone: c.red, enabled: !busy }).flex_1())
        : button("archive", "Archivar", t, (_e, cx) => this.archive(cx), { outline: c.red, enabled: !busy, tooltip: "Archiva la tarea: sale del board (no se borra)" }).w_full()));
  }

  render(_cx) {
    const t = theme(), c = tones(t), task = this.task;
    const frame = v_flex().id("viewer").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13).child(this.top(task, t, c));
    if (!task) return frame;
    return frame
      .child(h_flex().flex_1().min_h(0).items_start()
        .child(v_flex().id(`left-${this.id}`).flex_1().min_w(0).h_full().overflow_y_scrollbar().px(20).py(16).gap(12)
          .when(task.status === "blocked", (e) => e.child(this.blockedBox(task, t, c)))
          .when(task.status === "review", (e) => e.child(this.reviewBox(task, t, c)))
          .child(this.description(task, t))
          .child(div().pt(4).text_size(12).text_color(t.muted).child("Actividad"))
          .child(this.activity(t, c))
          .child(this.composer(task, t, c))
          .child(div().flex_none().h(12)))
        .child(this.aside(task, t, c).h_full()))
      .when(Boolean(this.note), (e) => e.child(h_flex().id("note").min_h(38).flex_none().px(20).py(8).gap(8).items_center()
        .border_t(1).border_color(t.border).bg(t.raised).text_size(12)
        .child(div().size(7).flex_none().rounded(4).bg(this.note.tone === "red" ? c.red : c.green))
        .child(div().flex_1().min_w(0).text_color(this.note.tone === "red" ? c.red : t.foreground).child(this.note.text))));
  }
}
