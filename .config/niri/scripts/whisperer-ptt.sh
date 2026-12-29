#!/usr/bin/env bash
# Dictado con tecla mantenida (niri >= 26.12): press empieza, release para.
# whisperer ignora `stop` mientras prepara la grabación, así que al soltar se
# espera a que esté grabando. Un toque de menos de 300 ms cancela.
set -u
w() { dms ipc call whisperer "$1" 2>/dev/null | tail -n1; }
marca="${XDG_RUNTIME_DIR:?}/whisperer-ptt"

case "${1:-}" in
press)
    date +%s%3N > "$marca"
    w start > /dev/null
    ;;
release)
    inicio=$(cat "$marca" 2>/dev/null || echo 0)
    orden=stop
    (( $(date +%s%3N) - inicio < 300 )) && orden=cancel
    for _ in {1..40}; do
        case "$(w status)" in
        recording) w "$orden" > /dev/null; exit 0 ;;
        preparing) [ "$orden" = cancel ] && { w cancel > /dev/null; exit 0; } ;;
        idle) ;; # la orden de empezar puede no haber llegado todavía
        *) exit 0 ;; # ya transcribe, o hubo un error
        esac
        # Pasado 1 s en reposo, el corte por silencio ya terminó el dictado.
        [ $(( $(date +%s%3N) - inicio )) -gt 1000 ] && [ "$(w status)" = idle ] && exit 0
        sleep 0.05
    done
    ;;
*) echo "uso: ${0##*/} press|release" >&2; exit 2 ;;
esac
