#!/usr/bin/env node
// One Claude session, headless through the Agent SDK, for a herdr terminal.
// Writes a capped view for the kodr-chat mod, takes messages and permission answers from an
// inbox folder (or typed lines), and reports its state to herdr over OSC 7501.
import { query } from "@anthropic-ai/claude-agent-sdk";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { randomUUID } from "node:crypto";
import { checkpoint } from "./checkpoint.mjs";
import { verify } from "./verify.mjs";
import { execFileSync } from "node:child_process";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const cwd = path.resolve(arg("cwd") ?? process.cwd());
const model = arg("model");
const terminal = process.env.HC_TERMINAL_ID ?? "local";
const dir = path.join(os.homedir(), ".kodr-herdr", "t", terminal);
const inbox = path.join(dir, "inbox");
fs.mkdirSync(inbox, { recursive: true });

// herdr's mods read at most 1 MiB per file.
const MAX_VIEW = 900_000, MAX_ROWS = 300, MAX_TEXT = 20_000, MAX_OUT = 2_000;
// base: HEAD when the session started, what checks are read from and review starts at.
// reviewed: the checkpoint the person last marked reviewed.
let base = null;
try { base = execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch {}
const view = { terminal, cwd, model: model ?? null, session: null, status: "idle", base, reviewed: null, latest: null, rows: [] };
const clip = (s, n) => (s.length > n ? s.slice(0, n) + "\n…" : s);

let flushTimer = null;
function flush() {
  flushTimer = null;
  view.rows = view.rows.slice(-MAX_ROWS);
  let text = JSON.stringify(view);
  while (text.length > MAX_VIEW && view.rows.length > 1) {
    view.rows.shift();
    text = JSON.stringify(view);
  }
  const tmp = path.join(dir, "view.json.tmp");
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, path.join(dir, "view.json"));
}
const changed = () => { flushTimer ??= setTimeout(flush, 50); };

function setStatus(status) {
  view.status = status;
  process.stdout.write(`\x1b]7501;state=${status}:app=kodr\x1b\\`);
  changed();
}

function summarize(name, input) {
  const v = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description;
  const text = typeof v === "string" ? v : JSON.stringify(input);
  const rel = text.startsWith(cwd + path.sep) ? text.slice(cwd.length + 1) : text;
  return clip(rel, 200);
}

// Streaming input: query() reads user turns from this queue for the whole session.
const queue = [];
let wake = null;
async function* turns() {
  for (;;) {
    while (queue.length) yield queue.shift();
    await new Promise((r) => (wake = r));
  }
}
function say(text) {
  view.rows.push({ kind: "user", text: clip(text, MAX_TEXT) });
  console.log(`\n› ${text}`);
  queue.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, session_id: view.session ?? "" });
  wake?.();
  setStatus("working");
}

const tools = new Map();
function toolRow(id, name, input) {
  let row = tools.get(id);
  if (!row) {
    row = { kind: "tool", id, name, summary: summarize(name, input), state: "running" };
    tools.set(id, row);
    view.rows.push(row);
    console.log(`  ${name} ${row.summary}`);
  }
  return row;
}

// The ask lives on its tool's row, so the command shows once.
const pending = new Map();
async function canUseTool(toolName, input, { signal, toolUseID }) {
  const id = randomUUID();
  const row = toolRow(toolUseID ?? id, toolName, input);
  row.ask = { id, state: "pending" };
  console.log(`? ${toolName}: ${row.summary}  (answer in the chat pane)`);
  setStatus("blocked");
  const allow = await new Promise((resolve) => {
    pending.set(id, resolve);
    signal.addEventListener("abort", () => resolve(false), { once: true });
  });
  pending.delete(id);
  row.ask.state = allow ? "allowed" : "denied";
  setStatus("working");
  return allow
    ? { behavior: "allow", updatedInput: input }
    : { behavior: "deny", message: "The user denied this tool call." };
}

const q = query({
  prompt: turns(),
  options: {
    cwd,
    ...(model ? { model } : {}),
    permissionMode: "default",
    settingSources: ["user", "project", "local"],
    includePartialMessages: true,
    canUseTool,
  },
});

function handle(cmd) {
  if (cmd.type === "say" && typeof cmd.text === "string" && cmd.text.trim()) say(cmd.text.trim());
  else if (cmd.type === "answer") pending.get(cmd.id)?.(cmd.allow === true);
  else if (cmd.type === "interrupt") q.interrupt().catch(() => {});
  else if (cmd.type === "reviewed" && typeof cmd.sha === "string") { view.reviewed = cmd.sha; changed(); }
}

function drainInbox() {
  for (const name of fs.readdirSync(inbox).sort()) {
    if (!name.endsWith(".json")) continue;
    const file = path.join(inbox, name);
    try {
      handle(JSON.parse(fs.readFileSync(file, "utf8")));
    } catch (e) {
      console.error(`bad inbox entry ${name}: ${e.message}`);
    }
    fs.rmSync(file, { force: true });
  }
}
fs.watch(inbox, () => drainInbox());
setInterval(drainInbox, 1000); // ponytail: watch can miss events on some filesystems; a 1 s sweep backs it up.
drainInbox();

readline.createInterface({ input: process.stdin }).on("line", (line) => line.trim() && say(line.trim()));

setStatus("idle");
flush();
console.log(`kodr-agent: ${cwd}  (view: ${dir})`);

// Text streams into a row; the finished assistant block then replaces it.
const streaming = [];
let turn = 0, lastCheckpoint = null;

for await (const msg of q) {
  if (msg.type === "stream_event" && !msg.parent_tool_use_id) {
    const e = msg.event;
    if (e.type === "content_block_start" && e.content_block.type === "text") {
      const row = { kind: "text", text: "", streaming: true };
      streaming.push(row);
      view.rows.push(row);
    } else if (e.type === "content_block_delta" && e.delta.type === "text_delta" && streaming.length) {
      const row = streaming[streaming.length - 1];
      row.text = clip(row.text + e.delta.text, MAX_TEXT);
      changed();
    }
  } else if (msg.type === "system" && msg.subtype === "init") {
    view.session = msg.session_id;
    view.model = msg.model ?? view.model;
    changed();
  } else if (msg.type === "assistant" && !msg.parent_tool_use_id) {
    for (const block of msg.message.content) {
      if (block.type === "text") {
        const row = streaming.shift();
        if (row) Object.assign(row, { text: clip(block.text, MAX_TEXT), streaming: false });
        else if (block.text.trim()) view.rows.push({ kind: "text", text: clip(block.text, MAX_TEXT) });
        if (block.text.trim()) console.log(block.text);
      } else if (block.type === "tool_use") toolRow(block.id, block.name, block.input);
    }
    changed();
  } else if (msg.type === "user" && !msg.parent_tool_use_id && Array.isArray(msg.message.content)) {
    for (const block of msg.message.content) {
      const row = block.type === "tool_result" ? tools.get(block.tool_use_id) : null;
      if (!row) continue;
      const out = typeof block.content === "string" ? block.content
        : (block.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
      row.state = block.is_error ? "error" : "ok";
      row.output = out.length > MAX_OUT ? "…" + out.slice(-MAX_OUT) : out;
    }
    changed();
  } else if (msg.type === "result") {
    for (const row of streaming.splice(0)) row.streaming = false;
    view.rows = view.rows.filter((r) => r.kind !== "text" || r.text.trim());
    turn += 1;
    let cp = null;
    try {
      cp = checkpoint(cwd, { session: view.session ?? "unknown", turn, scratch: dir, previous: lastCheckpoint });
    } catch (e) {
      console.error(`checkpoint failed: ${e.message}`);
    }
    if (cp) lastCheckpoint = cp.sha;
    const end = { kind: "end", ms: msg.duration_ms, cost: msg.total_cost_usd ?? null, error: msg.is_error,
      checkpoint: cp?.sha ?? null, stat: cp?.stat ?? "", checks: null };
    view.rows.push(end);
    if (cp) {
      view.latest = { sha: cp.sha, stat: cp.stat, checks: base ? "running" : null, results: null };
      if (base) runChecks(cp.sha, end);
    }
    setStatus("done");
  }
}

// Off the message loop: a long test run must not hold up the next turn.
async function runChecks(sha, end) {
  end.checks = "running";
  changed();
  let r = null;
  try { r = await verify(cwd, { base, sha }); } catch (e) { r = { ok: false, results: [{ name: "verify", ok: false, tail: e.message }] }; }
  end.checks = r ? (r.ok ? "pass" : "fail") : null;
  end.results = r?.results ?? null;
  if (view.latest?.sha === sha) Object.assign(view.latest, { checks: end.checks, results: end.results });
  console.log(r ? `checks ${end.checks}: ${r.results.map((x) => `${x.name} ${x.ok ? "ok" : "FAILED"}`).join(", ")}` : "no .kodr/checks.json at base");
  changed();
}
