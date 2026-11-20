#!/usr/bin/env node
// Prints one herdr terminal's Claude session as chat rows (JSON), for the kodr-chat mod's exec.
// Stateless: reads the transcript's tail, the turns the Stop hook recorded, and open asks.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { terminalDir, readJson, tailLines } from "../lib/store.mjs";

const TAIL = 4 * 1024 * 1024, MAX_ROWS = 400, MAX_TEXT = 20_000, MAX_OUT = 2_000;
const clip = (s, n) => (s.length > n ? s.slice(0, n) + "\n…" : s);

export function feed(t) {
  const dir = terminalDir(t);
  const s = readJson(path.join(dir, "session.json"), null);
  if (!s) return null;
  const rel = (v) => (typeof v === "string" && s.cwd && v.toLowerCase().startsWith(s.cwd.toLowerCase() + path.sep) ? v.slice(s.cwd.length + 1) : v);
  const summarize = (input = {}) => {
    const v = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description ?? input.prompt;
    return clip(String(rel(typeof v === "string" ? v : JSON.stringify(input))), 200);
  };
  const turns = readJson(path.join(dir, "turns.json"), { turns: [] }).turns;
  const anchors = new Map(turns.map((x) => [x.anchor, x]));
  let reviewed = null;
  try { reviewed = fs.readFileSync(path.join(dir, "reviewed"), "utf8").trim() || null; } catch {}

  const rows = [], tools = new Map();
  let model = null, pendingTurn = null;
  const end = (ms) => {
    rows.push({ kind: "end", ms, ...(pendingTurn ? { checkpoint: pendingTurn.sha, stat: pendingTurn.stat, checks: pendingTurn.checks, results: pendingTurn.results } : {}) });
    pendingTurn = null;
  };
  for (const line of tailLines(s.transcript, TAIL)) {
    let l;
    try { l = JSON.parse(line); } catch { continue; }
    if (l.isSidechain) continue;
    if (l.type === "user" && !l.isMeta) {
      const c = l.message?.content;
      if (typeof c === "string") {
        const cmd = /<command-name>([^<]*)<\/command-name>/.exec(c);
        if (cmd) rows.push({ kind: "user", text: cmd[1] });
        else if (!c.startsWith("<")) rows.push({ kind: "user", text: clip(c, MAX_TEXT) });
      } else if (Array.isArray(c)) {
        for (const b of c) {
          if (b.type === "tool_result") {
            const row = tools.get(b.tool_use_id);
            if (!row) continue;
            const out = typeof b.content === "string" ? b.content : (b.content ?? []).filter((x) => x.type === "text").map((x) => x.text).join("\n");
            row.state = b.is_error ? "error" : "ok";
            row.output = out.length > MAX_OUT ? "…" + out.slice(-MAX_OUT) : out;
          } else if (b.type === "text" && !b.text.startsWith("<")) rows.push({ kind: "user", text: clip(b.text, MAX_TEXT) });
        }
      }
    } else if (l.type === "assistant") {
      model = l.message?.model ?? model;
      for (const b of l.message?.content ?? []) {
        if (b.type === "text" && b.text.trim()) rows.push({ kind: "text", text: clip(b.text, MAX_TEXT) });
        else if (b.type === "tool_use") {
          const row = { kind: "tool", id: b.id, name: b.name, summary: summarize(b.input), state: "running" };
          tools.set(b.id, row);
          rows.push(row);
        }
      }
    } else if (l.type === "system" && l.subtype === "turn_duration") end(l.durationMs);
    if (l.uuid && anchors.has(l.uuid)) pendingTurn = anchors.get(l.uuid);
  }
  if (pendingTurn) end(null);

  // Open permission requests sit on their tool's row; one we can't place gets a row of its own.
  const asksDir = path.join(dir, "asks");
  let names = [];
  try { names = fs.readdirSync(asksDir); } catch {}
  for (const n of names.filter((x) => x.endsWith(".req.json")).sort()) {
    const req = readJson(path.join(asksDir, n), null);
    if (!req || names.includes(n.replace(".req.json", ".ans.json"))) continue;
    const ask = { id: req.id, state: "pending" };
    const row = [...rows].reverse().find((r) => r.kind === "tool" && r.name === req.tool && r.state === "running" && !r.ask);
    if (row) row.ask = ask;
    else rows.push({ kind: "tool", id: `ask-${req.id}`, name: req.tool, summary: summarize(req.input), state: "running", ask });
  }

  const latest = turns.at(-1) ?? null;
  return { terminal: t, cwd: s.cwd, base: s.base, session: s.session, model, mode: mode(t), reviewed, latest, rows: rows.slice(-MAX_ROWS) };
}

// The permission mode Claude's status line shows right now (Shift+Tab cycles it).
const MODES = [[/bypass permissions on/i, "bypass"], [/accept edits on/i, "acceptEdits"], [/plan mode on/i, "plan"], [/auto mode on/i, "auto"], [/manual mode on/i, "manual"]];
function mode(t) {
  const hc = readJson(path.join(os.homedir(), ".kodr-herdr", "config.json"), {}).hc ?? process.env.KODR_HC ?? "hc";
  try {
    const screen = execFileSync(hc, ["read", t], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").slice(-4).join("\n");
    return MODES.find(([re]) => re.test(screen))?.[1] ?? "manual";
  } catch { return null; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(feed(process.argv[2]) ?? { none: true }));
}
