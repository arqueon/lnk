#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
hermes_cli="${script_dir}/hermes-sinope"

host_name="$(hostnamectl --static 2>/dev/null || hostname 2>/dev/null || true)"
current_user="${USER:-$(id -un)}"

if [[ "${host_name}" == abdel* || "${current_user}" == "abdel" ]]; then
  profile="hermes-abdel"
  identity="Hermina · Abdel (hermes-abdel@sinope)"
else
  profile="hermes"
  identity="Hermes · Rubén (hermes@sinope)"
fi

open_url() {
  if [[ -x "${script_dir}/run_chrome.sh" ]]; then
    exec "${script_dir}/run_chrome.sh" --app="$1"
  fi
  exec xdg-open "$1"
}

if [[ "${1:-}" =~ ^https?:// ]]; then
  open_url "$1"
fi

choices=$'Webapp oficial\twebui'
if "${hermes_cli}" "${profile}" desktop-available 2>/dev/null; then
  choices+=$'\nDesktop oficial\tdesktop'
fi
conduit_bin="${HOME}/.local/bin/conduit"
if [[ ! -f "$conduit_bin" || ! -x "$conduit_bin" ]]; then
  conduit_bin="$(type -P conduit || true)"
fi
if [[ -z "$conduit_bin" ]]; then
  conduit_bin="${HOME}/Applications/Conduit-linux-x86_64.AppImage"
fi
if [[ -f "$conduit_bin" && -x "$conduit_bin" ]]; then
  choices+=$'\nConduit Hermes\tconduit'
fi
choices+=$'\nTUI oficial persistente (tmux)\ttui'
hermes_vnc_bin="${HOME}/.local/bin/hermes-vnc"
if [[ ! -x "$hermes_vnc_bin" ]]; then
  hermes_vnc_bin="$(type -P hermes-vnc || true)"
fi
if [[ -n "$hermes_vnc_bin" && -x "$hermes_vnc_bin" ]]; then
  choices+=$'\nBot Desktop XFCE (VNC local)\tvnc'
fi

select_choice() {
  local selected="" menu_lines
  menu_lines="$(printf '%s\n' "${choices}" | wc -l)"
  if command -v fuzzel >/dev/null 2>&1; then
    selected="$(printf '%s\n' "${choices}" | cut -f1 | fuzzel --dmenu --prompt="${identity} › " --lines="${menu_lines}" --width=56 2>/dev/null || true)"
  elif command -v rofi >/dev/null 2>&1; then
    selected="$(printf '%s\n' "${choices}" | cut -f1 | rofi -dmenu -i -p "${identity}" 2>/dev/null || true)"
  elif command -v zenity >/dev/null 2>&1; then
    selected="$(printf '%s\n' "${choices}" | cut -f1 | zenity --list --title="Interfaces remotas de Hermes" --text="Cuenta detectada: ${identity}" --column="Interfaz" --height=360 --width=560 2>/dev/null || true)"
  elif command -v kdialog >/dev/null 2>&1; then
    local -a menu_args=()
    local label action
    while IFS=$'\t' read -r label action; do
      menu_args+=("${action}" "${label}")
    done <<<"${choices}"
    action="$(kdialog --title "${identity}" --menu "Selecciona una interfaz" "${menu_args[@]}" 2>/dev/null || true)"
    printf '%s\n' "${action}"
    return
  else
    notify-send -u critical "Hermes remoto" "No hay fuzzel, rofi, zenity ni kdialog para mostrar el selector."
    return 1
  fi

  [[ -n "${selected}" ]] || return 0
  awk -F '\t' -v label="${selected}" '$1 == label { print $2; exit }' <<<"${choices}"
}

action="$(select_choice)"
[[ -n "${action}" ]] || exit 0

terminal="${TERMINAL:-}"
if [[ -z "${terminal}" ]]; then
  for candidate in kitty foot alacritty wezterm; do
    if command -v "${candidate}" >/dev/null 2>&1; then
      terminal="${candidate}"
      break
    fi
  done
fi

case "${action}" in
  tui)
    if [[ -z "${terminal}" ]]; then
      notify-send -u critical "Hermes remoto" "No se encontró una terminal compatible."
      exit 1
    fi
    # Keep the window open on failure so the error is readable instead of a
    # terminal that flashes and closes.
    exec "${terminal}" -e bash -c \
      '"$0" "$1" "$2" || { rc=$?; printf "\n[salida %s] Pulsa una tecla para cerrar…" "$rc"; read -r -n 1 -s; exit "$rc"; }' \
      "${hermes_cli}" "${profile}" "${action}"
    ;;
  desktop)
    exec "${hermes_cli}" "${profile}" desktop
    ;;
  conduit)
    if [[ -f "$conduit_bin" && -x "$conduit_bin" ]]; then
      exec "$conduit_bin"
    else
      notify-send -u critical "Hermes remoto" "No se encontró Conduit instalado."
      exit 1
    fi
    ;;
  vnc)
    if [[ -n "$hermes_vnc_bin" && -x "$hermes_vnc_bin" ]]; then
      exec "$hermes_vnc_bin" --user "${profile}" --notify
    else
      notify-send -u critical "Hermes remoto" "No se encontró hermes-vnc instalado."
      exit 1
    fi
    ;;
  *)
    if output="$("${hermes_cli}" "${profile}" "${action}" 2>&1)"; then
      [[ -n "${output}" ]] && notify-send "Hermes remoto" "${output}"
    else
      notify-send -u critical "Hermes remoto" "${output:-No se pudo ejecutar ${action}.}"
      exit 1
    fi
    ;;
esac
