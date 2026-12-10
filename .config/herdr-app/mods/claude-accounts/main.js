// Claude accounts for Herdr (adapted for Linux + claude-cuenta + matugen theme).
// props().role: "chip" draws the 34 px accounts bar, "rail" draws ringed avatars for a side rail,
// "menu" (or none, via ctrl-shift-a) draws the accounts popup, and mode "add" draws the add form.

import { View, div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  agents,
  terminals,
  focused,
  spaces,
  run,
  exec,
  props,
  appHome,
  openOverlay,
  closeOverlay,
  checking,
  theme,
} from "herdr";

const ACCOUNT_NAME = /^[A-Za-z0-9_-]+$/;
const RESERVED = new Set(["ls", "add", "share", "use", "current", "shell-init", "refresh", "help"]);
const REMOTE = "Las cuentas viven en este equipo: enfoca un panel local primero.";
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WEEKDAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

const cca = () => `${appHome()}/mods/claude-accounts/cca`;
const display = (a) => a?.label || a?.name || "";

const liveWindow = (w) => (w?.reset && w.reset * 1000 <= Date.now() ? { used: 0, reset: null } : w);

const resetLabel = (at) => {
  const d = new Date(at * 1000);
  return d - Date.now() < 86400000
    ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
    : WEEKDAYS[d.getDay()];
};

function palette() {
  const t = theme() ?? {};
  return {
    barBg: t.chrome ?? "#11141c",
    card: t.popover ?? t.surface ?? "#11141c",
    raised: t.raised ?? "#1a1e28",
    hover: t.hover ?? "#161a24",
    line: t.border ?? "#1d212b",
    tick: t.chrome ?? t.background ?? "#07080d",
    t1: t.foreground ?? "#eef0f5",
    t2: t.muted ?? "#a3a9b8",
    t3: t.dim ?? "#7a8296",
    accent: t.accent ?? "#f2a93b",
    accentFg: t.accent_foreground ?? "#0b0d14",
    red: t.blocked ?? "#e5484d",
    used: t.working ?? t.accent ?? "#5b9cf5",
    track: t.raised ?? "#262a36",
  };
}

function arcPath(r, frac, width) {
  let p = PathBuilder.stroke(width).move_to(20, 20 - r);
  const turn = Math.min(1, frac);
  const pieces = Math.max(1, Math.ceil(turn * 4));
  for (let i = 1; i <= pieces; i++) {
    const a = (turn * i / pieces) * 2 * Math.PI;
    p = p.arc_to(r, r, 0, false, true, 20 + r * Math.sin(a), 20 - r * Math.cos(a));
  }
  return p.build();
}

export default class ClaudeAccounts extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.role = p.role ?? "menu";
    this.accounts = p.accounts?.length ? p.accounts : [{ name: "default", email: "", usage: null }];
    this.current = p.current ?? this.accounts[0]?.name ?? "default";
    this.globalDefault = p.globalDefault ?? this.accounts[0]?.name ?? "default";
    this.hasFocusedPane = Boolean(p.hasFocusedPane);
    this.session = p.session ?? null;
    this.readError = p.error ?? null;
    this.hover = null;
    this.rename = null;
    this.renameError = null;
    this.actionError = null;
    this.scheduledWarmup = false;
    if (this.role === "menu" && p.mode === "add") {
      this.cx = cx;
      this.input = InputState.new({ value: "" });
      this.input.on("change", (_e, cx) => { this.error = null; cx.notify(); });
      this.input.on("submit", () => this.addAccount());
      this.input.focus();
      cx.timer.after(600, () => this.input.focus());
      return;
    }
    if (this.role === "menu") this.handle = cx.focus_handle();
    if (checking()) return;
    cx.timer.every(30000, (cx) => this.readAccounts(cx));
    this.readAccounts(cx);
  }

  focusedPid() {
    const f = focused();
    const a = agents().find((x) => x.focused || (f && (f.terminal === x.address || f.agent === x.address)));
    if (!a || a.address.includes("/")) return null;
    const t = terminals().find((x) => x.address === a.address);
    const claude = [t?.program?.key, t?.foreground?.name].some((n) => String(n ?? "").toLowerCase().includes("claude"));
    return claude ? t?.foreground?.pid ?? null : null;
  }

  remoteFocus() {
    const f = focused();
    if (!f) return false;
    const space = spaces().find((s) => s.id === f.space);
    return Boolean(space?.machine) || String(f.pane ?? "").includes("/");
  }

  readAccounts(cx, pid = this.focusedPid()) {
    if (checking()) return;
    if (this.readingAccounts) { this.rereadAccounts = true; return; }
    this.focusKey = pid == null ? "" : String(pid);
    const key = this.focusKey;
    this.readingAccounts = true;
    cx.spawn(async (cx) => {
      const accounts = [];
      const labels = {};
      let current = null;
      let globalDefault = null;
      let session = null;
      let r = null;
      try {
        r = await exec("sh", this.focusKey ? [cca(), "--porcelain", this.focusKey] : [cca(), "--porcelain"]);
        const byName = {};
        for (const line of (r.stdout ?? "").split("\n")) {
          const [kind, name, value] = line.split("\t");
          if (kind === "C" && name) current = name;
          if (kind === "D" && ACCOUNT_NAME.test(name ?? "")) globalDefault = name;
          if (kind === "A" && ACCOUNT_NAME.test(name ?? "")) {
            const a = { name, email: (value ?? "").trim(), usage: null, label: null };
            byName[name] = a;
            accounts.push(a);
          }
          if (kind === "L" && name && (value ?? "").trim()) labels[name] = value.trim();
          if (kind === "U" && byName[name]) {
            const f = line.split("\t");
            const win = (u, at) => /^\d+(\.\d+)?$/.test(u ?? "")
              ? { used: Number(u), reset: /^\d+$/.test(at ?? "") ? Number(at) : null } : null;
            byName[name].usage = { five: win(f[2], f[3]), seven: win(f[4], f[5]) };
          }
          if (kind === "S" && SESSION_ID.test(name ?? "")) session = { id: name, cwd: (value ?? "").trim() };
        }
        for (const a of accounts) a.label = labels[a.name] ?? null;
      } catch {}
      this.readingAccounts = false;
      if (accounts.length) {
        const fallback = accounts[0].name;
        this.readError = null;
        this.accounts = accounts;
        this.globalDefault = globalDefault ?? fallback;
        this.current = current ?? this.globalDefault;
        this.currentKey = key;
        this.hasFocusedPane = Boolean(key);
        this.session = session?.cwd ? session : null;
        // If an account still lacks usage right after startup, re-read once after the background API fetch lands.
        if (!this.scheduledWarmup && accounts.some((a) => a.email && a.email !== "not signed in" && !a.usage)) {
          this.scheduledWarmup = true;
          cx.timer.after(3500, (cx) => this.readAccounts(cx));
        }
      } else if (!r || r.code === 127) {
        this.readError = `cca no encontrado: ${cca()}`;
      }
      cx.notify();
      const again = this.rereadAccounts;
      this.rereadAccounts = false;
      const now = this.focusedPid();
      if (again || (now == null ? "" : String(now)) !== this.focusKey) this.readAccounts(cx, now);
    });
  }

  openAgent(name) {
    if (!ACCOUNT_NAME.test(name)) return;
    const script = `'${cca().replace(/'/g, "'\\''")}'`;
    run("pane.split", { direction: "right", argv: ["sh", "-lc", `exec sh ${script} ${name}`] });
  }

  continueAs(name, session) {
    if (!ACCOUNT_NAME.test(name) || !SESSION_ID.test(session?.id ?? "") || !session?.cwd) return;
    const cwd = `'${session.cwd.replace(/'/g, "'\\''")}'`;
    const script = `'${cca().replace(/'/g, "'\\''")}'`;
    run("pane.split", {
      direction: "right",
      argv: ["sh", "-lc", `cd ${cwd} || exit 1; exec sh ${script} ${name} --resume ${session.id}`],
    });
  }

  addAccount() {
    if (this.busy) return;
    const name = (this.input?.value() ?? "").trim();
    if (!ACCOUNT_NAME.test(name)) { this.error = "Usa letras, dígitos, - o _."; this.cx.notify(); return; }
    if (name === "default") { this.error = "default está reservado."; this.cx.notify(); return; }
    if (RESERVED.has(name) || name.startsWith("-")) { this.error = `${name} es un comando de cca.`; this.cx.notify(); return; }
    if (this.remoteFocus()) { this.error = REMOTE; this.cx.notify(); return; }
    this.busy = true;
    this.error = null;
    this.cx.notify();
    this.cx.spawn(async (cx) => {
      let r = null;
      try { r = await exec("sh", [cca(), "--porcelain-add", name]); } catch {}
      this.busy = false;
      if (!r || r.code !== 0) {
        this.error = ((r?.stderr || r?.stdout) ?? "").trim() || "No se pudo crear la cuenta.";
        cx.notify();
        return;
      }
      closeOverlay(props().overlay);
      this.openAgent(name);
    });
  }

  avatar(c, name, size, font, accent = false) {
    return div()
      .size(size)
      .flex_none()
      .rounded(size / 2)
      .bg(accent ? c.accent : c.raised)
      .flex()
      .items_center()
      .justify_center()
      .text_size(font)
      .font_bold()
      .text_color(accent ? c.accentFg : c.t1)
      .child([...(name || "?")][0]?.toUpperCase() ?? "?");
  }

  radio(c, on) {
    return h_flex()
      .size(12)
      .flex_none()
      .rounded(6)
      .border(1.5)
      .border_color(on ? c.accent : c.line)
      .items_center()
      .justify_center()
      .when(on, (el) => el.child(div().size(6).rounded(3).bg(c.accent)));
  }

  accountChip(c) {
    const name = this.hasFocusedPane ? (this.current ?? this.globalDefault) : (this.globalDefault ?? this.current);
    const acct = this.accounts.find((a) => a.name === name);
    const label = this.readError ? "?" : display(acct) || name || "claude";
    const tip = this.readError
      ?? (this.hasFocusedPane
        ? `Panel actual: ${label} · clic para cambiar cuentas`
        : `Cuenta activa (nuevas sesiones): ${label} · clic para cambiar`);
    return h_flex()
      .id("head-accounts")
      .h(24)
      .flex_none()
      .items_center()
      .gap(6)
      .pl(3)
      .pr(9)
      .rounded(12)
      .bg(c.raised)
      .border(1)
      .border_color(c.line)
      .hover((h) => h.bg(c.hover))
      .cursor_pointer()
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.openMenu())
      .child(this.avatar(c, label, 18, 10, this.hasFocusedPane))
      .child(div().text_size(12).font_semibold().text_color(c.t1).child(label))
      .child(div().text_size(10).text_color(c.t3).child("▾"));
  }

  openMenu() {
    const name = this.current ?? this.globalDefault ?? "default";
    const list = this.accounts?.length ? this.accounts : [{ name: "default", email: "", usage: null }];
    const resume = this.session ? list.filter((a) => a.name !== name) : [];
    openOverlay({
      mod: "claude-accounts",
      kind: "popup",
      width: 312,
      height: this.readError ? 80 : this.menuHeight(list.length, resume.length),
      props: {
        role: "menu",
        current: name,
        globalDefault: this.globalDefault ?? name,
        hasFocusedPane: this.hasFocusedPane,
        accounts: list,
        session: this.session,
        error: this.readError ?? null,
      },
    });
  }

  menuHeight(count, resumeCount) {
    return 12 + 24 + count * 44 + (resumeCount ? 13 + 24 + resumeCount * 32 : 0) + 13 + 32 + 18;
  }

  chip(cx) {
    const c = palette();
    const pid = this.focusedPid();
    if ((pid == null ? "" : String(pid)) !== this.focusKey) this.readAccounts(cx, pid);
    const list = this.accounts?.length ? this.accounts : [{ name: "default", email: "", usage: null }];
    const groups = [];
    for (const a of list) {
      if (groups.length) groups.push(div().w(1).h(14).flex_none().bg(c.line));
      groups.push(this.accountGauges(c, a));
    }
    return h_flex()
      .size_full()
      .min_w(0)
      .px(12)
      .gap(12)
      .items_center()
      .bg(c.barBg)
      .border_b(1)
      .border_color(c.line)
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .items_center()
          .gap(12)
          .overflow_hidden()
          .children(groups)
      )
      .child(this.accountChip(c));
  }

  accountGauges(c, a) {
    const active = a.name === (this.hasFocusedPane ? this.current : this.globalDefault);
    const isDefault = a.name === this.globalDefault;
    return h_flex()
      .id(`bar-acct-${a.name}`)
      .flex_none()
      .items_center()
      .gap(7)
      .px(5)
      .py(2)
      .rounded(6)
      .cursor_pointer()
      .hover((h) => h.bg(c.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.openMenu())
      .when(isDefault, (el) => el.child(div().size(5).rounded(3).bg(c.accent)))
      .child(
        div()
          .flex_none()
          .text_size(11.5)
          .font_bold()
          .text_color(active ? c.t1 : c.t2)
          .child(display(a))
      )
      .child(this.gauge(c, a, "5h", a.usage?.five, active))
      .child(this.gauge(c, a, "7d", a.usage?.seven, active));
  }

  gauge(c, a, label, raw, active) {
    const w = liveWindow(raw);
    const pct = w ? Math.min(100, Math.round(w.used)) : null;
    const hot = pct != null && pct >= 90;
    const when = w?.reset ? resetLabel(w.reset) : null;
    const barW = 40;
    const fillColor = hot ? c.red : active ? c.accent : c.t2;
    return h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .tooltip(
        `${display(a)} · ${label}: ${pct == null ? "sin datos aún" : `${pct}% usado`}${when ? ` (reinicia ${when})` : ""}`
      )
      .child(div().text_size(10.5).font_semibold().text_color(c.t3).child(label))
      .child(
        div()
          .relative()
          .w(barW)
          .h(4)
          .rounded(2)
          .bg(c.track)
          .overflow_hidden()
          .child(
            div()
              .absolute()
              .left(0)
              .top(0)
              .bottom(0)
              .w(Math.round(((pct ?? 0) / 100) * barW))
              .rounded(2)
              .bg(fillColor)
          )
          .children([10, 20, 30].map((x) => div().absolute().left(x).top(0).bottom(0).w(1).bg(c.tick)))
      )
      .child(
        div()
          .flex_none()
          .text_size(11.5)
          .text_color(hot ? c.red : active ? c.t1 : c.t2)
          .child(pct == null ? "–" : `${pct}%`)
      )
      .when(Boolean(hot && when), (el) =>
        el.child(div().flex_none().text_size(11).text_color(c.t3).child(`↻${when}`))
      );
  }

  usageLine(c, a) {
    const txt = (text, color = c.t3) => div().flex_none().text_size(10.5).text_color(color).child(text);
    const parts = [];
    for (const [label, w] of [["5h", liveWindow(a.usage?.five)], ["7d", liveWindow(a.usage?.seven)]]) {
      if (!w) continue;
      const pct = Math.round(w.used);
      if (parts.length) parts.push(txt(" · "));
      parts.push(txt(`${label} `), txt(`${pct}%`, pct >= 90 ? c.red : c.t2));
      if (w.used >= 90 && w.reset) {
        parts.push(txt(` ↻${resetLabel(w.reset)}`));
      }
    }
    return parts.length ? h_flex().items_center().children(parts) : txt("sin datos aún");
  }

  rail(cx) {
    const c = palette();
    const pid = this.focusedPid();
    if ((pid == null ? "" : String(pid)) !== this.focusKey) this.readAccounts(cx, pid);
    const list = this.accounts?.length ? this.accounts : [{ name: "default", email: "", usage: null }];
    const here = this.focusKey && this.currentKey === this.focusKey ? this.current : null;
    const ordered = [...list.filter((a) => a.name === here), ...list.filter((a) => a.name !== here)];
    return v_flex()
      .size_full()
      .items_center()
      .justify_end()
      .gap(8)
      .pb(8)
      .children(ordered.map((a) => this.ringAvatar(c, a, a.name === here)));
  }

  ringAvatar(c, a, here) {
    const windows = [["5h", a.usage?.five], ["7d", a.usage?.seven]].map(([label, raw]) => [label, liveWindow(raw)]);
    const width = 3;
    const step = 4.5;
    const outer = 20 - width / 2;
    const core = 7.5;
    const rings = [];
    windows.forEach(([, w], i) => {
      const r = outer - i * step;
      const pct = w ? Math.min(100, Math.max(0, w.used)) : 0;
      rings.push(window.paint_path(arcPath(r, 1, width), c.line).absolute().top(0).left(0).size(40));
      if (pct > 0) {
        rings.push(
          window.paint_path(arcPath(r, pct / 100, width), pct >= 90 ? c.red : c.used).absolute().top(0).left(0).size(40)
        );
      }
    });
    const tip = [
      display(a),
      ...windows.map(([label, w]) => {
        if (!w) return `${label} –`;
        const pct = Math.round(w.used);
        return pct >= 90 && w.reset ? `${label} ${pct}% ↻ ${resetLabel(w.reset)}` : `${label} ${pct}%`;
      }),
    ].join(" · ");
    const bright = a.name === (this.globalDefault ?? "default");
    return div()
      .id(`rail-acct-${a.name}`)
      .relative()
      .size(40)
      .flex_none()
      .rounded(20)
      .cursor_pointer()
      .tooltip(this.readError ?? `${tip}${here ? " · este panel" : ""}${bright ? " · predeterminada" : ""}`)
      .on_click(() => this.openMenu())
      .children(rings)
      .child(
        div()
          .absolute()
          .top(20 - core)
          .left(20 - core)
          .size(core * 2)
          .rounded(core)
          .bg(here ? c.accent : c.raised)
          .when(!here, (el) => el.hover((h) => h.bg(c.hover)))
          .flex()
          .items_center()
          .justify_center()
          .text_size(10)
          .font_semibold()
          .text_color(here ? c.accentFg : bright ? c.t1 : c.t3)
          .child([...(display(a) || "?")][0]?.toUpperCase() ?? "?")
      );
  }

  useAccount(name, cx) {
    if (!ACCOUNT_NAME.test(name) || this.usingAccount) return;
    this.usingAccount = true;
    this.actionError = null;
    cx.spawn(async (cx) => {
      let r = null;
      try { r = await exec("sh", [cca(), "use", name]); } catch {}
      this.usingAccount = false;
      if (!r || r.code !== 0) {
        this.actionError = ((r?.stderr || r?.stdout) ?? "").trim() || "No se pudo cambiar la cuenta.";
        cx.notify();
        return;
      }
      this.readAccounts(cx);
      cx.notify();
    });
  }

  startRename(a, cx) {
    this.actionError = null;
    this.renameError = null;
    this.hover = null;
    const input = InputState.new({ value: display(a) });
    input.on("submit", (_e, cx) => this.saveRename(cx));
    this.rename = { name: a.name, input };
    input.focus();
    cx.timer.after(300, () => { if (this.rename?.input === input) input.focus(); });
    cx.notify();
  }

  saveRename(cx) {
    const r = this.rename;
    if (!r || this.savingRename) return;
    const value = (r.input.value() ?? "").trim();
    this.savingRename = true;
    this.renameError = null;
    cx.spawn(async (cx) => {
      let res = null;
      try { res = await exec("sh", [cca(), "--porcelain-rename", r.name, value]); } catch {}
      this.savingRename = false;
      if (!res || res.code !== 0) {
        this.renameError = ((res?.stderr || res?.stdout) ?? "").trim() || "No se pudo renombrar la cuenta.";
        cx.notify();
        return;
      }
      this.rename = null;
      this.readAccounts(cx);
      cx.notify();
    });
  }

  accountsMenu() {
    const c = palette();
    if (this.readError) {
      return v_flex()
        .id("accounts-menu")
        .w_full()
        .h_full()
        .min_h(0)
        .p(6)
        .bg(c.card)
        .overflow_y_scroll()
        .child(div().px(8).py(6).text_size(11).text_color(c.red).child(this.readError));
    }
    const cur = this.current ?? this.globalDefault ?? "default";
    const list = this.accounts?.length ? this.accounts : [{ name: "default", email: "", usage: null }];
    const resume = this.session ? list.filter((a) => a.name !== cur) : [];
    const accountRow = (a) => {
      const isDefault = a.name === (this.globalDefault ?? cur);
      if (this.rename?.name === a.name) {
        return v_flex()
          .id(`acct-${a.name}`)
          .w_full()
          .flex_none()
          .child(
            h_flex()
              .h(44)
              .px(8)
              .rounded(8)
              .gap(8)
              .items_center()
              .bg(c.hover)
              .child(div().w(14).flex_none().flex().justify_center().child(this.radio(c, isDefault)))
              .child(this.avatar(c, display(a), 20, 10))
              .child(
                Input.new(this.rename.input)
                  .h(28)
                  .flex_1()
                  .min_w(0)
                  .rounded(6)
                  .border(1)
                  .border_color(c.accent)
                  .bg(c.raised)
                  .text_size(13)
                  .font_bold()
                  .text_color(c.t1)
              )
          )
          .child(
            div()
              .h(18)
              .pl(50)
              .pr(8)
              .flex()
              .items_center()
              .text_size(10)
              .text_color(this.renameError ? c.red : c.t3)
              .child(this.renameError ?? "↩ guardar · esc cancelar")
          );
      }
      const hovered = this.hover === a.name;
      return h_flex()
        .id(`acct-${a.name}`)
        .h(44)
        .flex_none()
        .px(8)
        .rounded(8)
        .gap(8)
        .items_center()
        .cursor_pointer()
        .hover((h) => h.bg(c.hover))
        .on_hover((on, cx) => {
          if (on) this.hover = a.name;
          else if (this.hover === a.name) this.hover = null;
          cx.notify();
        })
        .tooltip(`Usar ${display(a)} en nuevas sesiones`)
        .on_click((_e, cx) => { if (!this.rename) this.useAccount(a.name, cx); })
        .child(div().w(14).flex_none().flex().justify_center().child(this.radio(c, isDefault)))
        .child(this.avatar(c, display(a), 20, 10))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(2)
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .min_w(0)
                .child(div().flex_none().text_size(12.5).font_bold().text_color(c.t1).child(display(a)))
                .when(this.hasFocusedPane && a.name === cur, (el) =>
                  el.child(div().flex_none().text_size(10).text_color(c.accent).child("este panel"))
                )
            )
            .child(div().truncate().text_size(10.5).text_color(c.t3).child(a.email || "sin sesión"))
        )
        .child(
          h_flex()
            .flex_none()
            .items_center()
            .when(!hovered, (el) => el.child(this.usageLine(c, a)))
            .when(hovered, (el) =>
              el.child(
                h_flex()
                  .id(`pen-${a.name}`)
                  .size(16)
                  .flex_none()
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .tooltip("Renombrar etiqueta")
                  .on_click((_e, cx) => { cx.stop_propagation(); this.startRename(a, cx); })
                  .child(svg("mods/claude-accounts/pencil.svg").size(15).flex_none().text_color(c.t3))
              )
            )
        );
    };
    const resumeRow = (a) =>
      h_flex()
        .id(`cont-${a.name}`)
        .h(32)
        .flex_none()
        .px(8)
        .rounded(8)
        .gap(8)
        .items_center()
        .cursor_pointer()
        .hover((h) => h.bg(c.hover))
        .tooltip(`Reanudar esta sesión con ${display(a)}`)
        .on_click((_e, cx) => {
          if (this.remoteFocus()) { this.actionError = REMOTE; cx.notify(); return; }
          closeOverlay(props().overlay);
          this.continueAs(a.name, this.session);
        })
        .child(div().w(14).flex_none())
        .child(this.avatar(c, display(a), 20, 10))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_bold().text_color(c.t2).child(display(a)))
        .child(div().flex_none().text_size(10.5).text_color(c.t3).child("reanudar al lado"));
    return v_flex()
      .id("accounts-menu")
      .w_full()
      .h_full()
      .min_h(0)
      .p(6)
      .bg(c.card)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.rename) {
          this.rename = null;
          this.renameError = null;
          this.handle.focus();
          cx.stop_propagation();
          cx.notify();
        }
      })
      .child(
        div()
          .h(24)
          .px(8)
          .flex()
          .items_center()
          .text_size(11)
          .font_semibold()
          .text_color(c.t3)
          .child("Sesiones nuevas usan")
      )
      .children(list.map(accountRow))
      .when(Boolean(this.actionError), (el) =>
        el.child(div().h(18).px(8).flex().items_center().text_size(11).text_color(c.red).child(this.actionError))
      )
      .when(resume.length > 0, (el) =>
        el
          .child(div().h(1).mx(2).my(6).bg(c.line))
          .child(
            div()
              .h(24)
              .px(8)
              .flex()
              .items_center()
              .text_size(11)
              .font_semibold()
              .text_color(c.t3)
              .child("Continuar esta sesión con")
          )
          .children(resume.map(resumeRow))
      )
      .child(div().h(1).mx(2).my(6).bg(c.line))
      .child(
        h_flex()
          .id("acct-add")
          .h(32)
          .flex_none()
          .pl(30)
          .pr(8)
          .rounded(8)
          .items_center()
          .cursor_pointer()
          .hover((h) => h.bg(c.hover))
          .on_click(() => {
            closeOverlay(props().overlay);
            openOverlay({ mod: "claude-accounts", kind: "popup", width: 270, height: 174, props: { mode: "add" } });
          })
          .child(div().text_size(12).font_semibold().text_color(c.t2).child("+ Agregar cuenta…"))
      );
  }

  addAccountView() {
    const c = palette();
    const button = (id, label, primary, action) =>
      h_flex()
        .id(id)
        .h(30)
        .px(12)
        .items_center()
        .rounded(8)
        .border(1)
        .border_color(primary ? c.accent : c.line)
        .bg(primary ? c.accent : c.raised)
        .text_color(primary ? c.accentFg : c.t1)
        .text_size(12)
        .font_semibold()
        .cursor_pointer()
        .hover((h) => h.opacity(0.9))
        .on_click(action)
        .child(label);
    return v_flex()
      .id("account-add")
      .w_full()
      .h_full()
      .min_h(0)
      .p(14)
      .gap(8)
      .bg(c.card)
      .child(div().text_size(14).font_bold().text_color(c.t1).child("Agregar cuenta"))
      .child(div().text_size(11).text_color(c.t3).child("Crea ~/.claude-<nombre> y sincroniza MCPs"))
      .child(
        Input.new(this.input)
          .h(32)
          .px(10)
          .rounded(8)
          .border(1)
          .border_color(c.line)
          .bg(c.raised)
          .text_size(13)
          .text_color(c.t1)
      )
      .when(Boolean(this.error), (el) => el.child(div().text_size(11).text_color(c.red).child(this.error)))
      .child(
        h_flex()
          .justify_end()
          .gap(8)
          .child(button("acct-cancel", "Cancelar", false, () => closeOverlay(props().overlay)))
          .child(button("acct-create", this.busy ? "Creando…" : "Crear", true, () => this.addAccount()))
      );
  }

  render(cx) {
    if (this.role === "chip") return this.chip(cx);
    if (this.role === "rail") return this.rail(cx);
    return props()?.mode === "add" ? this.addAccountView() : this.accountsMenu();
  }
}
