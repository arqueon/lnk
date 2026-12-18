// Reads Claude Code's OAuth credentials JSON on stdin, queries Anthropic's usage endpoint, and
// prints {fetched_at, five_hour?, seven_day?, fable?}.
// Exit 2 on HTTP 401 (expired short-lived accessToken so cca can refresh via `claude auth status`).
// Exit 1 on any other failure so cca keeps the last cached record.

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

function toEpoch(iso) {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isFinite(at) ? Math.round(at / 1000) : null;
}

function directWindow(obj) {
  if (!obj || typeof obj !== "object") return null;
  const val = typeof obj.utilization_precise === "number"
    ? obj.utilization_precise
    : typeof obj.utilization === "number"
      ? obj.utilization
      : null;
  if (val === null) return null;
  return { used: val, resets_at: toEpoch(obj.resets_at) };
}

export function fiveHourOf(body) {
  const direct = directWindow(body?.five_hour);
  if (direct) return direct;
  const row = (body?.limits ?? []).find((l) => l?.kind === "five_hour" || l?.group === "five_hour");
  if (row && typeof (row.percent_precise ?? row.percent) === "number") {
    return { used: row.percent_precise ?? row.percent, resets_at: toEpoch(row.resets_at) };
  }
  // HTTP 200 with five_hour: null means no active 5-hour window has started yet (0% used).
  if (body && body.five_hour === null) {
    return { used: 0, resets_at: null };
  }
  return null;
}

export function weekOf(body) {
  const direct = directWindow(body?.seven_day);
  if (direct) return direct;
  const row = (body?.limits ?? []).find((l) => l?.kind === "weekly_all");
  if (row && typeof (row.percent_precise ?? row.percent) === "number") {
    return { used: row.percent_precise ?? row.percent, resets_at: toEpoch(row.resets_at) };
  }
  if (body && body.seven_day === null) {
    return { used: 0, resets_at: null };
  }
  return null;
}

export function fableOf(body) {
  const row = (body?.limits ?? []).find((l) => l?.kind === "weekly_scoped" && /^fable$/i.test(l.scope?.model?.display_name ?? ""));
  if (!row || typeof (row.percent_precise ?? row.percent) !== "number") return null;
  return { used: row.percent_precise ?? row.percent, resets_at: toEpoch(row.resets_at) };
}

async function main() {
  let creds = "";
  for await (const chunk of process.stdin) creds += chunk;
  const token = JSON.parse(creds)?.claudeAiOauth?.accessToken;
  if (!token) process.exit(1);
  const r = await fetch("https://api.anthropic.com/api/oauth/usage", {
    headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" },
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 401) process.exit(2);
  if (!r.ok) process.exit(1);
  const body = await r.json();
  const five = fiveHourOf(body);
  const week = weekOf(body);
  const fable = fableOf(body);
  process.stdout.write(JSON.stringify({
    fetched_at: Math.floor(Date.now() / 1000),
    ...(five && { five_hour: five }),
    ...(week && { seven_day: week }),
    ...(fable && { fable }),
  }));
}

const entry = process.argv[1] && realpathSync(process.argv[1]);
if (entry === realpathSync(fileURLToPath(import.meta.url))) main().catch(() => process.exit(1));
