#!/bin/bash
# ═══ run_chrome.sh (COMÚN vía lnk: casa, oficina, …) ═══
# Lanza la primera versión de Google Chrome instalada.
#
# Las ventanas en modo aplicación (--app=…), que usan los binds de niri y los
# menús (IA, homelab, multimedia, stream), se abren en el perfil de
# CHROME_APP_EMAIL (por defecto arqueonautis@gmail.com), donde están las
# contraseñas. El perfil se busca por correo en "Local State", así que sirve en
# cada host aunque la carpeta del perfil se llame distinto. Si quien llama ya
# pasa --profile-directory, se respeta. Sin --app, Chrome abre como siempre.

CHROME_APP_EMAIL="${CHROME_APP_EMAIL:-arqueonautis@gmail.com}"

# En equipos híbridos AMD iGPU + NVIDIA dGPU (p. ej. casa-cachyos, donde el
# compositor corre en la iGPU), fijar Vulkan a AMD RADV evita fallos DMA-BUF en
# WebGPU (powerPreference: high-performance elegiría la dGPU) y mantiene la
# NVIDIA libre para IA/CUDA. Respeta overrides explícitos y nvidia-run.
if [ -z "${VK_DRIVER_FILES:-}" ] && [ "${__NV_PRIME_RENDER_OFFLOAD:-0}" != "1" ] \
    && [ -r /usr/share/vulkan/icd.d/radeon_icd.json ] \
    && [ -r /usr/share/vulkan/icd.d/nvidia_icd.json ]; then
    export VK_DRIVER_FILES=/usr/share/vulkan/icd.d/radeon_icd.json
fi

# Flags gráficos para WebGPU sobre Vulkan en Linux (Disable EnableDrDc evita
# DumpWithoutCrashing en WebGPUSwapBufferProvider y roturas de WebGL+Vulkan).
gpu_flags=(
    --enable-unsafe-webgpu
    --enable-features=Vulkan
    --disable-features=EnableDrDc
)

# Lista de binarios en orden de prioridad (primera instalada gana)
versiones=(
    "google-chrome-canary"
    "google-chrome-beta"
    "google-chrome-dev"
    "google-chrome-stable"
)

# Carpeta de datos de cada versión.
user_data_dir() {
    case "$1" in
        google-chrome-stable) echo "$HOME/.config/google-chrome" ;;
        google-chrome-dev)    echo "$HOME/.config/google-chrome-unstable" ;;
        *)                    echo "$HOME/.config/$1" ;;
    esac
}

# Carpeta del perfil cuyo correo coincide con $2, leída de Local State.
perfil_por_correo() {
    python3 - "$1/Local State" "$2" 2>/dev/null <<'EOF'
import json, sys
try:
    with open(sys.argv[1]) as f:
        info = json.load(f).get("profile", {}).get("info_cache", {})
except Exception:
    sys.exit(1)
correo = sys.argv[2].lower()
for carpeta, datos in info.items():
    if (datos.get("user_name") or "").lower() == correo:
        print(carpeta)
        sys.exit(0)
sys.exit(1)
EOF
}

for cromo in "${versiones[@]}"; do
    if command -v "$cromo" >/dev/null 2>&1; then
        extra=()
        es_app=0; con_perfil=0
        for arg in "$@"; do
            case "$arg" in
                --app=*|--app) es_app=1 ;;
                --profile-directory=*|--profile-directory) con_perfil=1 ;;
            esac
        done
        if [ "$es_app" = 1 ] && [ "$con_perfil" = 0 ]; then
            perfil="$(perfil_por_correo "$(user_data_dir "$cromo")" "$CHROME_APP_EMAIL")"
            if [ -n "$perfil" ]; then
                extra=(--profile-directory="$perfil")
            else
                notify-send -a niri "Chrome" "No encontré el perfil de $CHROME_APP_EMAIL en $cromo; abro con el último perfil usado." 2>/dev/null || true
            fi
        fi
        exec "$cromo" --no-default-browser-check --new-window "${gpu_flags[@]}" "${extra[@]}" "$@"
    fi
done

echo "No se detectó ninguna instalación de Google Chrome en este sistema."
exit 1
