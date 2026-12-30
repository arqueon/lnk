# Zsh interactivo de Ruben
# Equivalente autocontenido de ~/.config/fish/config.fish.
# Este archivo esta gestionado por lnk y no debe contener secretos.

[[ -o interactive ]] || return

typeset -gi _zsh_has_tty=0
[[ -t 0 && -t 1 ]] && _zsh_has_tty=1

# Fastfetch se muestra vía popup dedicado con Mod+Ctrl+Return (o alias ff).
# [[ -t 1 ]] && (( $+commands[fastfetch] )) && fastfetch

# Powerlevel10k instant prompt (debe ejecutarse lo mas arriba posible).
if [[ -r "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh" ]]; then
  source "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh"
fi

# Identificador corto y color por host para el prompt (Powerlevel10k, Starship, fallback) y pestañas de Kitty.
# Limpia variables heredadas por SSH SendEnv antes de exportar la del host actual.
unset ZSH_HOST_ROOT ZSH_HOST_CASA ZSH_HOST_OFI ZSH_HOST_LAPTOP ZSH_HOST_SINOPE ZSH_HOST_HERMES ZSH_HOST_STAR ZSH_HOST_ABDEL ZSH_HOST_OTHER
typeset -g _zsh_raw_host="${HOST%%.*}"
typeset -g _zsh_host_label="$_zsh_raw_host"
typeset -gi _zsh_host_fg=180
typeset -g _zsh_host_var="ZSH_HOST_OTHER"
case "${_zsh_raw_host:l}" in
  casa-cachyos|casa)
    _zsh_host_label="casa"
    _zsh_host_fg=39
    _zsh_host_var="ZSH_HOST_CASA"
    ;;
  cachyos-ofi|ofi|oficina)
    _zsh_host_label="ofi"
    _zsh_host_fg=214
    _zsh_host_var="ZSH_HOST_OFI"
    ;;
  ruben-laptop|laptop)
    _zsh_host_label="laptop"
    _zsh_host_fg=43
    _zsh_host_var="ZSH_HOST_LAPTOP"
    ;;
  sinope)
    if [[ "${USER:-}" == "hermes" ]]; then
      _zsh_host_label="hermes"
      _zsh_host_fg=209
      _zsh_host_var="ZSH_HOST_HERMES"
    else
      _zsh_host_label="sinope"
      _zsh_host_fg=141
      _zsh_host_var="ZSH_HOST_SINOPE"
    fi
    ;;
  star-lite)
    _zsh_host_label="star-lite"
    _zsh_host_fg=111
    _zsh_host_var="ZSH_HOST_STAR"
    ;;
  star)
    _zsh_host_label="star"
    _zsh_host_fg=111
    _zsh_host_var="ZSH_HOST_STAR"
    ;;
  abdel*)
    _zsh_host_label="abdel"
    _zsh_host_fg=149
    _zsh_host_var="ZSH_HOST_ABDEL"
    ;;
  jc*)
    _zsh_host_label="jc"
    _zsh_host_fg=180
    _zsh_host_var="ZSH_HOST_OTHER"
    ;;
esac
if (( EUID == 0 )); then
  _zsh_host_label="root@${_zsh_host_label}"
  _zsh_host_fg=196
  _zsh_host_var="ZSH_HOST_ROOT"
fi
typeset -gx "${_zsh_host_var}=${_zsh_host_label}"
unset _zsh_raw_host _zsh_host_var

# Configuracion privada opcional. Mantenerla fuera de lnk.
[[ -r "$HOME/.config/zsh/private.zsh" ]] && source "$HOME/.config/zsh/private.zsh"

# Rutas de usuario, sin duplicados.
typeset -U path PATH fpath
path=(
  "$HOME/.bin"
  "$HOME/.local/bin"
  "$HOME/Applications"
  "$HOME/.opencode/bin"
  $path
)
export PATH

# Directorio de funciones y completados de usuario
fpath=(
  "$HOME/.local/share/zsh/site-functions"
  $fpath
)

# Generar autocompletado de lnk si no existe y lnk esta disponible
if (( $+commands[lnk] )) && [[ ! -f "$HOME/.local/share/zsh/site-functions/_lnk" ]]; then
  mkdir -p "$HOME/.local/share/zsh/site-functions"
  lnk completion zsh > "$HOME/.local/share/zsh/site-functions/_lnk" 2>/dev/null
fi

export EDITOR=nano
if (( $+commands[zeditor] )); then
  alias zed='zeditor'
  if [[ -n "$WAYLAND_DISPLAY" || -n "$DISPLAY" ]]; then
    export VISUAL='zeditor --wait'
  else
    export VISUAL=nano
  fi
else
  export VISUAL=nano
fi
export FZF_DEFAULT_OPTS='--color=16,header:13,info:5,pointer:3,marker:9,spinner:1,prompt:5,fg:7,hl:14,fg+:3,hl+:9 --inline-info --tiebreak=end,length --bind=shift-tab:toggle-down,tab:toggle-up'
export MANPAGER="sh -c 'col -bx | bat -l man -p'"
export MANROFFOPT='-c'

# Opciones interactivas cercanas a Fish.
setopt AUTO_CD
setopt AUTO_PUSHD
setopt PUSHD_IGNORE_DUPS
setopt PUSHD_SILENT
setopt INTERACTIVE_COMMENTS
setopt COMPLETE_IN_WORD
setopt ALWAYS_TO_END
setopt AUTO_MENU
setopt AUTO_LIST
setopt LIST_PACKED
setopt NO_BEEP

# Historial persistente y deduplicado.
HISTFILE="$HOME/.zsh_history"
HISTSIZE=50000
SAVEHIST=50000
setopt APPEND_HISTORY
setopt EXTENDED_HISTORY
setopt SHARE_HISTORY
setopt HIST_EXPIRE_DUPS_FIRST
setopt HIST_FIND_NO_DUPS
setopt HIST_IGNORE_ALL_DUPS
setopt HIST_IGNORE_SPACE
setopt HIST_REDUCE_BLANKS
setopt HIST_VERIFY

# Completar sin distinguir mayusculas, con menu visual navegable.
zmodload -i zsh/complist
zstyle ':completion:*' menu select
zstyle ':completion:*' matcher-list 'm:{a-zA-Z}={A-Za-z}' 'r:|[._-]=* r:|=*'
zstyle ':completion:*' list-colors "${(s.:.)LS_COLORS}"
zstyle ':completion:*' use-cache on
zstyle ':completion:*' cache-path "${XDG_CACHE_HOME:-$HOME/.cache}/zsh/completion"
zstyle ':completion:*' group-name ''
zstyle ':completion:*:*:*:*:descriptions' format '%F{blue}-- %d --%f'
zstyle ':completion:*:*:*:*:corrections' format '%F{yellow}!- %d (errors: %e) -!%f'
zstyle ':completion:*:messages' format ' %F{purple} -- %d --%f'
zstyle ':completion:*:warnings' format ' %F{red}-- no matches found --%f'
zstyle ':completion:*' verbose yes

_zsh_cache_dir="${XDG_CACHE_HOME:-$HOME/.cache}/zsh"
_zcompdump="$_zsh_cache_dir/zcompdump"
mkdir -p -- "$_zsh_cache_dir"
autoload -Uz compinit
setopt LOCAL_OPTIONS EXTENDED_GLOB
if [[ -n "$_zcompdump"(#qN.mh+20) ]]; then
  compinit -d "$_zcompdump"
  { zcompile "$_zcompdump" 2>/dev/null } &!
elif [[ -s "$_zcompdump" ]]; then
  compinit -C -d "$_zcompdump"
elif command mkdir -- "$_zcompdump.lock" 2>/dev/null; then
  compinit -d "$_zcompdump"
  command rmdir -- "$_zcompdump.lock" 2>/dev/null
else
  # Otra terminal esta creando el cache; esta sesion puede iniciar sin dump.
  compinit -D
fi
unset _zsh_cache_dir _zcompdump

# Edicion de linea, busqueda por prefijo y fzf.
if (( _zsh_has_tty )) && [[ -o zle ]]; then
  bindkey -e
  bindkey -M menuselect '^[[Z' reverse-menu-complete
  [[ -r /usr/share/fzf/completion.zsh ]] && source /usr/share/fzf/completion.zsh
  [[ -r /usr/share/fzf/key-bindings.zsh ]] && source /usr/share/fzf/key-bindings.zsh
  if (( $+widgets[fzf-cd-widget] )); then
    bindkey '^T' fzf-cd-widget
  fi

  if [[ -r /usr/share/zsh/plugins/zsh-autosuggestions/zsh-autosuggestions.zsh ]]; then
    ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE='fg=#969896'
    ZSH_AUTOSUGGEST_USE_ASYNC=1
    source /usr/share/zsh/plugins/zsh-autosuggestions/zsh-autosuggestions.zsh
  fi

  if [[ -r /usr/share/zsh/plugins/zsh-history-substring-search/zsh-history-substring-search.zsh ]]; then
    source /usr/share/zsh/plugins/zsh-history-substring-search/zsh-history-substring-search.zsh
    HISTORY_SUBSTRING_SEARCH_ENSURE_UNIQUE=1
    bindkey '^[[A' history-substring-search-up
    bindkey '^[[B' history-substring-search-down
    bindkey '^[OA' history-substring-search-up
    bindkey '^[OB' history-substring-search-down
  fi

  # Tecla Supr (Delete): elimina hacia adelante en lugar de escribir '~'
  bindkey '^[[3~' delete-char
  bindkey '^[[3;5~' kill-word
  [[ -n "${terminfo[kdch1]}" ]] && bindkey -- "${terminfo[kdch1]}" delete-char

  # Tecla Inicio (Home)
  bindkey '^[[H' beginning-of-line
  bindkey '^[OH' beginning-of-line
  bindkey '^[[1~' beginning-of-line
  bindkey '^[[7~' beginning-of-line
  [[ -n "${terminfo[khome]}" ]] && bindkey -- "${terminfo[khome]}" beginning-of-line

  # Tecla Fin (End): autocompleta la sugerencia fantasma (estilo Fish) o va al final
  end-or-autosuggest() {
    if (( $+widgets[autosuggest-accept] )) && [[ -n "$POSTDISPLAY" ]]; then
      CURSOR=$#BUFFER
      zle autosuggest-accept
    else
      zle end-of-line
    fi
  }
  zle -N end-or-autosuggest

  bindkey '^[[F' end-or-autosuggest
  bindkey '^[OF' end-or-autosuggest
  bindkey '^[[4~' end-or-autosuggest
  bindkey '^[[8~' end-or-autosuggest
  [[ -n "${terminfo[kend]}" ]] && bindkey -- "${terminfo[kend]}" end-or-autosuggest

  # Ctrl+Izquierda / Ctrl+Derecha para saltar palabras
  bindkey '^[[1;5D' backward-word
  bindkey '^[[1;5C' forward-word

  # Forma del cursor: barra vertical (beam) parpadeante en edición (estilo Fish)
  _zsh_set_cursor() {
    if [[ $KEYMAP == vicmd ]]; then
      print -n '\e[2 q'
    else
      print -n '\e[5 q'
    fi
  }
  zle -N zle-keymap-select _zsh_set_cursor
  zle -N zle-line-init _zsh_set_cursor

  # Restaurar cursor barra en cada nuevo prompt
  print -n '\e[5 q'
  precmd_functions+=(_zsh_precmd_cursor)
  _zsh_precmd_cursor() { print -n '\e[5 q'; }

  # Título de pestaña/ventana en Kitty con prefijo del host (sin interferir con paneles de Herdr).
  if [[ "${TERM:-}" == "xterm-kitty" && -z "${HC_TERMINAL_ID:-}" ]]; then
    if [[ " ${KITTY_SHELL_INTEGRATION:-} " != *" no-title "* ]]; then
      KITTY_SHELL_INTEGRATION="${KITTY_SHELL_INTEGRATION:+$KITTY_SHELL_INTEGRATION }no-title"
    fi
    _zsh_kitty_precmd_title() {
      builtin print -rn -- $'\e]2;'"${_zsh_host_label}: ${(%):-%(4~|…/%3~|%~)}"$'\a'
    }
    _zsh_kitty_preexec_title() {
      builtin print -rn -- $'\e]2;'"${_zsh_host_label}: ${(V)1}"$'\a'
    }
    precmd_functions+=(_zsh_kitty_precmd_title)
    preexec_functions+=(_zsh_kitty_preexec_title)
  fi
fi

# Integraciones opcionales.
(( $+commands[direnv] )) && eval "$(direnv hook zsh)"

# Funciones de uso cotidiano.
reload() {
  exec zsh
}

backup() {
  if (( $# != 1 )); then
    print -u2 'uso: backup ARCHIVO'
    return 2
  fi
  cp -- "$1" "$1.bak"
}

history() {
  builtin fc -li 1 "$@" | sort
}

ripp() {
  local length="${1:-100}"
  expac --timefmt='%Y-%m-%d %T' '%l\t%n' | sort | tail -n "$length" | nl
}

gl() {
  git log --graph --color=always \
    --format='%C(auto)%h%d %s %C(black)%C(bold)%cr' "$@" |
    fzf --ansi --no-sort --reverse --tiebreak=index --toggle-sort='`' \
      --bind="ctrl-m:execute:echo '{}' | grep -o '[a-f0-9]\\{7\\}' | head -1 | xargs -I % sh -c 'git show --color=always % | less -R'"
}

ex() {
  if (( $# != 1 )) || [[ ! -f "$1" ]]; then
    print -u2 -- "'${1:-}' no es un archivo valido"
    return 1
  fi

  case "$1" in
    (*.tar.bz2|*.tbz2) tar xjf -- "$1" ;;
    (*.tar.gz|*.tgz)   tar xzf -- "$1" ;;
    (*.tar.xz|*.tar.zst|*.tar) tar xf -- "$1" ;;
    (*.bz2)            bunzip2 -- "$1" ;;
    (*.rar)            unrar x -- "$1" ;;
    (*.gz)             gunzip -- "$1" ;;
    (*.zip)            unzip -- "$1" ;;
    (*.Z)              uncompress -- "$1" ;;
    (*.7z)             7z x -- "$1" ;;
    (*.deb)            ar x -- "$1" ;;
    (*) print -u2 -- "'$1' no se puede extraer con ex"; return 1 ;;
  esac
}

less() {
  command less -R "$@"
}

cd() {
  builtin cd "$@" && ls
}

depends() {
  if (( $# != 1 )); then
    print -u2 'uso: depends PAQUETE'
    return 2
  fi
  sudo pacman -Sii -- "$1" |
    sed -n '/^Required By/{s/^Required By[[:space:]]*:[[:space:]]*//; s/  */\n/g; p;}'
}

cleanup() {
  local orphan_output
  if ! orphan_output=$(pacman -Qtdq 2>/dev/null) || [[ -z "$orphan_output" ]]; then
    print 'No hay paquetes huerfanos.'
    return 0
  fi
  local -a orphans
  orphans=("${(@f)orphan_output}")
  sudo pacman -Rns -- "${orphans[@]}"
}

clean() {
  clear
  if (( $+commands[sparklines] && $+commands[lolcat] )); then
    seq 1 "$(tput cols)" | sort -R | sparklines | lolcat
  fi
}

mist() {
  local model=authormist
  [[ "${1:-}" == es ]] && model=authormist-es
  ollama run "$model"
}

if (( $+commands[tree] )); then
  l1()  { tree --dirsfirst -ChFL 1 "$@"; }
  l2()  { tree --dirsfirst -ChFL 2 "$@"; }
  l3()  { tree --dirsfirst -ChFL 3 "$@"; }
  ll1() { tree --dirsfirst -ChFupDaL 1 "$@"; }
  ll2() { tree --dirsfirst -ChFupDaL 2 "$@"; }
  ll3() { tree --dirsfirst -ChFupDaL 3 "$@"; }
fi

# Listados y navegacion.
alias ls='ls --color=auto --hyperlink=auto'
alias la='ls -a'
alias ll='ls -alFh'
alias l='ls'
alias 'l.'="ls -A | egrep '^\\.'"
alias listdir='ls -d -- */ > list'
alias cd..='cd ..'
alias pdw='pwd'

if (( $+commands[eza] )); then
  alias ls='eza --hyperlink=auto'
  alias xls='eza -a --icons --color=always --hyperlink=auto --group-directories-first'
  alias xll='eza -lag --icons --color=always --hyperlink=auto --group-directories-first --octal-permissions'
fi

if (( $+commands[bat] )); then
  alias cat='bat --paging=never'
fi

# Pacman y actualizaciones.
alias sps='sudo pacman -S'
alias spr='sudo pacman -R'
alias sprs='sudo pacman -Rs'
alias sprdd='sudo pacman -Rdd'
alias spqo='sudo pacman -Qo'
alias spsii='sudo pacman -Sii'
alias update='sudo pacman -Syyu'
alias upd='sudo pacman -Syu'
alias u='sudo pacman -Syyu'
alias udpate='sudo pacman -Syyu'
alias upate='sudo pacman -Syyu'
alias updte='sudo pacman -Syyu'
alias updqte='sudo pacman -Syyu'
alias pksyua='paru -Syu --noconfirm'
alias upall='paru -Syu --noconfirm'
alias upa='paru -Syu --noconfirm'
alias upqll='paru -Syu --noconfirm'
alias upal='paru -Syu --noconfirm'
alias unlock='sudo rm /var/lib/pacman/db.lck'
alias rmpacmanlock='sudo rm /var/lib/pacman/db.lck'
alias pamac-unlock='sudo rm /var/tmp/pamac/dbs/db.lock'
alias paruskip='paru -S --mflags --skipinteg'
alias yayskip='yay -S --mflags --skipinteg'
alias trizenskip='trizen -S --mflags --skipinteg'
alias rip="expac --timefmt='%Y-%m-%d %T' '%l\\t%n %v' | sort | tail -200 | nl"
alias riplong="expac --timefmt='%Y-%m-%d %T' '%l\\t%n %v' | sort | tail -3000 | nl"
alias list='sudo pacman -Qqe'
alias listt='sudo pacman -Qqet'
alias listaur='sudo pacman -Qqem'
alias big="expac -H M '%m\\t%n' | sort -h | nl"

# VPN Fortinet UdG (openfortivpn lee /etc/openfortivpn/config; página [[VPN Fortinet UdG]] en Logseq).
alias vpn-udg='sudo systemd-run --unit=vpn-udg --collect openfortivpn'
alias vpn-udg-off='sudo systemctl stop vpn-udg'
alias vpn-udg-status='systemctl status vpn-udg --no-pager; ip -brief addr show ppp0 2>/dev/null || echo "sin ppp0"'
# VPN UdeG de sinope (script /usr/local/bin/udg-vpn; sin límite de tiempo desde 18-oct; apagar con vpn-sinope-off). Ej.: vpn-sinope "revisar oficina"
vpn-sinope() { ssh -t sinope sudo udg-vpn up "${(qq)${*:-sin motivo}}"; }
alias vpn-sinope-off='ssh sinope sudo udg-vpn down'
alias vpn-sinope-status='ssh sinope udg-vpn status'

# Audio del sistema a la TV LG de la sala por AirPlay, sin pantalla (doubletake -no-video; servicio de usuario tv-audio, solo casa).
# Retraso ~2 s: bien para música, no para video. La TV debe estar encendida.
tv-audio() {
  pactl get-default-sink > "${XDG_RUNTIME_DIR:-/tmp}/tv-audio.prev" 2>/dev/null
  systemctl --user reset-failed tv-audio 2>/dev/null
  systemctl --user start tv-audio || return
  local i; for i in {1..50}; do pactl list short sinks | grep -q $'\tdoubletake\t' && break; sleep 0.5; done
  pactl set-default-sink doubletake && echo "Audio → TV (doubletake). Apagar: tv-audio-off" &&
    notify-send -i video-display "Audio enviado a la TV de la sala" "AirPlay, retraso ~2 s. Para volver: tv-audio-off"
}
tv-audio-off() {
  local prev; prev=$(cat "${XDG_RUNTIME_DIR:-/tmp}/tv-audio.prev" 2>/dev/null)
  [[ -n $prev && $prev != doubletake ]] && pactl set-default-sink "$prev"
  systemctl --user stop tv-audio && echo "Audio de vuelta en ${prev:-la salida por defecto}" &&
    notify-send -i video-display "Audio de vuelta en este equipo" "Terminó el envío a la TV de la sala"
}

# Cuentas de Claude Code (rotables con `claude-cuenta usar <personal|udg1|udg2>`).
# CLAUDE.md, settings, skills, hooks y plugins se comparten por symlink; mcpServers con `claude-cuenta sync-mcp`.
# openusage las reporta al hub de sinope con openusage-cuenta@claude_udgN.service.
alias claude_personal='CLAUDE_CUENTA=personal claude'
alias claude_udg1='CLAUDE_CUENTA=udg1 claude'
alias claude_udg2='CLAUDE_CUENTA=udg2 claude'

# Antigravity CLI (agy): añadir --dangerously-skip-permissions automáticamente
# tanto al iniciar en interactivo como cuando herdr CLI restaura sesiones (`agy --conversation <id>`).
agy() {
  case "${1:-}" in
    -h|--help|-v|--version|acp|agent|agents|changelog|help|install|mcp|mic-serve|models|plugin|plugins|remote-control|update)
      command agy "$@"
      ;;
    *)
      if (( ${@[(I)--dangerously-skip-permissions]} )); then
        command agy "$@"
      else
        command agy --dangerously-skip-permissions "$@"
      fi
      ;;
  esac
}

# Salida legible y diagnostico.
alias grep='grep --color=auto'
alias egrep='egrep --color=auto'
alias fgrep='fgrep --color=auto'
alias ip='ip -color'
alias df='df -h'
alias free='free -mt'
alias wget='wget -c'
alias psa='ps auxf'
alias psgrep='ps aux | grep -v grep | grep -i -e VSZ -e'
alias userlist="cut -d: -f1 /etc/passwd | sort"
alias whichvga='/usr/local/bin/edu-which-vga'
alias hw='hwinfo --short'
alias ff='fastfetch'
alias neo='neofetch'
alias audio="pactl info | grep 'Server Name'"
alias microcode='grep . /sys/devices/system/cpu/vulnerabilities/*'
alias howold='sudo lshw | grep -B 3 -A 8 BIOS'
alias cpu='cpuid -i | grep uarch | head -n 1'
alias jctl='journalctl -p 3 -xb'
alias sysfailed='systemctl list-units --failed'
alias kernel='ls /usr/lib/modules'
alias kernels='ls /usr/lib/modules'
alias xd='ls /usr/share/xsessions'
alias xdw='ls /usr/share/wayland-sessions'

# Sistema y mantenimiento.
alias give-me-azerty-be='sudo localectl set-x11-keymap be'
alias give-me-qwerty-us='sudo localectl set-x11-keymap us'
alias setlocale='sudo localectl set-locale LANG=en_US.UTF-8'
alias setlocales='sudo localectl set-x11-keymap be && sudo localectl set-locale LANG=en_US.UTF-8'
alias merge='xrdb -merge ~/.Xresources'
alias update-grub='sudo grub-mkconfig -o /boot/grub/grub.cfg'
alias grub-update='sudo grub-mkconfig -o /boot/grub/grub.cfg'
alias install-grub-efi='sudo grub-install --target=x86_64-efi --efi-directory=/boot/efi --bootloader-id=ArcoLinux'
alias update-fc='sudo fc-cache -fv'
alias rmlogoutlock='sudo rm /tmp/arcologout.lock'
alias mirror='sudo reflector -f 30 -l 30 --number 10 --verbose --save /etc/pacman.d/mirrorlist'
alias mirrord='sudo reflector --latest 30 --number 10 --sort delay --save /etc/pacman.d/mirrorlist'
alias mirrors='sudo reflector --latest 30 --number 10 --sort score --save /etc/pacman.d/mirrorlist'
alias mirrora='sudo reflector --latest 30 --number 10 --sort age --save /etc/pacman.d/mirrorlist'
alias mirrorx='sudo reflector --age 6 --latest 20 --fastest 20 --threads 5 --sort rate --protocol https --save /etc/pacman.d/mirrorlist'
alias mirrorxx='sudo reflector --age 6 --latest 20 --fastest 20 --threads 20 --sort rate --protocol https --save /etc/pacman.d/mirrorlist'
alias ram='rate-mirrors --allow-root --disable-comments arch | sudo tee /etc/pacman.d/mirrorlist'
alias rams='rate-mirrors --allow-root --disable-comments --protocol https arch | sudo tee /etc/pacman.d/mirrorlist'
alias start-vmware='sudo systemctl enable --now vmtoolsd.service'
alias vmware-start='sudo systemctl enable --now vmtoolsd.service'
alias sv='sudo systemctl enable --now vmtoolsd.service'
alias unhblock='hblock -S none -D none'
alias probe='sudo edu-probe'
alias ssn='sudo shutdown now'
alias sr='reboot'
alias kc='killall conky'
alias kp='killall polybar'
alias kpi='killall picom'

# Gestores de sesion; conservados por paridad con Fish.
alias tolightdm='sudo pacman -S lightdm lightdm-gtk-greeter lightdm-gtk-greeter-settings --noconfirm --needed; sudo systemctl enable lightdm.service -f; echo "LightDM esta activo; reinicia cuando corresponda."'
alias tosddm='sudo pacman -S sddm --noconfirm --needed; sudo systemctl enable sddm.service -f; echo "SDDM esta activo; reinicia cuando corresponda."'
alias toly='sudo pacman -S ly --noconfirm --needed; sudo systemctl enable ly.service -f; echo "Ly esta activo; reinicia cuando corresponda."'
alias togdm='sudo pacman -S gdm --noconfirm --needed; sudo systemctl enable gdm.service -f; echo "GDM esta activo; reinicia cuando corresponda."'
alias tolxdm='sudo pacman -S lxdm --noconfirm --needed; sudo systemctl enable lxdm.service -f; echo "LXDM esta activo; reinicia cuando corresponda."'
alias toemptty='sudo pacman -S emptty --noconfirm --needed; sudo systemctl enable emptty.service -f; echo "emptty esta activo; reinicia cuando corresponda."'

# Cambio de shell. No se ejecuta automaticamente.
alias tobash='sudo chsh "$USER" -s /bin/bash && echo "Listo. Cierra la sesion."'
alias tozsh='sudo chsh "$USER" -s /bin/zsh && echo "Listo. Cierra la sesion."'
alias tofish='sudo chsh "$USER" -s /bin/fish && echo "Listo. Cierra la sesion."'

# Multimedia.
alias yta-aac='yt-dlp --extract-audio --audio-format aac'
alias yta-best='yt-dlp --extract-audio --audio-format best'
alias yta-flac='yt-dlp --extract-audio --audio-format flac'
alias yta-mp3='yt-dlp --extract-audio --audio-format mp3'
alias ytv-best="yt-dlp -f 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio' --merge-output-format mp4"

# Edicion de configuracion.
alias nlxdm='sudo $EDITOR /etc/lxdm/lxdm.conf'
alias nlightdm='sudo $EDITOR /etc/lightdm/lightdm.conf'
alias npacman='sudo $EDITOR /etc/pacman.conf'
alias ngrub='sudo $EDITOR /etc/default/grub'
alias nconfgrub='sudo $EDITOR /boot/grub/grub.cfg'
alias nmakepkg='sudo $EDITOR /etc/makepkg.conf'
alias nmkinitcpio='sudo $EDITOR /etc/mkinitcpio.conf'
alias nmirrorlist='sudo $EDITOR /etc/pacman.d/mirrorlist'
alias nchaoticmirrorlist='sudo $EDITOR /etc/pacman.d/chaotic-mirrorlist'
alias nsddm='sudo $EDITOR /etc/sddm.conf'
alias nsddmk='sudo $EDITOR /etc/sddm.conf.d/kde_settings.conf'
alias nsddmd='sudo $EDITOR /usr/lib/sddm/sddm.conf.d/default.conf'
alias nfstab='sudo $EDITOR /etc/fstab'
alias nnsswitch='sudo $EDITOR /etc/nsswitch.conf'
alias nsamba='sudo $EDITOR /etc/samba/smb.conf'
alias ngnupgconf='sudo $EDITOR /etc/pacman.d/gnupg/gpg.conf'
alias nhosts='sudo $EDITOR /etc/hosts'
alias nhostname='sudo $EDITOR /etc/hostname'
alias nresolv='sudo $EDITOR /etc/resolv.conf'
alias nb='$EDITOR ~/.bashrc'
alias nz='$EDITOR ~/.zshrc'
alias nf='$EDITOR ~/.config/fish/config.fish'
alias nneofetch='$EDITOR ~/.config/neofetch/config.conf'
alias nfastfetch='$EDITOR ~/.config/fastfetch/config.jsonc'
alias nplymouth='sudo $EDITOR /etc/plymouth/plymouthd.conf'
alias nvconsole='sudo $EDITOR /etc/vconsole.conf'
alias nenvironment='sudo $EDITOR /etc/environment'
alias nloader='sudo $EDITOR /boot/efi/loader/loader.conf'
alias nrefind='sudo $EDITOR /boot/refind_linux.conf'
alias nalacritty='$EDITOR ~/.config/alacritty/alacritty.toml'
alias nemptty='sudo $EDITOR /etc/emptty/conf'
alias nkitty='$EDITOR ~/.config/kitty/kitty.conf'
alias npicom='$EDITOR ~/.config/arco-chadwm/picom/picom.conf'

# Logs y GPG.
alias lcalamares='bat /var/log/Calamares.log'
alias lpacman='bat /var/log/pacman.log'
alias lxorg='bat /var/log/Xorg.0.log'
alias lxorgo='bat /var/log/Xorg.0.log.old'
if (( $+commands[zeditor] )); then
  alias scal='zeditor /var/log/Calamares.log'
  alias spac='zeditor /etc/pacman.conf'
else
  alias scal='subl /var/log/Calamares.log'
  alias spac='subl /etc/pacman.conf'
fi
alias rvariety='edu-remove-variety'
alias rkmix='edu-remove-kmix'
alias rconky='edu-remove-conky'
alias gpg-check='gpg2 --keyserver-options auto-key-retrieve --verify'
alias fix-gpg-check='gpg2 --keyserver-options auto-key-retrieve --verify'
alias gpg-retrieve='gpg2 --keyserver-options auto-key-retrieve --receive-keys'
alias fix-gpg-retrieve='gpg2 --keyserver-options auto-key-retrieve --receive-keys'
alias fix-keyserver='[[ -d ~/.gnupg ]] || mkdir ~/.gnupg; cp /etc/pacman.d/gnupg/gpg.conf ~/.gnupg/; echo listo'
alias fix-permissions='sudo chown -R "$USER:$USER" ~/.config ~/.local'
alias keyfix='/usr/local/bin/edu-fix-pacman-databases-and-keys'
alias key-fix='/usr/local/bin/edu-fix-pacman-databases-and-keys'
alias keys-fix='/usr/local/bin/edu-fix-pacman-databases-and-keys'
alias fixkey='/usr/local/bin/edu-fix-pacman-databases-and-keys'
alias fixkeys='/usr/local/bin/edu-fix-pacman-databases-and-keys'
alias fix-key='/usr/local/bin/edu-fix-pacman-databases-and-keys'
alias fix-keys='/usr/local/bin/edu-fix-pacman-databases-and-keys'
alias fix-pacman-conf='/usr/local/bin/edu-fix-pacman-conf'
alias fix-pacman-keyserver='/usr/local/bin/edu-fix-pacman-gpg-conf'
alias fix-archlinux-mirrors='/usr/local/bin/edu-fix-archlinux-servers'

# Git y utilidades locales.
alias rmgitcache='rm -r ~/.cache/git'
alias grh='git reset --hard'
alias undopush='git push -f origin HEAD^:master'
alias rg='rg --sort path'
alias cls='clean'
alias c='clear'
# herdr corriendo en sinope (usuario sinope; «sinope» a secas entra como root). Ej.: hsin --session microcred
alias hsin='herdr --remote sinope@sinope'

# Quarto (con tema Matugen) y Plannotator
qprev()   { quarto preview "$1" --to html -M theme:matugen "${@:2}"; }
qhtml()   { quarto render "$1" --to html -M theme:matugen --embed-resources "${@:2}"; }
qslides() { quarto render "$1" --to revealjs -M theme:matugen --embed-resources "${@:2}"; }
qdocx()   { quarto render "$1" --to docx "${@:2}"; }
qpdf()    { quarto render "$1" --to pdf "${@:2}"; }
alias pna='plannotator annotate'

# No se migran cb/cz/cf: sobrescribirian archivos que ahora gestiona lnk.

# Prompt del shell: Powerlevel10k (con fallback a Starship o prompt nativo con host).
if [[ -r /usr/share/zsh-theme-powerlevel10k/powerlevel10k.zsh-theme ]]; then
  source /usr/share/zsh-theme-powerlevel10k/powerlevel10k.zsh-theme
  [[ -r "$HOME/.p10k.zsh" ]] && source "$HOME/.p10k.zsh"
elif (( $+commands[starship] )); then
  eval "$(starship init zsh)"
else
  PROMPT="%B%F{cyan}%~%f%b"$'\n'"%B%F{${_zsh_host_fg}}${_zsh_host_label//\%/%%}%b%f %(?.%F{76}.%F{196})❯%f "
fi

# Debe cargarse al final para poder resaltar todos los widgets anteriores.
if (( _zsh_has_tty )) && [[ -o zle ]] && [[ -r /usr/share/zsh/plugins/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh ]]; then
  source /usr/share/zsh/plugins/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh
  ZSH_HIGHLIGHT_STYLES[command]='fg=#0782DE'
  ZSH_HIGHLIGHT_STYLES[unknown-token]='fg=#fb4934'
  ZSH_HIGHLIGHT_STYLES[single-quoted-argument]='fg=#b8bb26'
  ZSH_HIGHLIGHT_STYLES[double-quoted-argument]='fg=#b8bb26'
  ZSH_HIGHLIGHT_STYLES[comment]='fg=#f0c674'
fi

unset _zsh_has_tty

# pi con Hermes de sinope como modelo (túnel hermes-api-tunnel.service, proveedor «hermes» en ~/.pi/agent/models.json; 2026-10-21)
alias pi-hermes='pi --provider hermes --model hermes-agent --no-tools --no-context-files --system-prompt "Te están usando desde pi en casa-cachyos. Tus herramientas se ejecutan en sinope, no en este equipo; para tocar casa usa SSH si hace falta."'

# >>> agent-resume >>>
# Agent resume (herdr-agent-resume): a restored Herdr terminal starts its agent again.
# Set AGENT_RESUME_AUTO=0 to pause it; `install.py --no-auto` removes these lines.
if [[ -o interactive && -n "$HC_TERMINAL_ID" ]]; then
    __agent_resume() {
        add-zsh-hook -d precmd __agent_resume
        unfunction __agent_resume
        if [[ "$AGENT_RESUME_AUTO" != 0 && -f "$HOME/.config/herdr-app/mods/agent-resume/agent_resume.py" ]]; then
            command python3 "$HOME/.config/herdr-app/mods/agent-resume/agent_resume.py" here || command python3 "$HOME/.config/herdr-app/mods/agent-resume/agent_resume.py" after $?
        fi
    }
    autoload -Uz add-zsh-hook && add-zsh-hook precmd __agent_resume
fi
# <<< agent-resume <<<

