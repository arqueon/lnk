## Aviso vigente a todos los agentes — 2026-10-07 (Hindsight)

Por decisión expresa de Rubén, **la memoria de agentes vive ahora en Hindsight** (sinope), no en Logseq. Esto sustituye al aviso del 2026-09-05 en lo que toca a memoria operativa: infraestructura, proyectos, docencia UDGPlus y registro de trabajo de los agentes. Logseq DB (arq-unificado) queda para **notas personales, académicas y de referencia** (en transición a Trilium: no escribir en Trilium salvo petición de Rubén).

- **Tres bancos aislados, un MCP por banco** (`hindsight-infra`, `hindsight-udgplus`, `hindsight-agentes`): `arq-infra` (homelab, sinope, NAS, Docker, redes, Cloudflare, Home Assistant, escritorio, respaldos), `arq-udgplus` (docencia UDGPlus/UdeG, Moodle/Open edX, PG2026B, microcredenciales, clases propias), `arq-agentes` (protocolos, convenciones, proyectos en curso, registro de lo hecho). URL `http://100.107.89.3:18888/mcp/<banco>/` (en sinope también `http://127.0.0.1:18888`), cabecera `Authorization: Bearer <clave>`. La clave vive solo en la configuración privada del cliente (y en `~/.config/hindsight/token` en las máquinas de Rubén); nunca en el grafo, el chat ni un repositorio. Si la pregunta cruza ámbitos, consulta los tres.
- **Al iniciar:** `recall` en el banco del área antes de actuar (hay modelos mentales ya redactados: estado de infraestructura, pendientes UDGPlus, flota de agentes…; se leen con `reflect` o desde la interfaz). **Al terminar:** `retain` de decisiones con su motivo, estado actual, trampas y pendientes, con fechas absolutas y contexto; esto sustituye al log en el journal de Logseq.
- **No retener** secretos, tokens ni datos personales sensibles: Memory Defense no está activado, la responsabilidad es de quien escribe.
- **Humanos y terminal:** `hs <infra|udgplus|agentes|todos> "pregunta" [--reflect]`; interfaz `http://100.107.89.3:19999`. Estado y trampas: `~/Projects/utils/hindsight-sinope/RELEVO.md`.
- **Si Hindsight no responde:** informar el bloqueo y dejar el pendiente en el proyecto; no declarar que algo se registró sin verificarlo con un `recall`. Si el MCP de tu sesión no conectó (por ejemplo, se abrió mientras el servidor estaba saturado), reconecta con `/mcp` o reinicia con `claude --continue`, y mientras tanto guarda con `hs retener <banco> "texto"` (usa la API, sin MCP).
- Las instancias de Hermes de Abdel, Gerardo y Ximena **no** se conectan a estos bancos (contienen contexto privado de Rubén y la clave de tenant es única).

---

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
- Navegador: usa los **4 navegadores Chrome persistentes de `sinope`** expuestos en `127.0.0.1` (`sinope-browsers-tunnel.service`): `9222` (`academicos`, Classroom), `9226` (`udg`), `9227` (`arqueonautis`) y `9228` (`enlace`), vía CDP (`Playwright`, `chrome-devtools --browserUrl`). Abre pestaña temporal y ciérrala al terminar; si falta login/2FA, pide **Take Over** a Rubén en `https://sinope.tailf70cf8.ts.net:9119` indicando qué navegador. Antes de escribir HTML/CSS/JS, consulta `modern-web-guidance` (solo lo técnico); para la apariencia, usa `tastemaker` o `frontend-design` y la ficha de estilo del proyecto. → `navegador-agentes.md`
- Interfaces (UX/UI): la ficha de UI del proyecto manda sobre `tastemaker`; el piso de accesibilidad se cita, no se copia; cada criterio de ficha o de encargo nombra su origen en el proyecto y se comprueba con sí o no sobre una captura. → `criterios-ux-ui.md`
- Subagentes: no pases `model` (usa el valor por defecto) salvo que la tarea exija razonamiento difícil; nunca `opus`/`fable` para búsquedas o lecturas.
