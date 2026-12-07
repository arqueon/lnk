#!/bin/bash
# ═══ launch-chrome-write.sh (COMÚN vía lnk: casa, oficina, …) ═══
# Abre TODOS los perfiles de Chrome (google-chrome-beta) como ventanas
# separadas dentro del workspace "write" de niri. Bind: Mod+Ctrl+F1 (keybinds.kdl).
#
# La lista de perfiles se lee del user-data-dir (Local State → profile.info_cache),
# así cada host abre los suyos: casa tiene 4 (Default → arqueonautis@gmail.com,
# Profile 3 → udg.mx, Profile 4 → academicos.udg.mx, Profile 5 → udgplus);
# oficina 3 (Default, Profile 1, Profile 2).
#
# Se usa google-chrome-beta a propósito y no run_chrome.sh: los perfiles viven
# en su user-data-dir; run_chrome.sh prioriza canary, que crearía perfiles
# vacíos al no encontrarlos.

set -u

WS="write"
UDS="$HOME/.config/google-chrome-beta"

# Perfiles del host, leídos de Local State (claves de profile.info_cache).
mapfile -t PERFILES < <(python3 - "$UDS/Local State" <<'EOF'
import json, sys
try:
    with open(sys.argv[1]) as f:
        info = json.load(f).get("profile", {}).get("info_cache", {})
    print("\n".join(sorted(info)))
except Exception:
    sys.exit(1)
EOF
)

if [ "${#PERFILES[@]}" -eq 0 ]; then
    notify-send -a niri "Chrome perfiles" "No se pudo leer la lista de perfiles de Chrome." 2>/dev/null || true
    exit 1
fi

# En niri las ventanas nuevas nacen en el workspace enfocado: se enfoca
# "write" antes de lanzar. Si no existe (host sin ese workspace), se avisa y
# las ventanas abren en el workspace actual.
if ! niri msg action focus-workspace "$WS" 2>/dev/null; then
    notify-send -a niri "Chrome perfiles" "Workspace '$WS' no encontrado; abriendo en el actual." 2>/dev/null || true
fi

BIN=""
for cand in google-chrome-beta /usr/sbin/google-chrome-beta /usr/bin/google-chrome-beta; do
    if command -v "$cand" >/dev/null 2>&1; then BIN="$cand"; break; fi
done
if [ -z "$BIN" ]; then
    notify-send -a niri "Chrome perfiles" "No se encontró google-chrome-beta." 2>/dev/null || true
    exit 1
fi

for perfil in "${PERFILES[@]}"; do
    "$BIN" --no-default-browser-check --new-window --profile-directory="$perfil" >/dev/null 2>&1 &
done
