// Every call to a Hermes instance: curl on that machine, through exec(..., { on: machine }). The key never leaves the
// machine and never appears in a command line: the remote sh pipes the Authorization header from the key file into
// curl's stdin (`-H @-`), printf being a shell builtin and cat reading the file itself. Every variable value reaches
// the script as a positional parameter; no text from here is spliced into shell code.
//
// Dux (Rubén): a third transport, "bridge", for a gated Hermes where Hermes Kanban has no key of its own and setting
// one up would need a gateway restart. The bridge runs Hermes' own Kanban router (plugins/kanban/dashboard/plugin_api)
// in-process on that machine, with Hermes' own Python (`hermes --print-runtime-command`), through FastAPI's TestClient:
// the same JSON answers as the HTTP API, no key, no cookie, no restart. It reads and writes the board's SQLite as the
// machine's user, as `hermes kanban` does. Several requests go in one process (`many`), since Python takes ~1 s to start.

export const PORT = 9120;
export const BASE = `http://127.0.0.1:${PORT}`;
export const KANBAN = "/api/plugins/kanban";
// The board Hermes itself starts in; the panel picks one per machine (lib/boards.js).
export const DEFAULT_BOARD = "default";
// A board slug as Hermes accepts it (kanban_db normalizes to lowercase, digits, - and _).
export const SAFE_BOARD = /^[a-z0-9][a-z0-9_-]{0,63}$/;

// Relative to $HOME on the machine. gated: the key the gateway reads through the systemd drop-in (lib/setup.js);
// open: the browser token the web app writes itself when no auth gate is configured.
export const TOKEN_FILES = { gated: ".hermes/dashboard.token", open: ".hermes/webapp/session-token" };

// The path with `board=<slug>`; without a slug (or an unsafe one) Hermes uses its active board.
export function withBoard(p, board) {
  if (typeof board !== "string" || !SAFE_BOARD.test(board)) return p;
  return `${p}${p.includes("?") ? "&" : "?"}board=${encodeURIComponent(board)}`;
}

// $1 mode (gated | open | none), $2 method, $3 URL, $4 JSON body (optional). Prints the body and, as the last line,
// the HTTP code.
export const REQUEST_SCRIPT = `mode=$1 method=$2 url=$3
case "$mode" in
  gated) key="$HOME/${TOKEN_FILES.gated}" ;;
  open) key="$HOME/${TOKEN_FILES.open}" ;;
  none) key= ;;
  *) echo "unknown mode" >&2; exit 2 ;;
esac
if [ "$#" -ge 4 ]; then
  body=$4
  set -- curl -sS --max-time 15 -X "$method" -w '\\n%{http_code}' -H 'Content-Type: application/json' --data-binary "$body"
else
  set -- curl -sS --max-time 15 -X "$method" -w '\\n%{http_code}'
fi
if [ -n "$key" ]; then
  { printf 'Authorization: Bearer '; cat "$key"; } | "$@" -H @- "$url"
else
  "$@" "$url" </dev/null
fi
`;

export function requestSpec(machine, { mode, method, url, body }) {
  const args = ["-c", REQUEST_SCRIPT, "sh", mode, method, url];
  if (body !== undefined) args.push(JSON.stringify(body));
  return { cmd: "sh", args, opts: { on: machine, timeout: 20000 } };
}

// ---- the bridge ----

// The Python side: $1 the Hermes checkout, $2 a JSON list of [method, path, body?] (paths relative to the Kanban
// router, query included). Hermes' imports may print; only the last line, after the marker, is the answer.
export const BRIDGE_MARK = "@@hermes-kanban@@";
export const BRIDGE_PY = `import sys, json, os, io, contextlib, logging
root = sys.argv[1]
sys.path.insert(0, root)
sys._hermes_pin_default_home = True
logging.disable(logging.CRITICAL)
with contextlib.redirect_stdout(io.StringIO()):
    import hermes_bootstrap
    os.environ.get("HERMES_HOME") or os.environ.__setitem__("HERMES_HOME", str(__import__("hermes_constants").get_default_hermes_root()))
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from plugins.kanban.dashboard import plugin_api
    app = FastAPI()
    app.include_router(plugin_api.router)
    client = TestClient(app, raise_server_exceptions=False)
out = []
for r in json.loads(sys.argv[2]):
    with contextlib.redirect_stdout(io.StringIO()):
        resp = client.request(r[0], r[1], json=r[2] if len(r) > 2 else None)
    try:
        j = resp.json()
    except Exception:
        j = None
    out.append({"code": resp.status_code, "json": j})
sys.stdout.write("\\n${BRIDGE_MARK}" + json.dumps(out) + "\\n")
`;

// The shell side: finds Hermes' launcher (PATH, then the installer's places), asks it for its runtime (its Python and
// its checkout), and runs BRIDGE_PY there. $1 BRIDGE_PY, $2 the requests. Exit 7: no Hermes launcher found.
export const BRIDGE_SCRIPT = `h=$(command -v hermes 2>/dev/null)
for c in "$HOME/.hermes/hermes-agent/.hermes/bin/hermes" "$HOME/.local/bin/hermes"; do
  [ -n "$h" ] && break
  [ -x "$c" ] && h=$c
done
py= root=
if [ -n "$h" ]; then
  rt=$("$h" --print-runtime-command 2>/dev/null)
  py=$(printf '%s' "$rt" | sed -n 's/^\\["\\([^"]*\\)".*/\\1/p')
  root=$(printf '%s' "$rt" | sed -n "s/.*sys.path.insert(0, '\\([^']*\\)').*/\\1/p")
fi
[ -n "$root" ] || root="$HOME/.hermes/hermes-agent"
[ -x "$py" ] || py="$root/venv/bin/python"
[ -x "$py" ] || { echo "no Hermes runtime found" >&2; exit 7; }
exec "$py" -I -c "$1" "$root" "$2"
`;

const bridgePath = (url) => (url.startsWith(`${BASE}${KANBAN}`) ? url.slice(BASE.length + KANBAN.length) : url);

// One process for several requests: [{ method, url, body }] (url as for requestSpec).
export function bridgeSpec(machine, requests) {
  const list = requests.map((r) => (r.body === undefined ? [r.method, bridgePath(r.url)] : [r.method, bridgePath(r.url), r.body]));
  return { cmd: "sh", args: ["-c", BRIDGE_SCRIPT, "sh", BRIDGE_PY, JSON.stringify(list)], opts: { on: machine, timeout: 60000 } };
}

// The answers of a bridge run, one per request as parseResponse gives them; on a failed run every one carries the error.
export function parseBridge(result, n) {
  const out = String(result?.stdout ?? "");
  const at = out.lastIndexOf(BRIDGE_MARK);
  let list = null;
  if (result?.code === 0 && at >= 0) {
    try { list = JSON.parse(out.slice(at + BRIDGE_MARK.length).split("\n")[0]); } catch { list = null; }
  }
  if (!Array.isArray(list) || list.length !== n) {
    const why = String(result?.stderr ?? "").trim().split("\n").slice(-2).join(" ");
    const error = result?.code === 7 ? "no Hermes runtime found on the machine" : redactSecrets(why || `bridge exited with ${result?.code}`);
    return Array.from({ length: n }, () => ({ code: 0, json: null, error }));
  }
  return list.map((r) => ({ code: Number.isInteger(r?.code) ? r.code : 0, json: r?.json ?? null, error: null }));
}

// code 0: curl did not get an HTTP answer (connection refused, timeout). json null: the body is not JSON.
export function parseResponse(result) {
  const out = result.stdout ?? "";
  const cut = out.lastIndexOf("\n");
  const code = Number(out.slice(cut + 1).trim());
  if (result.code !== 0 || !Number.isInteger(code) || code <= 0) {
    return { code: 0, json: null, error: (result.stderr ?? "").trim() || `curl exited with ${result.code}` };
  }
  const text = cut < 0 ? "" : out.slice(0, cut);
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { code, json, error: null };
}

// Output of commands run on the machine (stderr, the restart's log) may be shown to people; anything that looks like
// a key (token_urlsafe(32) gives 43 characters) is masked first, and a known key value always.
export function redactSecrets(text, known = []) {
  let out = String(text ?? "");
  for (const k of known) if (k) out = out.split(k).join("[redacted]");
  return out.replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])/g, "[redacted]");
}
