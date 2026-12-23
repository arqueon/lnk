#!/bin/bash
# ═══ run_firefox.sh (POR-HOST: casa vía lnk) ═══
# Lanza Firefox fijando Vulkan a la iGPU AMD (RADV) para que WebGPU y el
# compositor Wayland/WebRender compartan GPU en casa-cachyos (evita fallos
# DMA-BUF con la RTX 5070 Ti y deja la RTX libre para IA/CUDA).
# Respeta overrides explícitos de VK_DRIVER_FILES y nvidia-run.

if [ -z "${VK_DRIVER_FILES:-}" ] && [ "${__NV_PRIME_RENDER_OFFLOAD:-0}" != "1" ] \
    && [ -r /usr/share/vulkan/icd.d/radeon_icd.json ]; then
    export VK_DRIVER_FILES=/usr/share/vulkan/icd.d/radeon_icd.json
fi

exec /usr/bin/firefox "$@"
