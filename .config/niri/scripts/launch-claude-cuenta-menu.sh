#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════
#  launch-claude-cuenta-menu.sh — Menú Fuzzel para rotar cuentas de Claude Code
# ═══════════════════════════════════════════════════════════════════

set -euo pipefail

export PATH="$HOME/.local/bin:$HOME/.bin:$PATH"

CLAUDE_CUENTA_BIN="${HOME}/.local/bin/claude-cuenta"
if [[ ! -x "$CLAUDE_CUENTA_BIN" ]]; then
    notify-send -u critical "Claude Cuenta" "No se encontró $CLAUDE_CUENTA_BIN"
    exit 1
fi

run_in_terminal() {
    local title="$1"
    local cmd="$2"
    if command -v kitty >/dev/null 2>&1; then
        exec kitty --title "$title" bash -lc "$cmd"
    elif command -v ghostty >/dev/null 2>&1; then
        exec ghostty --title="$title" -e bash -lc "$cmd"
    elif command -v alacritty >/dev/null 2>&1; then
        exec alacritty -T "$title" -e bash -lc "$cmd"
    else
        notify-send -u critical "Claude Cuenta" "No se encontró terminal (kitty/ghostty/alacritty) para login"
        exit 1
    fi
}

JSON_DATA="$("$CLAUDE_CUENTA_BIN" estado --fast --json)"

CHOICE="$(
python3 - "$JSON_DATA" <<'PY'
import json, subprocess, sys

data = json.loads(sys.argv[1])
host = data.get("host", "")
activa = data.get("activa", "")
cuentas = data.get("cuentas", [])

rows = []
actions = {}

for c in cuentas:
    name = c["nombre"]
    is_active = c["activa"]
    logged = c["logged_in"]
    if is_active:
        icon = "󰄬"
        label = f"[ACTIVA] {name}"
    elif logged:
        icon = "󰚩"
        label = name
    else:
        icon = "󰌋"
        label = name

    if logged:
        status = "OK "
        parts = [p for p in (c.get("email"), c.get("plan"), c.get("org")) if p]
        if c.get("expira"):
            parts.append(f"expira {c['expira']}")
        detail = " · ".join(parts)
        act = f"use:{name}"
    else:
        status = "OFF"
        if c.get("expira") and c.get("expirada"):
            detail = f"sesión expirada ({c['expira']}) — abrir login en terminal"
        else:
            detail = "sin sesión — abrir login en terminal"
        act = f"login:{name}"

    line = f"{icon}  {label:<18} │ {status} │ {detail}"
    rows.append(line)
    actions[line] = act

util_rows = [
    ("󰑐  Sincronizar        │ sync │ Enlaza projects/, skills y copia mcpServers", "sync"),
    ("󰌋  Login / renovar    │ auth │ Elegir cuenta e iniciar sesión en terminal", "login-pick"),
    ("󰋼  Ver estado real    │ info │ Verificar sesiones con claude auth status", "status"),
]
for line, act in util_rows:
    rows.append(line)
    actions[line] = act

proc = subprocess.run(
    [
        "fuzzel",
        "--dmenu",
        f"--prompt=󰚩 Claude ({activa}@{host}) ❯ ",
        "--placeholder=Elegir cuenta para activar o acción (personal, udg1, udg2, sync)...",
        "--width=106",
        f"--lines={len(rows)}",
        "--line-height=28",
        "--horizontal-pad=20",
        "--vertical-pad=12",
        "--match-mode=fzf",
    ],
    input="\n".join(rows),
    text=True,
    capture_output=True,
)
selected = (proc.stdout or "").strip()
if selected and selected in actions:
    print(actions[selected])
PY
)"

if [[ -z "$CHOICE" ]]; then
    exit 0
fi

case "$CHOICE" in
    use:*)
        TARGET="${CHOICE#use:}"
        if OUT="$("$CLAUDE_CUENTA_BIN" usar "$TARGET" 2>&1)"; then
            FIRST_LINE="$(printf '%s\n' "$OUT" | head -n1)"
            notify-send -i dialog-information -t 6000 \
                "Claude Code → $TARGET" \
                "$FIRST_LINE
En sesiones abiertas: /exit y claude --continue"
        else
            notify-send -u critical -t 8000 "Claude Code — Error al cambiar" "$OUT"
        fi
        ;;
    login:*)
        TARGET="${CHOICE#login:}"
        run_in_terminal "Claude Cuenta — login $TARGET" \
            "export PATH=\"\$HOME/.local/bin:\$PATH\"
             echo '=== Login de Claude Code: $TARGET ==='
             if claude-cuenta login '$TARGET'; then
                 claude-cuenta usar '$TARGET' || true
                 notify-send -i dialog-information -t 6000 'Claude Code → $TARGET' 'Sesión iniciada y activada. En sesiones abiertas: /exit y claude --continue'
                 echo
                 echo 'Listo. Cerrando en 2 s...'
                 sleep 2
             else
                 echo
                 read -rp 'Falló el login. Presiona Enter para cerrar...'
             fi"
        ;;
    login-pick)
        PICK="$(printf 'personal\nudg1\nudg2\n' | fuzzel \
            --dmenu \
            --prompt='󰌋 Login Claude ❯ ' \
            --placeholder='¿En qué cuenta iniciar o renovar sesión?' \
            --width=54 \
            --lines=3 \
            --line-height=28 \
            --horizontal-pad=20 \
            --vertical-pad=12 2>/dev/null || true)"
        [[ -z "$PICK" ]] && exit 0
        run_in_terminal "Claude Cuenta — login $PICK" \
            "export PATH=\"\$HOME/.local/bin:\$PATH\"
             echo '=== Login / renovación de Claude Code: $PICK ==='
             if claude-cuenta login '$PICK'; then
                 notify-send -i dialog-information -t 6000 'Claude Code — Login OK' 'Sesión actualizada para $PICK'
                 echo
                 echo 'Listo. Cerrando en 2 s...'
                 sleep 2
             else
                 echo
                 read -rp 'Falló el login. Presiona Enter para cerrar...'
             fi"
        ;;
    sync)
        OUT="$("$CLAUDE_CUENTA_BIN" sync-mcp 2>&1)"
        notify-send -i dialog-information -t 6000 "Claude Cuenta — Sync" "$OUT"
        ;;
    status)
        OUT="$("$CLAUDE_CUENTA_BIN" estado 2>&1)"
        notify-send -i dialog-information -t 8000 "Claude Cuenta — Estado" "$OUT"
        ;;
esac
