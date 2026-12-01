# Decisiones, muestras y VoBo → Plannotator

> Movido literalmente desde ~/AGENTS.md el 2026-11-10.

## Decisiones, muestras y VoBo → Plannotator (desde 2026-11-08; sustituye a SmallDocs)

SmallDocs queda **retirado** como canal de decisiones. Su licencia es Elastic-2.0, que no es libre; el renderizado vive en smalldocs.org y el bridge tiene un tiempo de espera que pierde los envíos. Los `.sdocs/` existentes se conservan como archivo: no se abren nuevos ni se usan `sdoc`, `md` ni `sdoc-embed-images`.

Las entregas que piden **comparar, decidir, revisar una muestra, fijar alcance, solicitar ajustes o dar VoBo** se escriben como Markdown revisable y se abren en **Plannotator** (`plannotator`, licencia MIT/Apache-2.0, local y sin telemetría). No deben quedar dispersas en el chat. La respuesta conversacional resume; el expediente y la decisión viven en el `.md`.

- **Archivo:** va dentro del proyecto, en `.revision/<tema>-AAAA-MM-DD.md`. Se escribe Markdown plano: sin front matter de estilos ni bloques `form`, `chart`, `cells` o `slide`. Las imágenes van con su ruta relativa normal (`![alt](imagenes/x.png)`), sin incrustarlas ni comprimirlas. Los diagramas van en bloques ```mermaid. Límite: 2 MiB por archivo.
- **Preguntas:** se escriben como bloques en el propio documento, y Plannotator los muestra como tarjetas:
  ```markdown
  :::question
  ¿Con qué motor producimos la v5?

  Contexto breve: qué afecta la elección y qué se sabe ya (puede llevar una imagen).

  - [ ] HyperFrames — flujo probado, días de trabajo
  - [ ] Remotion — reconstruir voz y QA, semanas

  Recommended: HyperFrames — flujo probado, días de trabajo
  :::
  ```
  `:::question` admite una sola opción, `:::question-multi` varias y `:::question-text` texto libre. La primera línea es la pregunta, y las opciones se escriben como `- [ ] etiqueta — por qué`. Cada ronda lleva unas 8 preguntas como máximo. Las opciones deben ser concretas, distinguibles entre sí y nombrar la acción y el alcance que autorizan (nunca un «aprobar» a secas). `Recommended:` marca la recomendación, pero nunca se presenta como tomada una decisión que el usuario no envió.
- **Enviar: por defecto, al Inbox de Plannotator** (regla desde el 2026-11-30). Rubén contesta en un solo enlace, desde el escritorio o desde su celular (Pixel 8, `pixel-8` en el tailnet).
  - *Cómo:* con la herramienta `plannotator_inbox` (en Claude Code, `mcp__plannotator__plannotator_inbox`; también en Pi y OpenCode) o con el MCP `plannotator inbox mcp` (Codex, Gemini CLI, Qwen Code, Cursor, Muse Code, Antigravity). Usa `send_message` con un `subject` corto y un `thread` por línea de trabajo. Las preguntas van como bloques `:::question` en el `body`, con la sintaxis de arriba. El `.md` de `.revision/` va en `attachments` para que Rubén lo pueda anotar. Las capturas van en el `body` con `![alt](ruta)`. Guía completa: `plannotator inbox --help`.
  - *No se espera:* el agente envía y sigue trabajando o termina el turno. La respuesta llega sola a la sesión: en Claude Code, como mensaje del plugin; en Codex, en su hilo. Para contestar, `send_message` con `reply_to` igual al id de esa respuesta. Cuando el hilo ya no tiene nada pendiente, `resolve_message`.
  - *También se usa para avisar del final de un trabajo largo:* un resumen corto, con las capturas en el cuerpo y los archivos como adjuntos.
  - *Si Rubén escribe en el chat mientras algo espera en el Inbox:* se le dice qué espera y se le da el enlace del hilo. No se repite la pregunta con `AskUserQuestion`.
  - *Enlaces:* nunca se le pasa a Rubén una URL `localhost`, porque no abre en el celular. La URL del Inbox por el tailnet la da `plannotator inbox --background`. Ahora es `https://casa-cachyos.tailf70cf8.ts.net:<puerto>`, y el puerto puede cambiar si el Inbox se reinicia.
  - *Estado:* el Inbox está activo en casa-cachyos y publicado con `--tailscale`. Se arrancó por primera vez el 2026-11-30 y conectó Codex, Gemini CLI, Qwen Code, Cursor, Pi, Muse Code, Antigravity y la app de Claude. OpenCode y DeepSeek Harness quedan por conectar a mano. Si el Inbox está detenido, cualquier envío lo arranca en segundo plano. Si dejó de verse en el tailnet: `plannotator inbox restart --tailscale`. En otra máquina, el primer arranque conecta a todos los agentes que encuentre, así que solo se hace cuando Rubén lo pida.
  - *Fuera del tailnet:* existe `plannotator inbox cloudflare-access setup --email …`. No está configurado y requiere confirmar con Rubén, porque toca Cloudflare.
- **Alternativa: `plannotator annotate`.** Se usa solo cuando Rubén lo pide, cuando el agente no tiene el Inbox (Hermes en sinope usa `plannotator-vobo`; también OpenCode y DeepSeek Harness, mientras no estén conectados) o cuando hace falta una compuerta con botón de aprobación (`--gate`).
  - *Claude Code:* `plannotator annotate <archivo>` o `/plannotator-annotate <archivo>`. Claude no espera la respuesta: termina el turno y la respuesta llega después como mensaje del plugin. Si se cierra la terminal, se recupera con `claude --continue`.
  - *Otros agentes:* `plannotator annotate <archivo> --gate --json --result-file .revision/<tema>.respuesta.json`, como tarea de fondo vigilada. El resultado sale por stdout y en el JSON. En Codex se ejecuta con escalación, porque abre un puerto y el navegador.
  - *Siempre con `--tailscale`*, y con `--browser none` cuando Rubén no está frente al escritorio. Así el servidor queda en 127.0.0.1 y se publica por HTTPS solo en el tailnet, y Rubén puede abrirlo desde el celular. Por SSH es obligatorio: sin esa opción, Plannotator entra en modo remoto y escucha en `0.0.0.0` sin autenticación. Desde un agente se lanza con `BROWSER=none setsid nohup … &`, para que la sesión sobreviva a un reinicio del agente, y se vigila el `--result-file`. Nunca se expone sin `--tailscale` ni `--cloudflare-access`.
- **Después de recibir la respuesta:** anexar al final del `.md` una sección `## Respuestas (AAAA-MM-DD)` con lo recibido, copiado literalmente, y aplicar solo lo autorizado. Esa sección es la evidencia del VoBo.
- **Si Plannotator no está instalado o falla dos veces:** preguntar con `AskUserQuestion` (o la herramienta equivalente del agente) y registrar la respuesta en el `.md`. No reintentar en bucle.
- **Entregables pulidos para terceros** (informes, slides, PDF o DOCX): usar **Quarto** (`quarto preview` / `quarto render`) y publicar el HTML estático en sinope. No usar enlaces de SmallDocs.
- **Al cerrar una compuerta:** hacer `retain` en Hindsight con la decisión, el motivo y la ruta del `.md`, sin secretos.

No aplica a preguntas breves ni aclaraciones que caben en el chat.
