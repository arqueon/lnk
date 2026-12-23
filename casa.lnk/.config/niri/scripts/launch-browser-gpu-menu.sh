#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════
#  launch-browser-gpu-menu.sh (POR-HOST: casa vía lnk)
#  Menú Fuzzel para abrir Firefox o Chrome eligiendo GPU:
#    - iGPU AMD Radeon 610M (uso diario, 0 MiB en RTX, WebGPU en RADV)
#    - NVIDIA RTX 5070 Ti (perfiles 3D/WebGPU aislados, Wayland o XWayland)
#  Bind en casa.lnk/.config/niri/user.kdl: Mod+Shift+F1
# ═══════════════════════════════════════════════════════════════════

set -euo pipefail

export PATH="$HOME/.local/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NVIDIA_RUN="${HOME}/.local/bin/nvidia-run"
CHROME_SCRIPT="${HOME}/.config/niri/scripts/run_chrome.sh"
FIREFOX_SCRIPT="${HOME}/.config/niri/scripts/run_firefox.sh"

CHROME_RTX_DIR="${HOME}/.local/share/chrome-rtx"
FIREFOX_RTX_DIR="${HOME}/.local/share/firefox-rtx"

resolve_rtx_render_node() {
    local by_path="/dev/dri/by-path/pci-0000:01:00.0-render"
    if [[ -e "$by_path" ]]; then
        readlink -f "$by_path"
    elif [[ -e /dev/dri/renderD129 ]]; then
        printf '/dev/dri/renderD129\n'
    fi
}

ensure_firefox_rtx_profile() {
    mkdir -p "$FIREFOX_RTX_DIR"
    local ujs="$FIREFOX_RTX_DIR/user.js"
    if [[ ! -f "$ujs" ]]; then
        cat > "$ujs" <<'EOF'
// Perfil aislado de Firefox para cargas 3D/WebGPU en la RTX 5070 Ti (casa-cachyos)
user_pref("dom.webgpu.enabled", true);
user_pref("gfx.webgpu.ignore-blocklist", true);
user_pref("widget.use-xdg-desktop-portal.file-picker", 1);
EOF
    fi
}

get_clipboard_url() {
    local raw=""
    if command -v wl-paste >/dev/null 2>&1; then
        raw="$(wl-paste --no-newline 2>/dev/null | head -n1 | tr -d '\r' || true)"
    fi
    if [[ "$raw" =~ ^https?://[^[:space:]]+$ ]]; then
        printf '%s' "$raw"
    fi
}

show_vram_status() {
    local rtx_info="no disponible"
    if command -v nvidia-smi >/dev/null 2>&1; then
        rtx_info="$(nvidia-smi --query-gpu=memory.used,memory.total,utilization.gpu --format=csv,noheader 2>/dev/null | head -n1 || echo "error")"
    fi
    local igpu_vram="?" igpu_gtt="?"
    if [[ -r /sys/class/drm/card1/device/mem_info_vram_used && -r /sys/class/drm/card1/device/mem_info_vram_total ]]; then
        local vu vt gu gt
        vu=$(< /sys/class/drm/card1/device/mem_info_vram_used)
        vt=$(< /sys/class/drm/card1/device/mem_info_vram_total)
        gu=$(< /sys/class/drm/card1/device/mem_info_gtt_used)
        gt=$(< /sys/class/drm/card1/device/mem_info_gtt_total)
        igpu_vram="$((vu / 1048576)) / $((vt / 1048576)) MiB"
        igpu_gtt="$((gu / 1048576)) / $((gt / 1048576)) MiB"
    fi
    local msg="RTX 5070 Ti: ${rtx_info}
iGPU 610M VRAM: ${igpu_vram}  (GTT: ${igpu_gtt})"
    if [[ -n "${BROWSER_GPU_DRYRUN:-}" ]]; then
        printf '%s\n' "$msg"
    else
        notify-send -i dialog-information -t 7000 "Estado VRAM GPUs (casa)" "$msg"
    fi
}

ensure_firefox_rtx_not_running() {
    if [[ -z "${BROWSER_GPU_DRYRUN:-}" ]] && pgrep -f -- "--profile $FIREFOX_RTX_DIR" >/dev/null 2>&1; then
        notify-send -i dialog-information -t 5000 \
            "Firefox RTX ya está abierto" \
            "Usa la ventana existente de Firefox RTX (o ciérrala antes de cambiar entre Wayland y XWayland)."
        exit 0
    fi
}

run_action() {
    local action="$1"
    local url="${2:-}"
    local rtx_node
    rtx_node="$(resolve_rtx_render_node)"

    local -a cmd=()
    local -a env_prefix=()

    case "$action" in
        ff-igpu)
            cmd=("$FIREFOX_SCRIPT")
            [[ -n "$url" ]] && cmd+=("$url")
            ;;
        ch-igpu)
            cmd=("$CHROME_SCRIPT")
            [[ -n "$url" ]] && cmd+=("$url")
            ;;
        ff-rtx-wayland)
            ensure_firefox_rtx_not_running
            ensure_firefox_rtx_profile
            env_prefix=("$NVIDIA_RUN")
            if [[ -r /usr/share/vulkan/icd.d/nvidia_icd.json ]]; then
                env_prefix=(env VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json "$NVIDIA_RUN")
            fi
            cmd=("${env_prefix[@]}" /usr/bin/firefox --no-remote --profile "$FIREFOX_RTX_DIR")
            [[ -n "$url" ]] && cmd+=("$url")
            ;;
        ff-rtx-x11)
            ensure_firefox_rtx_not_running
            ensure_firefox_rtx_profile
            env_prefix=(env MOZ_ENABLE_WAYLAND=0 "$NVIDIA_RUN")
            if [[ -r /usr/share/vulkan/icd.d/nvidia_icd.json ]]; then
                env_prefix=(env MOZ_ENABLE_WAYLAND=0 VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json "$NVIDIA_RUN")
            fi
            cmd=("${env_prefix[@]}" /usr/bin/firefox --no-remote --profile "$FIREFOX_RTX_DIR")
            [[ -n "$url" ]] && cmd+=("$url")
            ;;
        ch-rtx-wayland)
            mkdir -p "$CHROME_RTX_DIR"
            cmd=("$NVIDIA_RUN" "$CHROME_SCRIPT" --user-data-dir="$CHROME_RTX_DIR")
            [[ -n "$rtx_node" ]] && cmd+=(--render-node-override="$rtx_node")
            [[ -n "$url" ]] && cmd+=("$url")
            ;;
        ch-rtx-x11)
            mkdir -p "$CHROME_RTX_DIR"
            cmd=("$NVIDIA_RUN" "$CHROME_SCRIPT" --user-data-dir="$CHROME_RTX_DIR" --ozone-platform=x11)
            [[ -n "$url" ]] && cmd+=("$url")
            ;;
        vram)
            show_vram_status
            exit 0
            ;;
        *)
            exit 1
            ;;
    esac

    if [[ -n "${BROWSER_GPU_DRYRUN:-}" ]]; then
        printf 'ACTION=%s\nCMD=%q' "$action" "${cmd[0]}"
        for arg in "${cmd[@]:1}"; do
            printf ' %q' "$arg"
        done
        printf '\n'
        exit 0
    fi

    exec "${cmd[@]}"
}

CLIP_URL="${BROWSER_GPU_CLIP_URL:-$(get_clipboard_url)}"

declare -A ACTIONS
declare -A ACTION_URLS
ITEMS=()

add_item() {
    local label="$1" action="$2" url="${3:-}"
    ITEMS+=("$label")
    ACTIONS["$label"]="$action"
    ACTION_URLS["$label"]="$url"
}

if [[ -n "$CLIP_URL" ]]; then
    short_url="$CLIP_URL"
    (( ${#short_url} > 52 )) && short_url="${short_url:0:49}..."
    add_item "$(printf '󰆏  %-25s │ %s' 'Firefox · RTX ← URL' "abrir ${short_url}")" "ff-rtx-wayland" "$CLIP_URL"
    add_item "$(printf '󰆏  %-25s │ %s' 'Chrome  · RTX ← URL' "abrir ${short_url}")" "ch-rtx-wayland" "$CLIP_URL"
fi

add_item "$(printf '󰈹  %-25s │ %s' 'Firefox · iGPU AMD' 'diario (0 MiB RTX) · WebGPU RADV')" "ff-igpu"
add_item "$(printf '  %-25s │ %s' 'Chrome  · iGPU AMD' 'diario (0 MiB RTX) · WebGPU RADV')" "ch-igpu"
add_item "$(printf '󰈹  %-25s │ %s' 'Firefox · RTX 5070 Ti' '3D/WebGPU · perfil aislado (Wayland)')" "ff-rtx-wayland"
add_item "$(printf '  %-25s │ %s' 'Chrome  · RTX 5070 Ti' '3D/WebGPU · perfil aislado (Wayland)')" "ch-rtx-wayland"
add_item "$(printf '󰈹  %-25s │ %s' 'Firefox · RTX (XWayland)' 'respaldo si hay roce DMA-BUF en Wayland')" "ff-rtx-x11"
add_item "$(printf '  %-25s │ %s' 'Chrome  · RTX (XWayland)' 'respaldo si hay roce DMA-BUF en Wayland')" "ch-rtx-x11"
add_item "$(printf '󰢮  %-25s │ %s' 'Estado VRAM GPUs' 'ver uso actual RTX 5070 Ti vs iGPU 610M')" "vram"

if [[ -n "${BROWSER_GPU_PICK:-}" ]]; then
    SELECTED="$(printf '%s\n' "${ITEMS[@]}" | grep -E -i -m1 -- "$BROWSER_GPU_PICK" || true)"
else
    SELECTED="$(printf '%s\n' "${ITEMS[@]}" | fuzzel \
        --dmenu \
        --prompt='󰖟 Navegador / GPU ❯ ' \
        --placeholder='Elegir navegador y GPU (iGPU AMD diario o RTX 5070 Ti para 3D/WebGPU)...' \
        --width=96 \
        --lines="${#ITEMS[@]}" \
        --line-height=28 \
        --horizontal-pad=20 \
        --vertical-pad=12 \
        --match-mode=fzf 2>/dev/null || true)"
fi

[[ -n "$SELECTED" ]] || exit 0

ACT="${ACTIONS[$SELECTED]:-}"
URL="${ACTION_URLS[$SELECTED]:-}"
[[ -n "$ACT" ]] || exit 0

run_action "$ACT" "$URL"
