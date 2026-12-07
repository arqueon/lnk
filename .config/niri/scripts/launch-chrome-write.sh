#!/bin/bash
# ═══ launch-chrome-write.sh (COMÚN vía lnk: casa, oficina, …) ═══
# Abre los 4 perfiles de Chrome como ventanas separadas dentro del workspace
# "write" de niri. Bind: Mod+Ctrl+F1 (keybinds.kdl).
#
# Perfiles (user-data-dir de google-chrome-beta):
#   Default   → Rubén (arqueonautis@gmail.com)
#   Profile 3 → udg.mx (ruben.garcia.sanchez@udg.mx)
#   Profile 4 → academicos.udg.mx (ruben.gsanchez@academicos.udg.mx)
#   Profile 5 → udg.mx (enlace.udgplus@udg.mx)
#
# Se usa google-chrome-beta a propósito y no run_chrome.sh: los 4 perfiles
# viven en su user-data-dir; run_chrome.sh prioriza canary, que crearía
# perfiles vacíos al no encontrarlos.

set -u

WS="write"
PERFILES=("Default" "Profile 3" "Profile 4" "Profile 5")

# En niri las ventanas nuevas nacen en el workspace enfocado: se enfoca
# "write" antes de lanzar. Si no existe (host sin ese workspace), se avisa y
# las ventanas abren en el workspace actual.
if ! niri msg action focus-workspace "$WS" 2>/dev/null; then
    notify-send -a niri "Chrome 4 perfiles" "Workspace '$WS' no encontrado; abriendo en el actual." 2>/dev/null || true
fi

BIN=""
for cand in google-chrome-beta /usr/sbin/google-chrome-beta; do
    if command -v "$cand" >/dev/null 2>&1; then BIN="$cand"; break; fi
done
if [ -z "$BIN" ]; then
    notify-send -a niri "Chrome 4 perfiles" "No se encontró google-chrome-beta." 2>/dev/null || true
    exit 1
fi

for perfil in "${PERFILES[@]}"; do
    "$BIN" --no-default-browser-check --new-window --profile-directory="$perfil" >/dev/null 2>&1 &
done
