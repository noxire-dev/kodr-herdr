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
const view = { terminal, cwd, model: model ?? null, session: null, status: "idle", rows: [] };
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

const pending = new Map();
async function canUseTool(toolName, input, { signal }) {
  const id = randomUUID();
  const row = { kind: "ask", id, tool: toolName, summary: summarize(toolName, input), state: "pending" };
  view.rows.push(row);
  console.log(`? ${toolName}: ${row.summary}  (answer in the chat pane)`);
  setStatus("blocked");
  const allow = await new Promise((resolve) => {
    pending.set(id, resolve);
    signal.addEventListener("abort", () => resolve(false), { once: true });
  });
  pending.delete(id);
  row.state = allow ? "allowed" : "denied";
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
    canUseTool,
  },
});

function handle(cmd) {
  if (cmd.type === "say" && typeof cmd.text === "string" && cmd.text.trim()) say(cmd.text.trim());
  else if (cmd.type === "answer") pending.get(cmd.id)?.(cmd.allow === true);
  else if (cmd.type === "interrupt") q.interrupt().catch(() => {});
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

const tools = new Map();
setStatus("idle");
flush();
console.log(`kodr-agent: ${cwd}  (view: ${dir})`);

for await (const msg of q) {
  if (msg.type === "system" && msg.subtype === "init") {
    view.session = msg.session_id;
    view.model = msg.model ?? view.model;
    changed();
  } else if (msg.type === "assistant" && !msg.parent_tool_use_id) {
    for (const block of msg.message.content) {
      if (block.type === "text" && block.text.trim()) {
        view.rows.push({ kind: "text", text: clip(block.text, MAX_TEXT) });
        console.log(block.text);
      } else if (block.type === "tool_use") {
        const row = { kind: "tool", id: block.id, name: block.name, summary: summarize(block.name, block.input), state: "running" };
        tools.set(block.id, row);
        view.rows.push(row);
        console.log(`  ${block.name} ${row.summary}`);
      }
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
    view.rows.push({ kind: "end", ms: msg.duration_ms, cost: msg.total_cost_usd ?? null, error: msg.is_error });
    setStatus("done");
  }
}
