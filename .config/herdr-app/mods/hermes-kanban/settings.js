// The Settings dialog (an overlay of this mod, props { settings: true, machine }), laid out like ghchecker's: Updates
// on top (a gold box when a new release is out, the installed version and Check now), then Agents, Comment author,
// Display, Notifications and Connection, then the links, and Cancel / Save at the bottom. Save writes the changed keys to
// hermes-kanban.json; the panel and the watcher read it again (shared "hermes-kanban.config").
// The dialog edits the instance the panel showed when it opened (props.machine), also when the focus moves on:
// single agent mode for it, its default agent (read only, from /orchestration) and "Remove access" in its
// fixed order (lib/setup.js nextRemovalStep): the drop-in first, then a restart only on a click, the key last.
// Layout and controls adapted from ghchecker by Michael Mayer (MIT), mods/ghchecker/settings.js, itself from
// filer-pro (MIT), mods/filer-pro/ui/settings.js.
import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, InputState, Input } from "gpui-base";
import { theme, closeOverlay, appHome, readTextFile, writeTextFile, shared, setShared, notify, checking } from "herdr";
import { glyph, glyphOf, openUrl, alpha, tones, goldOf, activeBg } from "./ui.js";
import { SETTINGS, CONFIG_FILE, parseSettings, saveSettings, changedSettings } from "./lib/settings.js";
import { fetchRelease, localVersion, updateStatus, checkedAt, GITHUB_URL, COFFEE_URL, UPDATE_PROMPT } from "./lib/update.js";
import { ACCESS_TEXT, ENV_HIDDEN_TEXT, REMOVE_SCRIPT, DELETE_TOKEN_SCRIPT, nextRemovalStep, pickUnit, restartSpec } from "./lib/setup.js";
import { TOKEN_FILES, redactSecrets } from "./lib/request.js";
import { probeMachine, runScript, restartGateway } from "./access.js";
import { authorOf, cleanAuthor } from "./lib/author.js";

const CLEAR = "#00000000";
const message = (e) => String(e?.message ?? e);
const help = (t, text, color = null) => div().text_size(12.5).line_height("19px").text_color(color ?? t.muted).child(text);
const heading = (t, text, first = false) => div().pt(first ? 12 : 26).pb(6).text_size(12.5).text_color(t.muted).child(text.toUpperCase());

// One setting: the label, its help line below it, the control on the right.
function row(t, id, title, about, controls, last = false) {
  return h_flex().id(id).w_full().gap(18).py(13).items_center()
    .when(!last, (el) => el.border_b(1).border_color(t.border))
    .child(v_flex().flex_1().min_w(0).gap(3).child(div().text_size(14.5).text_color(t.foreground).child(title)).child(about))
    .child(h_flex().flex_none().gap(8).items_center().children(controls));
}

// Herdr's switch, as in the design: 42x24, knob 18, accent when on.
const toggle = (t, id, on, onClick) => div().id(id).w(42).h(24).flex_none().rounded(12).p(3).flex().bg(on ? t.accent : t.hover)
  .when(on, (el) => el.justify_end()).cursor_pointer().on_click(onClick)
  .child(div().w(18).h(18).rounded(9).bg(on ? t.accent_foreground : t.muted));

// A button without its handler (face), and with it. Save is the solid one.
const face = (t, id, text, { primary = false, color = null } = {}) => h_flex().id(id).h(34).px(16).gap(6).items_center().rounded(8).cursor_pointer().text_size(13.5)
  .border_1().border_color(primary ? t.solid ?? t.foreground : color ? alpha(color, "88") : t.border)
  .bg(primary ? t.solid ?? t.foreground : CLEAR).text_color(primary ? t.solid_foreground ?? t.background : color ?? t.foreground)
  .when(primary, (el) => el.font_medium())
  .hover((s) => s.opacity(0.88)).child(text);
const button = (t, id, text, onClick, opts = {}) => face(t, id, text, opts).on_click((_e, cx) => onClick(cx));

const link = (t, id, text, icon, url) => h_flex().id(id).gap(6).items_center().cursor_pointer().text_size(12.5).text_color(t.muted)
  .hover((s) => s.text_color(t.foreground)).on_click(() => openUrl(url)).child(icon).child(text);

const value = (t, text) => div().max_w(220).truncate().text_size(13).text_color(t.foreground).child(text);
// Dux: the settings edited in a text field, and how a value shows there.
const TEXT_KEYS = ["machine.target", "board.default", "refs.local_aliases"];
const shownText = (key, v) => (Array.isArray(v) ? v.join(", ") : v ?? "");

const working = (t, text) => h_flex().h(34).gap(6).items_center().text_size(13.5).text_color(t.muted).child(glyphOf("running", 13, t.muted)).child(text);

export class SettingsDialog {
  // props.machine: the instance the panel showed, or null.
  constructor({ machine = null } = {}, overlay, cx) {
    this.machine = machine;
    this.overlay = overlay; this.saved = null; this.draft = null; this.error = null; this.broken = false; this.busy = false;
    this.check = { phase: "idle" }; this.version = null;
    // "Remove access": phase idle | probing | confirm | working; step from nextRemovalStep on the last probe.
    this.removal = { phase: "idle", probe: null, unit: null, step: null, error: null, note: null };
    this.mode = shared("hermes-kanban.boards")?.[machine]?.mode ?? null;
    this.handle = cx.focus_handle();
    // The comment author's field: only a name that is not empty goes to the draft; leaving the field empty (or too
    // long) shows the last valid name again.
    this.authorInput = InputState.new({ placeholder: "Tu nombre" });
    this.authorInput.on("change", () => { const name = cleanAuthor(this.authorInput.value()); if (name && this.draft) this.draft["author.name"] = name; });
    this.authorInput.on("blur", () => { if (this.draft && this.authorInput.value() !== this.draft["author.name"]) this.authorInput.set_value(this.draft["author.name"] ?? this.osName()); });
    // Dux: the text settings of the connection, each a field: a valid value goes to the draft, an invalid one shows the
    // last valid value again on blur. The aliases are a comma-separated list.
    this.fields = {};
    for (const key of TEXT_KEYS) {
      const input = InputState.new({ placeholder: key === "refs.local_aliases" ? "oficina, cachyos-ofi" : key === "board.default" ? "forja" : "sinope-hermes" });
      const read = () => (key === "refs.local_aliases" ? input.value().split(",").map((x) => x.trim()).filter(Boolean) : input.value().trim());
      input.on("change", () => { const v = read(); if (this.draft && (Array.isArray(v) || (v.length >= 1 && v.length <= 64))) this.draft[key] = v; });
      input.on("blur", () => { if (this.draft) input.set_value(shownText(key, this.draft[key])); });
      this.fields[key] = input;
    }
    if (checking()) return;
    cx.spawn(async (cx) => {
      const [text, mod] = await Promise.all([readTextFile(`${appHome()}/${CONFIG_FILE}`).catch(() => null), readTextFile(`${appHome()}/mods/hermes-kanban/mod.json`).catch(() => null)]);
      const { values, problems } = parseSettings(text);
      this.saved = values; this.draft = { ...values, single_agent: [...values.single_agent], "refs.local_aliases": [...values["refs.local_aliases"]] }; this.version = localVersion(mod);
      for (const key of TEXT_KEYS) this.fields[key].set_value(shownText(key, values[key]));
      // A switched-on name without a stored one (a hand-edited file) starts from the OS name.
      if (values["author.custom"]) { this.draft["author.name"] = authorOf(values, this.osName()); this.authorInput.set_value(this.draft["author.name"]); }
      if (problems.includes(CONFIG_FILE)) { this.broken = true; this.error = `${CONFIG_FILE} tiene un error: corrígelo o bórralo y vuelve a abrir los ajustes.`; }
      cx.notify();
    });
    // The settings probe for "Remove access" themselves: the poller probes only on trouble, so
    // its access state cannot tell whether a drop-in or a key is still there.
    if (machine && this.mode === "gated") this.probe(cx);
    this.handle.focus();
  }

  close() { closeOverlay(this.overlay); }
  // The Mac user's full name, as the watcher read it (lib/author.js), or herdr before its first pass.
  osName() { return authorOf(null, shared("hermes-kanban.osName")); }
  set(key, v, cx) { this.draft[key] = v; cx.notify(); }
  snap() { return shared("hermes-kanban.boards")?.[this.machine] ?? null; }

  // Save: the changed keys only, then the panel and the watcher read the file again.
  save(cx) {
    if (this.busy || this.broken || !this.draft) return;
    const edits = changedSettings(this.saved, this.draft);
    if (!Object.keys(edits).length) { this.close(); return; }
    this.busy = true; this.error = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        await saveSettings(edits, { readTextFile, writeTextFile, appHome });
        setShared("hermes-kanban.config", { at: Date.now() });
        this.close();
      } catch (e) { this.error = `No se guardó: ${message(e)}`; this.busy = false; cx.notify(); }
    });
  }

  // Check now: one request from this dialog, also with the daily check off. From ghchecker's checkNow.
  checkNow(cx) {
    if (this.check.phase === "checking") return;
    this.check = { phase: "checking" }; cx.notify();
    cx.spawn(async (cx) => {
      const r = await fetchRelease(globalThis.fetch, (ms) => cx.sleep(ms));
      if (r.error) this.check = { phase: "failed" };
      else {
        const state = { at: Date.now(), local: this.version, latest: r.tag };
        if (this.version && this.saved?.update_check !== false) setShared("hermes-kanban.update", state);
        this.check = { phase: "done", state };
      }
      cx.notify();
    });
  }

  // ---- Remove access, always on this.machine ----
  probe(cx, note = null) {
    const r = this.removal;
    r.phase = "probing"; r.note = note; cx.notify();
    cx.spawn(async (cx) => {
      try {
        r.probe = await probeMachine(this.machine);
        r.unit = pickUnit(r.probe.units).unit ?? null;
        r.step = r.unit ? nextRemovalStep({ probe: r.probe, unit: r.unit }) : null;
        if (!r.unit) r.error = ACCESS_TEXT.wrong_user.body;
      } catch (e) {
        r.probe = null; r.step = null; r.error = redactSecrets(`No se pudo leer ${this.machine}: ${message(e)}`);
      }
      r.phase = "idle";
      cx.notify();
    });
  }

  // One step that writes on the machine, then a new probe decides the next one.
  removeStep(cx, name, script, done) {
    const r = this.removal;
    if (r.phase === "working" || !r.unit) return;
    r.phase = "working"; r.error = null; cx.notify();
    cx.spawn(async (cx) => {
      let note = null;
      try {
        const why = await runScript(this.machine, name, script, r.unit);
        if (why) r.error = why; else note = done;
      } catch (e) { r.error = redactSecrets(message(e)); }
      setShared("hermes-kanban.refresh", { machine: this.machine, at: Date.now() });
      this.probe(cx, note);
    });
  }

  // `restart` comes from the click (restartSpec of this.machine); nothing else starts one.
  restart(restart, cx) {
    const r = this.removal;
    if (r.phase === "working") return;
    r.phase = "working"; r.error = null; r.restarting = true; cx.notify();
    cx.spawn(async (cx) => {
      let note = null;
      try {
        const out = await restartGateway(restart, (ms) => cx.sleep(ms));
        if (out.error) r.error = out.error; else note = "El gateway vuelve a correr.";
      } catch (e) {
        r.error = redactSecrets(message(e));
      } finally {
        r.restarting = false; r.phase = "idle";
        setShared("hermes-kanban.refresh", { machine: this.machine, at: Date.now() });
        this.probe(cx, note);
      }
    });
  }

  // The access row of the shown instance: what is set up and the one next step.
  accessRow(t, c) {
    const m = this.machine, r = this.removal, title = "Quitar acceso";
    const about = (text, color = null) => v_flex().gap(3).child(help(t, text, color))
      .when(Boolean(r.note), (e) => e.child(help(t, r.note, c.green)))
      .when(Boolean(r.error), (e) => e.child(help(t, r.error, c.red)));
    if (!m) return row(t, "settings-access", title, help(t, "Abre los ajustes con una máquina de Hermes en el panel para gestionar su acceso."), [], true);
    if (this.mode === "open") return row(t, "settings-access", title, help(t, `Hermes en ${m} corre sin inicio de sesión. Hermes Kanban usa ahí el token de la web app y no instaló nada.`), [], true);
    // Dux: the bridge needs nothing on the machine: there is nothing to remove.
    if (this.mode === "bridge") return row(t, "settings-access", "Acceso por puente", help(t, `Hermes en ${m} pide sesión y Hermes Kanban lo lee por el puente local: el router Kanban de Hermes corre en ${m} con el Python de Hermes. Sin llave, sin drop-in y sin reiniciar el gateway; no hay nada que quitar.`), [], true);
    if (this.mode !== "gated") return row(t, "settings-access", title, help(t, `El gateway de ${m} aún no responde.`), [], true);
    if (r.phase === "probing") return row(t, "settings-access", title, about(`Leyendo ${m}…`), [working(t, "Leyendo…")], true);
    if (r.phase === "working") return row(t, "settings-access", title, about(r.restarting ? `Reiniciando el gateway de ${m}. Los turnos en curso terminan antes.` : `Trabajando en ${m}…`), [working(t, "Trabajando…")], true);
    if (!r.step) return row(t, "settings-access", title, about(`No se pudo leer el acceso de ${m}.`), [button(t, "settings-access-retry", "Reintentar", (cx) => { r.error = null; this.probe(cx); })], true);
    if (r.step === "remove_dropin") {
      if (r.phase === "confirm") {
        return row(t, "settings-access", title, about(`Borra el drop-in de ${r.unit} en ${m} y corre systemctl --user daemon-reload. El gateway conserva la llave hasta que lo reinicies; la llave se borra al final.`), [
          button(t, "settings-access-cancel", "Cancelar", (cx) => { r.phase = "idle"; cx.notify(); }),
          button(t, "settings-access-confirm", "Confirmar", (cx) => this.removeStep(cx, "remove", REMOVE_SCRIPT, "El drop-in se borró."), { color: c.red })], true);
      }
      return row(t, "settings-access", title, about(`Hermes Kanban tiene acceso a ${m}: una llave y un drop-in para ${r.unit}. Quitarlo pide confirmación.`),
        [button(t, "settings-access-remove", "Quitar acceso", (cx) => { r.phase = "confirm"; r.note = null; cx.notify(); }, { color: c.red })], true);
    }
    if (r.step === "offer_restart") {
      // The probe cannot read the gateway's environment: a restart will not move this on, and the row says why.
      const hidden = r.probe?.envHidden?.includes(r.unit);
      return row(t, "settings-access", title, about(hidden ? ENV_HIDDEN_TEXT : `${ACCESS_TEXT.waiting_restart.body} After it, the key on ${m} can go.`), [
        face(t, "settings-access-restart", "Reiniciar gateway").on_click((_e, cx) => this.restart(restartSpec(this.machine), cx))], true);
    }
    if (r.step === "delete_token") {
      return row(t, "settings-access", title, about(`El gateway de ${m} corre sin la llave. Borra ~/${TOKEN_FILES.gated} para terminar.`),
        [button(t, "settings-access-delete", "Borrar llave", (cx) => this.removeStep(cx, "delete_token", DELETE_TOKEN_SCRIPT, "La llave se borró."), { color: c.red })], true);
    }
    return row(t, "settings-access", title, about(`Hermes Kanban no tiene acceso instalado en ${m}.`), [], true);
  }

  // The gold box of a new release: what is out, the release notes, and what to ask the agent.
  available(t, status) {
    const GOLD = goldOf(t);
    return v_flex().id("settings-update").gap(10).mt(4).mb(6).px(18).py(16).rounded(10).border_1().border_color(alpha(GOLD, "66")).bg(alpha(GOLD, "14"))
      .child(h_flex().gap(10).items_center()
        .child(glyph("settings", 18, GOLD))
        .child(div().flex_1().min_w(0).text_size(15).font_medium().text_color(GOLD).child(`Hermes Kanban ${status.version} disponible (original)`))
        .child(div().id("settings-notes").text_size(12.5).text_color(GOLD).cursor_pointer().hover((s) => s.underline()).on_click(() => openUrl(status.url)).child("Notas")))
      .child(help(t, `Tienes ${this.version} con parches Dux. Actualizar desde el original borra los parches: pórtalos antes.`, t.foreground))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().px(10).py(8).rounded(7).bg(t.background).border_1().border_color(alpha(GOLD, "44"))
          .font_family("JetBrains Mono").text_size(12).text_color(t.foreground).child(UPDATE_PROMPT))
        .child(button(t, "settings-copy-prompt", "Copiar", (cx) => { cx.write_to_clipboard(UPDATE_PROMPT); notify({ title: "Copiado", body: "Pégalo a tu agente en Herdr.", level: "success", timeout: 2500 }); }, { color: GOLD })));
  }

  updates(t, c) {
    const stored = shared("hermes-kanban.update"), status = updateStatus(this.check, stored, this.version);
    const title = this.version ? `Hermes Kanban ${this.version}` : "Hermes Kanban";
    const last = (at) => `Última revisión: ${checkedAt(at, Date.now())}.`;
    const shownAt = this.check.phase === "done" ? this.check.state.at : stored?.at;
    const line = {
      checking: () => help(t, "Preguntando a GitHub por la última versión…"),
      failed: () => help(t, "No se pudo llegar a GitHub. Revisa la conexión y reintenta.", c.red),
      available: () => help(t, typeof shownAt === "number" ? last(shownAt) : "Sin revisar todavía."),
      uptodate: () => h_flex().gap(6).items_center().child(glyph("check", 13, c.green)).child(help(t, `Al día con el original. ${last(status.at)}`)),
      unchecked: () => help(t, "Sin revisar todavía."),
    }[status.kind]();
    const control = status.kind === "checking" ? working(t, "Revisando…")
      : button(t, "settings-check", status.kind === "failed" ? "Reintentar" : "Revisar ahora", (cx) => this.checkNow(cx));
    return [...(status.kind === "available" ? [this.available(t, status)] : []), row(t, "settings-version", title, line, [control])];
  }

  // A text setting: label and help on the left, its field on the right.
  textRow(t, key, last = false) {
    const s = SETTINGS.find((x) => x.key === key);
    const field = div().id(`settings-${key}-field`).w(200).px(10).py(6).rounded(7).border_1().border_color(t.border).bg(t.background).cursor_text()
      .child(Input.new(this.fields[key]).w_full().text_size(13).text_color(t.foreground));
    return row(t, `settings-${key}`, s.label, help(t, s.about), [field], last);
  }

  switchRow(t, key, last = false) {
    const s = SETTINGS.find((x) => x.key === key), on = this.draft[key] === true;
    return row(t, `settings-${key}`, s.label, help(t, s.about), [toggle(t, `settings-${key}-switch`, on, (_e, cx) => this.set(key, !on, cx))], last);
  }

  // A choice as Herdr's segmented picker.
  choiceRow(t, key, label, last = false) {
    const s = SETTINGS.find((x) => x.key === key), v = this.draft[key];
    const picker = h_flex().id(`settings-${key}-picker`).gap(2).p(2).rounded(8).border_1().border_color(t.border)
      .children(s.choices.map((choice) => div().id(`settings-${key}-${choice}`).px(12).py(5).rounded(6).text_size(13).cursor_pointer()
        .bg(choice === v ? activeBg(t) : CLEAR).border_1().border_color(choice === v ? t.accent : CLEAR).text_color(choice === v ? t.foreground : t.muted)
        .hover((x) => x.text_color(t.foreground))
        .on_click((_e, cx) => this.set(key, choice, cx))
        .child(label(choice))));
    return row(t, `settings-${key}`, s.label, help(t, s.about), [picker], last);
  }

  // Single agent mode holds per instance: this switch adds or removes the shown machine.
  agents(t, c) {
    const m = this.machine, list = this.draft.single_agent, on = Boolean(m) && list.includes(m);
    const single = m
      ? row(t, "settings-single_agent", "Modo de un solo agente", help(t, `Oculta nombres, filtro y selector de agente en ${m}. Las tareas nuevas de este panel van a su agente por defecto.`),
        [toggle(t, "settings-single_agent-switch", on, (_e, cx) => this.set("single_agent", on ? list.filter((x) => x !== m) : [...list, m], cx))])
      : row(t, "settings-single_agent", "Modo de un solo agente", help(t, "Por instancia. Abre los ajustes con una máquina de Hermes en el panel para fijarlo en ella."), []);
    // Hermes' resolved default: kanban.default_assignee, else its active profile (lib/poller.js).
    const snap = this.snap(), configured = snap?.defaultAssignee ?? "", assignee = snap?.resolvedAssignee || configured;
    const source = configured ? "Fijado en Hermes (kanban.default_assignee)" : "Perfil activo de Hermes (kanban.default_assignee sin fijar)";
    const about = v_flex().gap(3).child(help(t, assignee ? source : "Fijado en Hermes (kanban.default_assignee)"))
      // Only while kanban.default_assignee is not configured: Hermes' dispatcher then leaves unassigned tasks (from
      // chat or the CLI) waiting; this panel still gives new tasks to the resolved default.
      .when(Boolean(m) && !configured, (e) => e.child(help(t, assignee
        ? `kanban.default_assignee sin fijar: las tareas sin agente del chat o la CLI no arrancan. Las de este panel van a ${assignee}.`
        : "kanban.default_assignee sin fijar: las tareas sin agente del chat o la CLI no arrancan.", c.yellow)));
    const assigned = row(t, "settings-default-agent", "Agente por defecto", about, [value(t, m ? assignee || "ninguno" : "—")], true)
      .when(!on, (el) => el.opacity(0.45));
    return [single, assigned];
  }

  // "Change name": off, comments carry the OS name, shown read only; on, a field prefilled with it. Off again clears the
  // stored name.
  author(t) {
    const os = this.osName(), on = this.draft["author.custom"] === true, s = SETTINGS.find((x) => x.key === "author.custom");
    const flip = (_e, cx) => {
      if (on) { this.draft["author.custom"] = false; this.draft["author.name"] = null; }
      else { this.draft["author.custom"] = true; this.draft["author.name"] = os; this.authorInput.set_value(os); this.authorInput.focus(); }
      cx.notify();
    };
    const field = div().id("settings-author.name-field").w(220).px(10).py(6).rounded(7).border_1().border_color(t.border).cursor_text()
      .child(Input.new(this.authorInput).w_full().text_size(13).text_color(t.foreground));
    return [
      row(t, "settings-author.custom", s.label, help(t, s.about), [toggle(t, "settings-author.custom-switch", on, flip)]),
      row(t, "settings-author.name", "Autor actual", help(t, on ? "Hermes muestra este nombre en cada comentario de este panel. De 1 a 64 caracteres." : "Hermes muestra este nombre en cada comentario de este panel."),
        [on ? field : value(t, os)], true),
    ];
  }

  render() {
    const t = theme(), c = tones(t), ready = Boolean(this.draft);
    const instances = Object.values(shared("hermes-kanban.boards") ?? {}).filter((s) => s?.hermes).map((s) => s.machine);
    const body = !ready ? [help(t, "Leyendo los ajustes…")] : [
      // Dux: what this copy needs first (where Hermes is and how it is read), the original's updates last: this fork
      // carries Dux patches and checks nothing by default.
      heading(t, "Máquina y boards", true),
      this.textRow(t, "machine.target"),
      this.switchRow(t, "machine.follow_focus"),
      this.textRow(t, "board.default"),
      this.textRow(t, "refs.local_aliases", true),
      heading(t, "Conexión"),
      this.choiceRow(t, "access.transport", (x) => ({ auto: "Auto", http: "HTTP", bridge: "Puente" })[x] ?? x),
      row(t, "settings-instances", "Instancias de Hermes", help(t, "Las máquinas vigiladas con un board de Hermes: las que tienen un espacio abierto y la máquina de Hermes."),
        [value(t, instances.length ? instances.join(" · ") : "ninguna")]),
      this.choiceRow(t, "poll_seconds", (x) => `${x} s`),
      this.accessRow(t, c),
      heading(t, "Vista"),
      this.choiceRow(t, "status.color", (x) => ({ color: "Color", mono: "Mono" })[x] ?? x, true),
      heading(t, "Agentes"),
      ...this.agents(t, c),
      heading(t, "Autor de comentarios"),
      ...this.author(t),
      heading(t, "Avisos"),
      this.switchRow(t, "toast.needs_you"),
      this.switchRow(t, "toast.done"),
      this.switchRow(t, "sound.needs_you"),
      this.switchRow(t, "sound.done"),
      this.switchRow(t, "badge", true),
      heading(t, "Actualizaciones del original"),
      ...this.updates(t, c),
      this.switchRow(t, "update_check", true),
      h_flex().id("settings-footer").gap(18).pt(26).pb(6).items_center().flex_wrap()
        .child(div().flex_1().text_size(12.5).text_color(t.muted).child("Hermes Kanban (MIT, Srv-02) con parches Dux."))
        .child(link(t, "settings-github", "GitHub", glyph("github", 14, t.muted), GITHUB_URL))
        .child(link(t, "settings-coffee", "Invitar un café al autor", glyph("coffee", 14, t.muted), COFFEE_URL)),
    ];
    // The overlay has no frame and is only the room for the dialog: the card below is as tall as its content, centered,
    // and never taller than the room; then the body shrinks and scrolls, header and footer stay.
    const card = v_flex().id("settings").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .w_full().max_h_full().overflow_hidden().rounded(10).border_1().border_color(t.border).shadow_xl().bg(t.popover).text_color(t.foreground)
      .child(h_flex().flex_none().items_center().px(30).pt(22).pb(8)
        .child(div().flex_1().text_size(17).font_medium().child("Ajustes de Hermes Kanban"))
        // Dux: the close icon of the task and new task overlays, one look for the three.
        .child(div().id("settings-esc").size(30).flex().items_center().justify_center().rounded(7).border_1().border_color(t.border)
          .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Cerrar (Esc)").on_click(() => this.close()).child(glyph("close", 14, t.foreground))))
      .child(v_flex().relative().flex_shrink(1).min_h(0)
        .child(div().id("settings-body").flex_shrink(1).min_h(0).overflow_y_scroll().child(v_flex().px(30).pb(10).children(body)))
        .child(Scrollbar.vertical("settings-body").absolute().inset_0()))
      .child(h_flex().flex_none().gap(10).px(30).py(16).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(c.red).child(this.error ?? ""))
        .child(button(t, "settings-cancel", "Cancelar", () => this.close()))
        .child(button(t, "settings-save", this.busy ? "Guardando…" : "Guardar", (cx) => this.save(cx), { primary: true })));
    return v_flex().size_full().justify_center().child(card);
  }
}
