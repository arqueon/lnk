#!/usr/bin/env python3
"""
sync-homelab-services.py
Sincroniza los servicios de Sinope y NAS-BTB desde Uptime Kuma y Cloudflare Tunnel.
Genera catálogos TSV y JSON estructurados para los lanzadores de Niri / Fuzzel.
"""

import os
import sys
import re
import json
import subprocess
from pathlib import Path

# Directorios de destino
NIRI_DIR = Path.home() / ".config" / "niri"
LNK_NIRI_DIR = Path.home() / ".config" / "lnk" / ".config" / "niri"

DATA_DIR = NIRI_DIR / "data"
LNK_DATA_DIR = LNK_NIRI_DIR / "data"

DATA_DIR.mkdir(parents=True, exist_ok=True)
LNK_DATA_DIR.mkdir(parents=True, exist_ok=True)

# Mapeo de metadatos conocidos, alias, categorías e iconos
SERVICE_METADATA = {
    # Hindsight (memoria de agentes en Sinope, solo tailnet): la UI es la entrada principal; la API/MCP lleva los 3 bancos.
    '100.107.89.3:19999': {'name': 'Hindsight · UI', 'category': 'Memoria', 'desc': 'Memoria de agentes: búsqueda y bancos arq-infra, arq-udgplus, arq-agentes', 'icon': '\U000f0453', 'server': 'sinope', 'order': 10, 'url': 'http://100.107.89.3:19999/'},
    '100.107.89.3:18888': {'name': 'Hindsight · API/MCP', 'category': 'Memoria', 'desc': 'API y MCP por banco (/mcp/<banco>/, con clave de tenant)', 'icon': '\U000f048b', 'server': 'sinope', 'order': 10, 'url': 'http://100.107.89.3:18888/docs'},
    # Trilium Next (notas personales y académicas), tras Cloudflare Access; los clientes nativos sincronizan por Tailscale (:37840).
    'trilium.arqueonautis.org': {'name': 'Trilium', 'category': 'Productividad', 'desc': 'Notas personales y académicas (Access; nativos por Tailscale :37840)', 'icon': '\U000f09fb', 'server': 'sinope', 'order': 13},
    # Sinope - Productividad & Colaboración
    "nextcloud.arqueonautis.org": {
        "name": "Nextcloud",
        "category": "Productividad",
        "desc": "Archivos, sincronización y oficina",
        "icon": "󰒋",
        "server": "sinope",
        "order": 10
    },
    "muros.arqueonautis.org": {
        "name": "Digipad",
        "category": "Docencia",
        "desc": "Muros y pizarras colaborativas",
        "icon": "󰽉",
        "server": "sinope",
        "order": 12
    },
    "tasks.arqueonautis.org": {
        "name": "Vikunja Tasks",
        "category": "Productividad",
        "desc": "Gestión de tareas y proyectos",
        "icon": "󰊢",
        "server": "sinope",
        "order": 15
    },
    "mealie.arqueonautis.org": {
        "name": "Mealie",
        "category": "Hogar",
        "desc": "Gestión de recetas y planificador de menú",
        "icon": "󰄛",
        "server": "sinope",
        "order": 20
    },
    "linkwarden.arqueonautis.org": {
        "name": "Linkwarden",
        "category": "Productividad",
        "desc": "Archivo y guardado de enlaces web",
        "icon": "󰌹",
        "server": "sinope",
        "order": 25
    },
    "wallabag.arqueonautis.org": {
        "name": "Wallabag",
        "category": "Productividad",
        "desc": "Lectura diferida (read-it-later)",
        "icon": "󰈙",
        "server": "sinope",
        "order": 28
    },
    "miniflux.arqueonautis.org": {
        "name": "Miniflux",
        "category": "Productividad",
        "desc": "Lector RSS minimalista",
        "icon": "󰑈",
        "server": "sinope",
        "order": 30
    },
    "pdf.arqueonautis.org": {
        "name": "BentoPDF",
        "category": "Utilidades",
        "desc": "Herramientas de manipulación de PDF",
        "icon": "󰈦",
        "server": "sinope",
        "order": 32
    },
    # Particify: desde 2026-10-14 una sola instancia en nas-btb que responde con los dos dominios.
    "particify.arqueonautis.org": {
        "name": "Particify (arqueonautis)",
        "category": "Docencia",
        "desc": "Participación en clases; misma instancia que vivo.barbiestesteadoras.org",
        "icon": "󰙴",
        "server": "nas-btb",
        "order": 27,
        "url": "https://particify.arqueonautis.org/"
    },
    # Instancia única en nas-btb desde 2026-10-27; claper.barbiestesteadoras.org y claper.abdelvidrio.org redirigen aquí.
    "claper.arqueonautis.org": {
        "name": "Claper",
        "category": "Docencia",
        "desc": "Presentaciones interactivas (también claper.barbiestesteadoras.org)",
        "icon": "󰍡",
        "server": "nas-btb",
        "order": 38
    },
    "moodle-dev.arqueonautis.org": {
        "name": "Moodle Dev",
        "category": "Docencia",
        "desc": "Entorno de desarrollo de microcursos",
        "icon": "󰏤",
        "server": "sinope",
        "order": 40
    },
    "100.107.89.3:8132": {
        "name": "Atlas de contenidos",
        "category": "Docencia",
        "desc": "Inventario editorial y relaciones de IA y Aprendizaje",
        "icon": "󰊫",
        "server": "sinope",
        "order": 41,
        "url": "http://100.107.89.3:8132/?status=publicada&view=table&row=section&col=categories&sort=title"
    },
    "actual.arqueonautis.org": {
        "name": "Actual Budget",
        "category": "Finanzas",
        "desc": "Presupuesto personal basado en sobres",
        "icon": "󰄲",
        "server": "sinope",
        "order": 42
    },
    "ha.arqueonautis.org": {
        "name": "Home Assistant",
        "category": "Hogar",
        "desc": "Automatización y control del hogar",
        "icon": "󰟀",
        "server": "sinope",
        "order": 45
    },

    # Sinope - Media & Streaming
    "jellyfin.arqueonautis.org": {
        "name": "Jellyfin",
        "category": "Media",
        "desc": "Servidor de cine y series",
        "icon": "󰕼",
        "server": "sinope",
        "order": 50
    },
    "immich.arqueonautis.org": {
        "name": "Immich",
        "category": "Media",
        "desc": "Gestor y galería fotográfica",
        "icon": "󰵂",
        "server": "sinope",
        "order": 52
    },
    "libros.arqueonautis.org": {
        "name": "Calibre-Web",
        "category": "Media",
        "desc": "Biblioteca de libros de Gerardo (Calibre)",
        "icon": "󰋼",
        "server": "sinope",
        "order": 55
    },
    "navidrome.arqueonautis.org": {
        "name": "Navidrome",
        "category": "Media",
        "desc": "Servidor de streaming de música",
        "icon": "󰋋",
        "server": "sinope",
        "order": 54
    },
    "scryer.arqueonautis.org": {
        "name": "Scryer",
        "category": "Media",
        "desc": "Películas, series, anime y solicitudes (prueba: sustituye Seerr/Sonarr/Radarr)",
        "icon": "󰄛",
        "server": "sinope",
        "order": 55
    },
    "seerr.arqueonautis.org": {
        "name": "Seerr (Overseerr)",
        "category": "Media",
        "desc": "Solicitudes y descubrimiento multimedia",
        "icon": "󰄛",
        "server": "sinope",
        "order": 56
    },
    "foreseerr.arqueonautis.org": {
        "name": "Foreseerr",
        "category": "Media",
        "desc": "Descubrimiento multimedia alternativo",
        "icon": "󰄛",
        "server": "sinope",
        "order": 57
    },
    "sonarr.arqueonautis.org": {
        "name": "Sonarr",
        "category": "Media Arr",
        "desc": "Gestión automática de series",
        "icon": "󰚗",
        "server": "sinope",
        "order": 60
    },
    "radarr.arqueonautis.org": {
        "name": "Radarr",
        "category": "Media Arr",
        "desc": "Gestión automática de películas",
        "icon": "󰚗",
        "server": "sinope",
        "order": 62
    },
    "lidarr.arqueonautis.org": {
        "name": "Lidarr",
        "category": "Media Arr",
        "desc": "Gestión automática de música",
        "icon": "󰚗",
        "server": "nas-btb",
        "order": 64
    },
    "bazarr.arqueonautis.org": {
        "name": "Bazarr",
        "category": "Media Arr",
        "desc": "Gestión de subtítulos",
        "icon": "󰚗",
        "server": "sinope",
        "order": 66
    },
    "profilarr.arqueonautis.org": {
        "name": "Profilarr",
        "category": "Media Arr",
        "desc": "Sincronización de perfiles TRaSH",
        "icon": "󰚗",
        "server": "sinope",
        "order": 68
    },
    "sinope.tailf70cf8.ts.net:8282": {
        "name": "Decypharr",
        "url": "https://sinope.tailf70cf8.ts.net:8282/",
        "category": "Media Arr",
        "desc": "Gestor de colas y puente Debrid para *arr",
        "icon": "󰚗",
        "server": "sinope",
        "order": 69
    },
    "aurral.arqueonautis.org": {
        "name": "Aurral",
        "category": "Media",
        "desc": "Recomendaciones musicales Last.fm para Lidarr",
        "icon": "󰋋",
        "server": "nas-btb",
        "order": 72
    },
    # DroppedNeedle 3.1 en nas-btb (Custom App musica-arr, 2026-11-21): peticiones y biblioteca de música, sin Lidarr.
    "droppedneedle.arqueonautis.org": {
        "name": "DroppedNeedle",
        "category": "Media",
        "desc": "Peticiones y organización de la biblioteca de música (reemplazo de MusicSeerr)",
        "icon": "󰋋",
        "server": "nas-btb",
        "order": 73
    },
    "qbittorrent.arqueonautis.org": {
        "name": "qBittorrent Sinope",
        "category": "Descargas",
        "desc": "Cliente BitTorrent en Sinope",
        "icon": "󰒍",
        "server": "sinope",
        "order": 75
    },
    "sinope.tailf70cf8.ts.net:9090": {
        "name": "Weaver",
        "url": "https://sinope.tailf70cf8.ts.net:9090/",
        "category": "Descargas",
        "desc": "Cliente Usenet de Scryer (solo Tailscale; prueba: sustituye SABnzbd)",
        "icon": "󰇚",
        "server": "sinope",
        "order": 76
    },
    "sabnzbd.arqueonautis.org": {
        "name": "SABnzbd",
        "category": "Descargas",
        "desc": "Cliente de descargas Usenet",
        "icon": "󰇚",
        "server": "sinope",
        "order": 77
    },
    "slskd.arqueonautis.org": {
        "name": "slskd (Soulseek)",
        "category": "Descargas",
        "desc": "Cliente Soulseek P2P vía VPS",
        "icon": "󰇚",
        "server": "sinope",
        "order": 79
    },

    # Sinope - Infraestructura & Automatización
    "kuma.arqueonautis.org": {
        "name": "Uptime Kuma",
        "category": "Monitoreo",
        "desc": "Disponibilidad sintética del Homelab",
        "icon": "󱓞",
        "server": "sinope",
        "order": 80
    },
    "umami.arqueonautis.org": {
        "name": "Umami",
        "url": "https://umami.arqueonautis.org/",
        "category": "Monitoreo",
        "desc": "Visitas y descargas de los sitios web",
        "icon": "󰄨",
        "server": "nas-btb",
        "order": 81
    },
    "adguard.arqueonautis.org": {
        "name": "AdGuard Home",
        "category": "Infraestructura",
        "desc": "DNS filtrante y control de red",
        "icon": "󰒋",
        "server": "sinope",
        "order": 84
    },
    "vault.arqueonautis.org": {
        "name": "Vaultwarden (Arqueonautis)",
        "category": "Seguridad",
        "desc": "Gestor de contraseñas personal",
        "icon": "󰌋",
        "server": "sinope",
        "order": 86
    },
    "automation.arqueonautis.org": {
        "name": "n8n Sinope",
        "category": "Automatización",
        "desc": "Flujos y automatizaciones del servidor",
        "icon": "󰦨",
        "server": "sinope",
        "order": 88
    },
    "notify.arqueonautis.org": {
        "name": "ntfy Sinope",
        "category": "Monitoreo",
        "desc": "Servidor de notificaciones push",
        "icon": "󰂚",
        "server": "sinope",
        "order": 90
    },
    "changes.arqueonautis.org": {
        "name": "changedetection.io",
        "category": "Monitoreo",
        "desc": "Vigilancia de cambios en páginas web",
        "icon": "󰛐",
        "server": "sinope",
        "order": 92
    },
    "aio.arqueonautis.org": {
        "name": "Nextcloud AIO Panel",
        "category": "Infraestructura",
        "desc": "Panel de administración Nextcloud AIO",
        "icon": "󰒋",
        "server": "sinope",
        "order": 94
    },
    "hermes.arqueonautis.org": {
        "name": "Hermes Web",
        "category": "Agentes",
        "desc": "Interfaz web de Hermes Agent",
        "icon": "󰚩",
        "server": "sinope",
        "order": 98
    },
    "tablero.analisissustanciaspsicoactivas.org": {
        "name": "Tablero Sustancias",
        "category": "Docencia",
        "desc": "Tablero Shiny de análisis de sustancias",
        "icon": "󰆼",
        "server": "sinope",
        "order": 99
    },

    # NAS-BTB (Barbies Testeadoras)
    "barbiestesteadoras.org": {
        "name": "Barbies Testeadoras Web",
        "category": "Público",
        "desc": "Sitio web principal BTB",
        "icon": "󰖟",
        "server": "nas-btb",
        "order": 10
    },
    "hacker.barbiestesteadoras.org": {
        "name": "Barbie Hacker",
        "category": "Público",
        "desc": "Portal de divulgación y guías BTB",
        "icon": "󰖟",
        "server": "nas-btb",
        "order": 12
    },
    "grist.barbiestesteadoras.org": {
        "name": "Grist BTB",
        "category": "Productividad",
        "desc": "Bases de datos colaborativas y tablas",
        "icon": "󰆼",
        "server": "nas-btb",
        "order": 15
    },
    "nextcloud.barbiestesteadoras.org": {
        "name": "Nextcloud BTB",
        "category": "Productividad",
        "desc": "Archivos compartidos y trabajo en equipo",
        "icon": "󰒋",
        "server": "nas-btb",
        "order": 20
    },
    "collabora.barbiestesteadoras.org": {
        "name": "Collabora Online BTB",
        "category": "Productividad",
        "desc": "Edición ofimática en navegador",
        "icon": "󰈙",
        "server": "nas-btb",
        "order": 22
    },
    "ferdium.arqueonautis.org": {
        "name": "Ferdium Server",
        "url": "https://ferdium.arqueonautis.org/user/login",
        "category": "Mensajería",
        "desc": "Servidor de sincronización y panel de Ferdium en nas-btb",
        "icon": "󰒱",
        "server": "nas-btb",
        "order": 23
    },
    "easyappointments.arqueonautis.org": {
        "name": "Easy!Appointments",
        "category": "Productividad",
        "desc": "Gestión de citas y reservas en nas-btb",
        "icon": "󰊓",
        "server": "nas-btb",
        "order": 24
    },
    "cursos.barbiestesteadoras.org": {
        "name": "Moodle BTB",
        "category": "Docencia",
        "desc": "Plataforma de cursos y talleres",
        "icon": "󰏤",
        "server": "nas-btb",
        "order": 25
    },
    "vivo.barbiestesteadoras.org": {
        "name": "Particify BTB",
        "category": "Docencia",
        "desc": "Participación interactiva en vivo; misma instancia que particify.arqueonautis.org",
        "icon": "󰙴",
        "server": "nas-btb",
        "order": 28,
        "url": "https://vivo.barbiestesteadoras.org/"
    },
    "pdf.barbiestesteadoras.org": {
        "name": "BentoPDF BTB",
        "category": "Utilidades",
        "desc": "Herramientas de documentos PDF",
        "icon": "󰈦",
        "server": "nas-btb",
        "order": 30
    },
    "vault.barbiestesteadoras.org": {
        "name": "Vaultwarden BTB",
        "category": "Seguridad",
        "desc": "Gestor de contraseñas de organización",
        "icon": "󰌋",
        "server": "nas-btb",
        "order": 35
    },
    "automatizaciones.barbiestesteadoras.org": {
        "name": "n8n BTB",
        "category": "Automatización",
        "desc": "Automatizaciones e integraciones BTB",
        "icon": "󰦨",
        "server": "nas-btb",
        "order": 40
    },
    "notify.barbiestesteadoras.org": {
        "name": "ntfy BTB",
        "category": "Monitoreo",
        "desc": "Notificaciones centinela de NAS-BTB",
        "icon": "󰂚",
        "server": "nas-btb",
        "order": 42
    },
    "media.barbiestesteadoras.org": {
        "name": "Jellyfin BTB",
        "category": "Media",
        "desc": "Videoteca de medios de BTB",
        "icon": "󰕼",
        "server": "nas-btb",
        "order": 50
    },
    "fotos.barbiestesteadoras.org": {
        "name": "Immich BTB",
        "category": "Media",
        "desc": "Galería y respaldo de fotos BTB",
        "icon": "󰵂",
        "server": "nas-btb",
        "order": 52
    },
    "formularios.barbiestesteadoras.org": {
        "name": "Formularios BTB",
        "category": "Público",
        "desc": "Formularios de registro e ingreso",
        "icon": "󰕥",
        "server": "nas-btb",
        "order": 60
    },
    "finanzas.barbiestesteadoras.org": {
        "name": "Portal Financiero BTB",
        "category": "Finanzas",
        "desc": "Gestión financiera institucional",
        "icon": "󰄲",
        "server": "nas-btb",
        "order": 65
    },
    "transparencia.barbiestesteadoras.org": {
        "name": "Transparencia BTB",
        "category": "Público",
        "desc": "Información pública y rendición de cuentas",
        "icon": "󰖟",
        "server": "nas-btb",
        "order": 70
    },
    "docs.barbiestesteadoras.org": {
        "name": "Documentación BTB",
        "category": "Documentación",
        "desc": "Guías y base de conocimiento",
        "icon": "󰈙",
        "server": "nas-btb",
        "order": 72
    },
    "ficha.barbiestesteadoras.org": {
        "name": "Ficha BTB",
        "category": "Público",
        "desc": "Fichas técnicas y registro",
        "icon": "󰈙",
        "server": "nas-btb",
        "order": 74
    },
    "informes.barbiestesteadoras.org": {
        "name": "Informes BTB",
        "category": "Documentación",
        "desc": "Informes de actividades y resultados",
        "icon": "󰈙",
        "server": "nas-btb",
        "order": 76
    },
    "muestreo.barbiestesteadoras.org": {
        "name": "Muestreo BTB",
        "category": "Docencia",
        "desc": "Registro de muestras y análisis",
        "icon": "󰆼",
        "server": "nas-btb",
        "order": 78
    },
    "mail-ts.potenciacomun.org": {
        "name": "Stalwart · Correo",
        "url": "https://mail-ts.potenciacomun.org/admin/",
        "category": "Infraestructura",
        "desc": "Panel de administración de potenciacomun.org (Tailscale)",
        "icon": "󰇮",
        "server": "nas-btb",
        "order": 79
    },
    "100.95.27.14": {
        "name": "TrueNAS SCALE UI",
        "category": "Infraestructura",
        "desc": "Panel de administración TrueNAS (Tailscale)",
        "icon": "󰒋",
        "server": "nas-btb",
        "order": 80
    },
    "turn.barbiestesteadoras.org:3478": {
        "name": "TURN videollamadas",
        "url": "http://turn.barbiestesteadoras.org:3478",
        "category": "General",
        "desc": "TURN de Nextcloud Talk (coturn en anytype-vps)",
        "icon": "󰒋",
        "server": "nas-btb",
        "order": 82
    },
    "digipad.abdelvidrio.org": {
        "name": "Digipad (Abdel)",
        "category": "Docencia",
        "desc": "Muros y pizarras colaborativas de Abdel; migrado a nas-btb 12-sep-2026",
        "icon": "󰽉",
        "server": "nas-btb",
        "order": 46
    }
}


def query_uptime_kuma():
    """Consulta monitores activos en la base SQLite de Uptime Kuma en sinope."""
    cmd = [
        "ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=4", "sinope",
        "sqlite3 /home/sinope/uptime-kuma/data/kuma.db "
        "\"SELECT m.id, m.name, m.type, m.url, m.hostname, m.port, m.parent, p.name "
        "FROM monitor m LEFT JOIN monitor p ON m.parent = p.id WHERE m.active = 1;\""
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
        if res.returncode != 0:
            print(f"[WARN] Error al consultar Uptime Kuma: {res.stderr.strip()}", file=sys.stderr)
            return []
        monitors = []
        for line in res.stdout.strip().split("\n"):
            if not line.strip():
                continue
            parts = line.split("|")
            if len(parts) >= 8:
                mid, name, mtype, url, host, port, parent_id, parent_name = parts[:8]
                monitors.append({
                    "id": mid,
                    "name": name,
                    "type": mtype,
                    "url": url,
                    "host": host,
                    "port": port,
                    "parent_id": parent_id,
                    "parent_name": parent_name
                })
        return monitors
    except Exception as e:
        print(f"[WARN] Excepción al consultar Kuma: {e}", file=sys.stderr)
        return []


def query_cloudflared_ingress():
    """Consulta la configuración de túneles Cloudflare en Sinope para detectar servicios nuevos."""
    cmd = [
        "ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=4", "sinope",
        "cat /etc/cloudflared/config.yml 2>/dev/null || cat /home/sinope/.cloudflared/config.yml 2>/dev/null"
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
        if res.returncode != 0:
            return []
        hostnames = []
        for line in res.stdout.splitlines():
            line_str = line.strip()
            if line_str.startswith("- hostname:"):
                host = line_str.split(":", 1)[1].strip()
                if host and host not in hostnames:
                    hostnames.append(host)
        return hostnames
    except Exception as e:
        print(f"[WARN] Excepción al consultar Cloudflare tunnel: {e}", file=sys.stderr)
        return []


def build_catalogs():
    kuma_monitors = query_uptime_kuma()
    cf_hostnames = query_cloudflared_ingress()

    sinope_services = {}
    nasbtb_services = {}

    # 1. Procesar monitores de Kuma
    for m in kuma_monitors:
        # Filtrar monitores internos de tipo push o ping que no sean páginas web de usuario
        if m["type"] in ("push", "ping", "dns", "group"):
            continue
        
        raw_url = m["url"] or ""
        if not raw_url and m["host"] and m["port"]:
            raw_url = f"http://{m['host']}:{m['port']}"
        elif not raw_url and m["host"]:
            raw_url = f"http://{m['host']}"

        if not raw_url:
            continue

        # Normalizar URL para búsqueda en metadatos
        clean_host = raw_url.replace("https://", "").replace("http://", "").split("/")[0]

        # Determinar servidor
        is_btb = (
            "barbiestesteadoras" in raw_url or 
            m["parent_id"] == "55" or 
            m["parent_name"] == "NAS BTB" or
            "NAS BTB" in m["name"] or
            "100.95.27.14" in raw_url
        )
        server = "nas-btb" if is_btb else "sinope"

        meta = SERVICE_METADATA.get(clean_host, {})
        # El menú elegido en los metadatos prevalece sobre el grupo de Kuma.
        server = meta.get("server", server)
        
        # Limpieza de nombre si viene de Kuma (ej. "NAS BTB · Fotos Immich" -> "Immich")
        clean_name = meta.get("name")
        if not clean_name:
            clean_name = m["name"].replace("NAS BTB · ", "").strip()

        # Si la URL apunta a endpoints de salud (/alive, /health, /status.php, /api/server/ping), limpiar a la raíz del servicio
        user_url = raw_url
        if any(suffix in user_url for suffix in ["/alive", "/health", "/status.php", "/api/server/ping", "/v1/health", "/healthz", "/hosting/discovery"]):
            user_url = re.sub(r"/(alive|health|status\.php|api/server/ping|v1/health|healthz|hosting/discovery)$", "", user_url)
            if not user_url.endswith("/"):
                user_url += "/"

        entry = {
            "name": clean_name,
            "url": meta.get("url", user_url),
            "category": meta.get("category", "General"),
            "desc": meta.get("desc", m["name"]),
            "icon": meta.get("icon", "󰒋"),
            "order": meta.get("order", 100),
            "server": server
        }

        if server == "sinope":
            sinope_services[clean_host] = entry
        else:
            nasbtb_services[clean_host] = entry

    # 2. Agregar o actualizar con Cloudflare Tunnel Ingress (para servicios nuevos como Digipad)
    for host in cf_hostnames:
        if host in ("crm.arqueonautis.org", "barbies.arqueonautis.org", "hacker.arqueonautis.org", "formularios.arqueonautis.org") or host in MENU_SKIP:
            # Omitir alias obsoletos o redirigidos
            continue
        
        url = f"https://{host}"
        meta = SERVICE_METADATA.get(host, {})
        server = meta.get("server", "sinope" if "arqueonautis" in host or "analisis" in host else "nas-btb")
        
        target_dict = sinope_services if server == "sinope" else nasbtb_services

        if host not in target_dict:
            # Nuevo servicio detectado en Cloudflare!
            clean_name = meta.get("name", host.split(".")[0].capitalize())
            target_dict[host] = {
                "name": clean_name,
                "url": url,
                "category": meta.get("category", "Servicios"),
                "desc": meta.get("desc", f"Servicio en {host}"),
                "icon": meta.get("icon", "󰒋"),
                "order": meta.get("order", 90),
                "server": server
            }

    # 3. Incluir entradas manuales del diccionario que no estuvieran en Kuma ni CF
    for host, meta in SERVICE_METADATA.items():
        server = meta["server"]
        target_dict = sinope_services if server == "sinope" else nasbtb_services
        if host not in target_dict:
            url = meta.get("url") or (f"https://{host}/" if (":" in host or host.startswith("100.")) else f"https://{host}")
            target_dict[host] = {
                "name": meta["name"],
                "url": url,
                "category": meta["category"],
                "desc": meta["desc"],
                "icon": meta["icon"],
                "order": meta.get("order", 100),
                "server": server
            }

    # Ordenar por order y nombre
    sinope_list = sorted(sinope_services.values(), key=lambda x: (x["order"], x["name"].lower()))
    nasbtb_list = sorted(nasbtb_services.values(), key=lambda x: (x["order"], x["name"].lower()))

    return sinope_list, nasbtb_list


# ── Menú único (Mod+Ctrl+S, 2026-10-24) ─────────────────────────────────────────
# Categorías de primer nivel del menú; el host real y el estado viajan aparte.
MENU_SKIP = {
    "cleanuparr.arqueonautis.org",   # el ingress apunta a Calibre-Web (:8093); Cleanuparr ya no existe
    "btb.arqueonautis.org",          # alias que redirige a Grist BTB
    "www.barbiestesteadoras.org",    # alias del sitio BTB
}
MENU_EXTRA = {
    "sinope.tailf70cf8.ts.net:9696": {"name": "Prowlarr", "category": "Media Arr", "desc": "Indexadores para Scryer y los *arr (solo tailnet)", "icon": "󰍉", "server": "sinope", "order": 63, "url": "https://sinope.tailf70cf8.ts.net:9696/"},
    "formaciondocente.arqueonautis.org": {"name": "Formación Docente (Moodle)", "category": "Docencia", "desc": "Moodle de pruebas de Formación Docente", "icon": "󰑴", "server": "nas-btb", "order": 26},
    "digipad.barbiestesteadoras.org": {"name": "Digipad BTB", "category": "Docencia", "desc": "Muros colaborativos de BTB", "icon": "󰽉", "server": "nas-btb", "order": 47},
    "hermes-ximena.arqueonautis.org": {"name": "Hermes · Ximena", "category": "Agentes", "desc": "WebUI de Hermes de Ximena", "icon": "󰚩", "server": "sinope", "order": 99},
    "hermes-jc.arqueonautis.org": {"name": "Hermes · Juan Carlos", "category": "Agentes", "desc": "WebUI de Hermes de Juan Carlos", "icon": "󰚩", "server": "sinope", "order": 99},
}
SERVICE_METADATA.update({k: v for k, v in MENU_EXTRA.items() if k not in SERVICE_METADATA})

# Detenidos y deshabilitados en sinope desde la migración a Scryer + Weaver (2026-10-20).
SUSPENDED = {"sonarr.arqueonautis.org", "radarr.arqueonautis.org", "sabnzbd.arqueonautis.org",
             "seerr.arqueonautis.org", "foreseerr.arqueonautis.org", "profilarr.arqueonautis.org"}

MENU_CATEGORIES = [  # (nombre, icono) en el orden del primer nivel
    ("Media", "󰎈"), ("Descargas y *arr", "󰇚"), ("Educación", "󰑴"), ("Productividad", "󰏫"),
    ("Agentes e IA", "󰚩"), ("Hogar y finanzas", "󰋜"), ("Sitios públicos", "󰖟"), ("Administración", "󰒓"),
]
OLD_TO_MENU = {
    "Media": "Media", "Media Arr": "Descargas y *arr", "Descargas": "Descargas y *arr",
    "Docencia": "Educación", "Productividad": "Productividad", "Utilidades": "Productividad",
    "Mensajería": "Productividad", "Memoria": "Agentes e IA", "Agentes": "Agentes e IA",
    "Hogar": "Hogar y finanzas", "Finanzas": "Hogar y finanzas", "Público": "Sitios públicos",
    "Documentación": "Sitios públicos", "Monitoreo": "Administración", "Infraestructura": "Administración",
    "Seguridad": "Administración", "Automatización": "Administración",
}
MENU_CATEGORY_BY_HOST = {
    "seerr.arqueonautis.org": "Descargas y *arr", "foreseerr.arqueonautis.org": "Descargas y *arr",
    "aurral.arqueonautis.org": "Descargas y *arr", "changes.arqueonautis.org": "Productividad",
    "finanzas.barbiestesteadoras.org": "Sitios públicos", "videostream.arqueonautis.org": "Hogar y finanzas",
    "actual-mcp.arqueonautis.org": "Agentes e IA", "arqueonautis.org": "Sitios públicos",
    "cartografias-antifascistas.arqueonautis.org": "Sitios públicos", "cursos-ia.arqueonautis.org": "Educación",
    "iaeducacion.udgplus.udg.mx": "Educación", "lt.arqueonautis.org": "Educación",
    "produccion.arqueonautis.org": "Educación", "links.barbiestesteadoras.org": "Sitios públicos",
    "turn.barbiestesteadoras.org:3478": "Administración", "100.95.27.14:30084": "Administración",
    "100.95.27.14:31050": "Administración", "hermes-jc.arqueonautis.org": "Agentes e IA",
}
MENU_CATEGORY_BY_NAME = {  # para entradas de Kuma sin metadatos
    "LanguageTool": "Educación", "Videostream": "Hogar y finanzas", "Actual MCP": "Agentes e IA",
    "Cursos IA": "Educación", "IA Educación UDGplus": "Educación", "Produccion": "Educación",
    "Cartografias-antifascistas": "Sitios públicos", "Arqueonautis.org": "Sitios públicos",
    "LinkBreeze": "Sitios públicos", "TURN videollamadas": "Administración",
    "Grist origen": "Administración", "Kuma testigo": "Administración",
}


def build_menu_catalog(sinope_list, nasbtb_list):
    """Lista única para el menú: categoría nueva, host real y estado."""
    out, seen = [], set()
    for item in sinope_list + nasbtb_list:
        host_key = item["url"].replace("https://", "").replace("http://", "").split("/")[0].rstrip("/")
        if host_key in MENU_SKIP or item["url"] in seen:
            continue
        seen.add(item["url"])
        cat = (MENU_CATEGORY_BY_HOST.get(host_key) or MENU_CATEGORY_BY_NAME.get(item["name"])
               or OLD_TO_MENU.get(item["category"]) or "Productividad")
        status = "suspendido" if host_key in SUSPENDED else "activo"
        out.append(dict(item, category=cat, status=status))
    rank = {c: i for i, (c, _) in enumerate(MENU_CATEGORIES)}
    out.sort(key=lambda x: (rank.get(x["category"], 99), x["status"] != "activo", x["order"], x["name"].lower()))
    return out


def write_outputs(sinope_list, nasbtb_list):
    # Escribir JSON global
    homelab_data = {
        "updated": "2026-09-24",
        "sinope": sinope_list,
        "nas_btb": nasbtb_list
    }
    
    for base in [DATA_DIR, LNK_DATA_DIR]:
        with open(base / "homelab-services.json", "w", encoding="utf-8") as f:
            json.dump(homelab_data, f, indent=2, ensure_ascii=False)

        # Escribir TSVs optimizados para fuzzel (icono, nombre, url, categoría, descripción)
        with open(base / "sinope-services.tsv", "w", encoding="utf-8") as f:
            for item in sinope_list:
                f.write(f"{item['icon']}\t{item['name']}\t{item['url']}\t{item['category']}\t{item['desc']}\n")

        with open(base / "nas-btb-services.tsv", "w", encoding="utf-8") as f:
            for item in nasbtb_list:
                f.write(f"{item['icon']}\t{item['name']}\t{item['url']}\t{item['category']}\t{item['desc']}\n")

    catalog = build_menu_catalog(sinope_list, nasbtb_list)
    header = "# icono\tnombre\turl\tcategoría\thost\testado\tdescripción — generado por sync-homelab-services.py\n"
    for base in [DATA_DIR, LNK_DATA_DIR]:
        with open(base / "homelab-catalog.tsv", "w", encoding="utf-8") as f:
            f.write(header)
            for it in catalog:
                f.write(f"{it['icon']}\t{it['name']}\t{it['url']}\t{it['category']}\t{it['server']}\t{it['status']}\t{it['desc']}\n")

    print(f"✓ Catálogos generados con éxito:")
    print(f"  - Sinope: {len(sinope_list)} servicios registrados")
    print(f"  - NAS-BTB: {len(nasbtb_list)} servicios registrados")


if __name__ == "__main__":
    sinope_list, nasbtb_list = build_catalogs()
    write_outputs(sinope_list, nasbtb_list)
