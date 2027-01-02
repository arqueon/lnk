<!-- agent-vault-common:start -->
## Credenciales → Agent Vault
- Usa `~/.local/bin/av-access --agent <codex|claude|gemini|opencode> search|status|run`. Tienes autorización permanente para los servicios de Rubén, incluidas las rutas administrativas: no pidas permiso por cada acceso.
- Nunca vuelques secretos al chat, logs, argumentos, memoria ni repositorios. Detalle: `~/.agents/rules/agent-vault.md`.
<!-- agent-vault-common:end -->

# Reglas para agentes (casa)

El detalle de cada tema está en `~/.agents/rules/`. Lee el archivo indicado cuando la tarea toque ese tema.

## Memoria
- La memoria de agentes vive en **Hindsight**: bancos `arq-infra`, `arq-udgplus`, `arq-agentes` (MCP `hindsight-*`). Al iniciar, haz `recall` en el banco del área. Al terminar, haz `retain` de decisiones, motivo, estado, trampas y pendientes, con fechas absolutas y sin secretos. Sin MCP: `hs retener <banco> "texto"`. Nunca declares algo retenido sin comprobarlo con `recall`. → `memoria-hindsight.md`
- **Logseq está retirado**: no lo leas ni escribas. Las notas personales y académicas viven en Trilium, donde no escribes salvo petición de Rubén. → `memoria-hindsight.md` (la plantilla vieja está en `logseq-historico.md`, solo como archivo)

## Proyectos (`~/Projects` = `~/Nextcloud/Projects`)
- Antes de crear o clonar, busca con `find ~/Projects -maxdepth 3 -iname "*nombre*"`. Respeta las carpetas temáticas (`dms/`, `clases/`, `utils/`…) y no dejes nada suelto en la raíz.
- Los repos viajan solo por git: al terminar, haz commit y push a su rama. No crees symlinks dentro de `~/Projects` ni clones en `~/Repos`. Para un repo nuevo, crea el remoto en sinope y dalo de alta con `repos alta`. → `proyectos-y-repos.md`

## Decisiones y VoBo
- Lo que pide comparar, decidir, revisar una muestra, fijar alcance o dar VoBo se escribe en `.revision/<tema>-AAAA-MM-DD.md` dentro del proyecto y se abre con `plannotator annotate <archivo>` (añade siempre `--tailscale`, para que Rubén lo abra desde el celular, la oficina o por SSH; el Inbox solo si Rubén lo pide). Anexa las respuestas literales y aplica solo lo autorizado. SmallDocs está retirado. → `plannotator-vobo.md`

## Herramientas por tema
- Cloudflare: usa el CLI `cf` mediante `cf-arq @perfil`; confirma las escrituras con Rubén. → `cloudflare-cf.md`
- Navegador: para sesiones autenticadas de Rubén usa los **4 navegadores Chrome persistentes de `sinope`** en `127.0.0.1` (`sinope-browsers-tunnel.service`): `9222` (`academicos`, Classroom), `9226` (`udg`), `9227` (`arqueonautis`) y `9228` (`enlace`), vía CDP (`Playwright`, `chrome-devtools --browserUrl`), abriendo pestaña temporal y cerrándola al terminar (si falta login/2FA, pide **Take Over** en `https://sinope.tailf70cf8.ts.net:9119` indicando cuál); para acceder rápido a sitios públicos externos, páginas con JS (X, Reddit, SPAs) o búsquedas usa también **`moli`** (`~/.local/bin/moli`, skills `moli-webfetch`, `moli-websearch`, `moli-cdp-server`; si levantas `moli serve`, usa otro puerto libre fuera de `9222/9226/9227/9228`). Antes de escribir HTML/CSS/JS, consulta `modern-web-guidance` (solo lo técnico); para la apariencia, usa `tastemaker` o `frontend-design` y la ficha de estilo del proyecto. → `navegador-agentes.md`
- Interfaces (UX/UI): la ficha de UI del proyecto manda sobre `tastemaker`; el piso de accesibilidad se cita, no se copia; cada criterio de ficha o de encargo nombra su origen en el proyecto y se comprueba con sí o no sobre una captura. → `criterios-ux-ui.md`
- Subagentes: no pases `model` (usa el valor por defecto) salvo que la tarea exija razonamiento difícil; nunca `opus`/`fable` para búsquedas o lecturas.
- GPU (`casa-cachyos`): el escritorio (`niri`, `dms`, navegadores diarios) corre en la iGPU AMD 610M (512 MiB VRAM). Los agentes CLI heredan la **RTX 5070 Ti** vía `~/.local/bin/agent-nvidia-env` (y `nvidia-run` / `config.toml` / `settings.json`): nunca fuerces `50_mesa.json` ni corras Playwright WebGL/Vulkan/Blender headless sobre la iGPU; coordina cargas pesadas de VRAM con `flock /datos/laboratorio-video/gpu.lock`.
