#!/usr/bin/env node
// What stage each agent is at, for the agents list (mod/kodr-agents):
//   node feed/kodr-stages.mjs <terminal>...   → { "<terminal>": { stage, done, total, waiting? } }
// stage: the task Claude marked in progress (its activeForm), else the session's `yap doing` line, else null.
// done/total: its task list (lib/tasks.mjs). waiting: what a card waiting on the person asks ("Run npm install"), from
// asks/<id>.req.json with no .end yet. shellsOnly: Claude ended its turn but says working while a background shell runs
// (its status message "1 shell still running"); herdr shows that as working, Kodr as finished. A terminal with none of these is left out.
import fs from "node:fs";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, terminalDir } from "../lib/store.mjs";
import { readTasks } from "../lib/tasks.mjs";

/** One terminal's stage from its task list and yap doing line. */
export function stageOf(tasks, doing) {
  const now = tasks.find((x) => x.status === "in_progress");
  const done = tasks.filter((x) => x.status === "completed").length;
  const stage = (now && (now.activeForm || now.content)) || doing || null;
  return stage || tasks.length ? { stage, done, total: tasks.length } : null;
}

/** A waiting card in a few words, for a sidebar row: what Claude wants to do. */
export function waitingLine(req) {
  const i = req?.input ?? {}, one = (x) => String(x ?? "").split("\n")[0].trim();
  const cut = (x, n = 60) => (x.length > n ? x.slice(0, n - 1) + "…" : x);
  const base = (p) => one(p).split(/[\\/]/).pop();
  if (!req?.tool) return null;
  if (req.tool === "AskUserQuestion") return cut(`Answer: ${one(i.questions?.[0]?.question) || "a question"}`);
  if (req.tool === "ExitPlanMode") return "Review its plan";
  if (req.tool === "Bash" || req.tool === "PowerShell") return cut(`Run ${one(i.command)}`);
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(req.tool)) return cut(`${req.tool === "Write" ? "Write" : "Edit"} ${base(i.file_path ?? i.notebook_path)}`);
  if (req.tool === "WebFetch") return cut(`Fetch ${one(i.url)}`);
  return cut(`Use ${req.tool.replace(/^mcp__[^_]+__/, "")}`);
}

/** Claude's status message when it has finished its turn and only background shells run. */
export const shellsOnly = (status) => status?.state === "working" && /^\d+ shells? still running$/.test(status.msg ?? "");

/** Each terminal's status as Claude reports it ({state, msg}), from hc get; {} for one hc can't read. */
function statuses(ts) {
  const hc = readJson(path.join(os.homedir(), ".kodr-herdr", "config.json"), {}).hc ?? "hc";
  return Promise.all(ts.map((t) => new Promise((done) => execFile(hc, ["get", t, "--json"], { windowsHide: true, timeout: 3000 }, (err, out) => {
    try { done(err ? {} : JSON.parse(out).status ?? {}); } catch { done({}); }
  }))));
}

/** The oldest card in a terminal's asks/ still waiting (a .req.json with no .end). */
function waitingOf(t) {
  const dir = path.join(terminalDir(t), "asks");
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return null; }
  const id = names.filter((n) => n.endsWith(".req.json")).map((n) => n.slice(0, -9)).sort().find((x) => !names.includes(`${x}.end`));
  return id ? waitingLine(readJson(path.join(dir, `${id}.req.json`), null)) : null;
}

/** `yap doing` per terminal, from the daemon (one call for every repo); {} when yap isn't running. */
async function doingByTerminal() {
  try {
    const token = fs.readFileSync(path.join(process.env.YAP_HOME ?? path.join(os.homedir(), ".yap"), "token"), "utf8").trim();
    const res = await fetch(`http://127.0.0.1:${process.env.YAP_PORT ?? 4170}/api/sessions`, { headers: { "x-yap-token": token }, signal: AbortSignal.timeout(1500) });
    const list = res.ok ? await res.json() : [];
    // Newest last, so a terminal's latest session wins.
    return Object.fromEntries(list.filter((s) => s.terminal && s.doing).sort((a, b) => a.at - b.at).map((s) => [s.terminal, s.doing]));
  } catch {
    return {};
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--self-check") {
    const assert = (await import("node:assert/strict")).default;
    const T = (content, status, activeForm) => ({ content, status, activeForm });
    assert.deepEqual(stageOf([T("Write tests", "completed"), T("Fix the parser", "in_progress", "Fixing the parser"), T("Ship", "pending")], "parser work"),
      { stage: "Fixing the parser", done: 1, total: 3 });
    // No task in progress: the doing line, still with the count.
    assert.deepEqual(stageOf([T("a", "completed"), T("b", "pending")], "between tasks"), { stage: "between tasks", done: 1, total: 2 });
    // In progress without an activeForm: its subject.
    assert.deepEqual(stageOf([T("Plain", "in_progress")], ""), { stage: "Plain", done: 0, total: 1 });
    assert.deepEqual(stageOf([], "only yap"), { stage: "only yap", done: 0, total: 0 });
    assert.deepEqual(stageOf([T("a", "completed")], ""), { stage: null, done: 1, total: 1 });
    assert.equal(stageOf([], ""), null);
    assert.equal(waitingLine({ tool: "Bash", input: { command: "npm install\nnpm test" } }), "Run npm install");
    assert.equal(waitingLine({ tool: "Edit", input: { file_path: "C:\\repo\\src\\login.ts" } }), "Edit login.ts");
    assert.equal(waitingLine({ tool: "Write", input: { file_path: "/repo/notes.md" } }), "Write notes.md");
    assert.equal(waitingLine({ tool: "AskUserQuestion", input: { questions: [{ question: "Which port?" }] } }), "Answer: Which port?");
    assert.equal(waitingLine({ tool: "mcp__herdr-browser__navigate", input: {} }), "Use navigate");
    assert.equal(waitingLine({ tool: "Bash", input: { command: "x".repeat(80) } }).length, 60);
    assert.equal(shellsOnly({ state: "working", msg: "1 shell still running" }), true);
    assert.equal(shellsOnly({ state: "working", msg: "2 shells still running" }), true);
    assert.equal(shellsOnly({ state: "working", msg: "Reading a.png" }), false);
    assert.equal(shellsOnly({ state: "idle", msg: "1 shell still running" }), false);
    console.log("kodr-stages: ok");
  } else {
    const ts = process.argv.slice(2).filter((t) => /^[\w.-]+$/.test(t));
    const [doing, sts] = await Promise.all([doingByTerminal(), statuses(ts)]);
    const out = {};
    for (const [i, t] of ts.entries()) {
      const idle = shellsOnly(typeof sts[i] === "object" ? sts[i] : null);
      const s = readJson(path.join(terminalDir(t), "session.json"), null);
      const st = stageOf(readTasks(s?.transcript), doing[t] ?? ""), waiting = waitingOf(t);
      if (st || waiting || idle) out[t] = { ...(st ?? { stage: null, done: 0, total: 0 }), ...(waiting ? { waiting } : {}), ...(idle ? { shellsOnly: true } : {}) };
    }
    // No process.exit: right after fetch() it trips a libuv assert on Windows.
    process.stdout.write(JSON.stringify(out));
  }
}
