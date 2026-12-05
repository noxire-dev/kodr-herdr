#!/usr/bin/env node
// A Kodr chat session's Claude, run through the Agent SDK (the person's own `claude` binary and login) instead of a
// terminal. A herdr mod can only exec one-shot commands and watch folders, so this runs detached and talks through
// files in ~/.kodr-herdr/t/<key>/ (lib/store.mjs):
//   inbox/<n>.json  what the chat sends: { type: "message", text } | "interrupt" | { type: "mode", mode } |
//                   { type: "model", model } | "stop"
//   live.json       { pid, state: "starting"|"working"|"idle"|"ended", partial, error?, at }: the reply as it streams
//   init.json       the session's model, permission mode, skills, slash commands and plugins
// The transcript, session.json, asks and checkpoints come from Claude itself and Kodr's hooks, as for a terminal
// session: the daemon passes HC_TERMINAL_ID=<key> and KODR_SDK=1, so the hooks treat it as the chat's Claude.
//
//   kodr-agent.mjs start <key> <cwd> [--resume <session>] [--model <m>] [--mode <m>]   start one in the background
//   kodr-agent.mjs send <key> <json>                                                   drop a message in its inbox
//   kodr-agent.mjs serve <key> <cwd> [...]                                             what start runs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { terminalDir, readJson, writeJson } from "../lib/store.mjs";

const HOME = path.join(os.homedir(), ".kodr-herdr");
const KEY = /^[A-Za-z0-9_-]+$/;

// The SDK's query(): the I/O edge. serve() takes it injected so the self-check can fake Claude.
export async function sdkQuery() {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  return query;
}

// The person's `claude`, so the session uses their install, login, skills and plugins.
function claudeBin() {
  try {
    const out = execFileSync(process.platform === "win32" ? "where" : "which", ["claude"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split(/\r?\n/).map((l) => l.trim()).find((l) => l && (process.platform !== "win32" || /\.exe$/i.test(l))) ?? undefined;
  } catch { return undefined; }
}

export function send(key, msg) {
  const inbox = path.join(terminalDir(key), "inbox");
  fs.mkdirSync(inbox, { recursive: true });
  writeJson(path.join(inbox, `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 6)}.json`), msg);
}

// Messages from the inbox, oldest first, each taken once.
function drain(inbox) {
  let names = [];
  try { names = fs.readdirSync(inbox).filter((f) => f.endsWith(".json")).sort(); } catch { return []; }
  const out = [];
  for (const n of names) {
    const f = path.join(inbox, n);
    const m = readJson(f, null);
    fs.rmSync(f, { force: true });
    if (m) out.push(m);
  }
  return out;
}

// A message's content: its text, plus pasted images (PNG files the chat saved) as image blocks.
function content(m) {
  const imgs = (m.images ?? []).flatMap((f) => {
    try { return [{ type: "image", source: { type: "base64", media_type: "image/png", data: fs.readFileSync(f).toString("base64") } }]; } catch { return []; }
  });
  return imgs.length ? [...imgs, ...(m.text ? [{ type: "text", text: m.text }] : [])] : m.text;
}

export async function serve(key, cwd, opts = {}, query) {
  const dir = terminalDir(key), inbox = path.join(dir, "inbox");
  fs.mkdirSync(inbox, { recursive: true });
  let live = { pid: process.pid, state: "starting", partial: "", at: Date.now() };
  let dirty = false, flushTimer = null;
  const flush = () => { flushTimer = null; if (dirty) { dirty = false; writeJson(path.join(dir, "live.json"), { ...live, at: Date.now() }); } };
  // Streamed text arrives in many small pieces: one write per 100 ms is enough for the chat.
  const set = (patch, now = false) => { live = { ...live, ...patch }; dirty = true; if (now) flush(); else flushTimer ??= setTimeout(flush, 100); };
  set({}, true);

  // The user messages Claude reads, as the SDK's streaming input. Other inbox messages act on the query.
  const waiting = [];
  let wake = null, stopped = false, q = null;
  async function* prompts() {
    for (;;) {
      while (waiting.length) yield waiting.shift();
      if (stopped) return;
      await new Promise((r) => { wake = r; });
      wake = null;
    }
  }
  const take = () => {
    for (const m of drain(inbox)) {
      if (m.type === "message" && typeof m.text === "string") {
        waiting.push({ type: "user", message: { role: "user", content: content(m) }, parent_tool_use_id: null, session_id: "" });
        set({ state: "working" }, true);
      } else if (m.type === "interrupt") q?.interrupt().catch(() => {});
      else if (m.type === "mode" && m.mode) q?.setPermissionMode(m.mode).then(() => set({ mode: m.mode }, true), () => {});
      else if (m.type === "model") q?.setModel(m.model || undefined).catch(() => {});
      else if (m.type === "stop") stopped = true;
    }
    if (waiting.length || stopped) wake?.();
  };
  let watcher = null;
  try { watcher = fs.watch(inbox, () => take()); } catch {}
  const poll = setInterval(take, 500); // fs.watch can miss events on some file systems
  take();

  const settingsFile = path.join(HOME, "claude-settings.json");
  const mcp = readJson(path.join(HOME, "mcp.json"), {})?.mcpServers;
  const mode = opts.mode ?? "bypassPermissions";
  q = query({
    prompt: prompts(),
    options: {
      cwd,
      resume: opts.resume,
      model: opts.model,
      permissionMode: mode,
      allowDangerouslySkipPermissions: true,
      includePartialMessages: true,
      pathToClaudeCodeExecutable: opts.bin ?? claudeBin(),
      settings: fs.existsSync(settingsFile) ? settingsFile : undefined,
      mcpServers: mcp,
      env: { ...process.env, HC_TERMINAL_ID: key, KODR_SDK: "1" },
      stderr: () => {},
    },
  });
  // A stop that came before the query existed.
  if (stopped) wake?.();
  try {
    for await (const m of q) {
      if (m.type === "system" && m.subtype === "init") {
        writeJson(path.join(dir, "init.json"), { session: m.session_id, model: m.model, mode: m.permissionMode, skills: m.skills ?? [],
          commands: m.slash_commands ?? [], plugins: (m.plugins ?? []).map((p) => p.name), at: Date.now() });
        set({ mode: m.permissionMode, session: m.session_id, ...(live.state === "starting" ? { state: waiting.length ? "working" : "idle" } : {}) }, true);
      } else if (m.type === "stream_event" && !m.parent_tool_use_id) {
        const e = m.event;
        if (e?.type === "message_start") set({ state: "working", partial: "" });
        else if (e?.type === "content_block_delta" && e.delta?.type === "text_delta") set({ state: "working", partial: live.partial + e.delta.text });
      } else if (m.type === "assistant" && !m.parent_tool_use_id) {
        set({ partial: "" }); // the finished block is in the transcript now
      } else if (m.type === "result") {
        set({ state: waiting.length ? "working" : "idle", partial: "", error: m.is_error ? (m.result || m.subtype) : undefined }, true);
      }
      if (stopped && !waiting.length && live.state !== "working") break;
    }
  } catch (e) {
    set({ error: String(e?.message ?? e) }, true);
  } finally {
    clearInterval(poll);
    watcher?.close();
    clearTimeout(flushTimer);
    dirty = true;
    live = { ...live, state: "ended", partial: "" };
    flush();
  }
}

function args(rest) {
  const o = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) o[rest[i].slice(2)] = rest[++i];
  return o;
}

const [cmd, key, ...rest] = process.argv.slice(2);
if (cmd === "--self-check") {
  await selfCheck();
} else if (cmd === "open") {
  // From herdr's new-agent menu or Mission (a program run in a new terminal): a new chat-only session in this folder,
  // in a new tab; the launcher's terminal (and its tab) closes.
  // The chat pane starts the daemon: closing this terminal ends everything started from it.
  const cwd = path.resolve(key ?? process.cwd()), k = `c${Date.now().toString(36)}`;
  const conf = readJson(path.join(HOME, "config.json"), {});
  const made = execFileSync(conf.herdrApp ?? "herdr-app", ["do", "tab.new", JSON.stringify({ name: "Claude", folder: cwd, mod: "kodr-chat", props: { terminal: k, start: [cwd, ...(key ? rest : [])] } })], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let out = {};
  try { out = JSON.parse(made); writeJson(path.join(terminalDir(k), "tab.json"), out); } catch {}
  // The pane header (kodr-pane) sees a pane's name, not its props: the name says it's a chat-only session.
  if (out.pane) execFileSync(conf.herdrApp ?? "herdr-app", ["do", "pane.rename", JSON.stringify({ pane: out.pane, name: `kodr:${k}` })], { stdio: "ignore" });
  const t = process.env.HC_TERMINAL_ID;
  if (t) for (const a of ["kill", "rm"]) try { execFileSync(conf.hc ?? "hc", [a, t], { stdio: "ignore" }); } catch {}
} else if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1] ?? "")) {
  if (!key || !KEY.test(key)) { console.error("usage: kodr-agent.mjs open [cwd] | start|send|serve <key> ..."); process.exit(2); }
  if (cmd === "send") send(key, JSON.parse(rest[0]));
  else if (cmd === "start") start(key, rest);
  else if (cmd === "serve") await serve(key, rest[0], args(rest.slice(1)), await sdkQuery());
}

function start(k, rest) {
  fs.mkdirSync(terminalDir(k), { recursive: true });
  const log = fs.openSync(path.join(terminalDir(k), "agent.log"), "a");
  // Its own environment: a launcher terminal's HC_TERMINAL_ID would make the hooks file this session under it.
  const env = { ...process.env };
  delete env.HC_TERMINAL_ID;
  spawn(process.execPath, [fileURLToPath(import.meta.url), "serve", k, ...rest], { detached: true, stdio: ["ignore", log, log], windowsHide: true, cwd: rest[0], env }).unref();
}

async function selfCheck() {
  const { strict: assert } = await import("node:assert");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kodr-agent-"));
  process.env.USERPROFILE = process.env.HOME = home;
  const k = "sdkcheck", dir = terminalDir(k);
  assert.ok(dir.startsWith(home) || dir.includes("kodr-herdr")); // terminalDir reads homedir at call time
  const seen = [];
  // A fake Claude: answers each message with streamed text, then a result; stops when the input ends.
  const fake = ({ prompt, options }) => {
    seen.push(options);
    const gen = (async function* () {
      yield { type: "system", subtype: "init", session_id: "s1", model: "haiku", permissionMode: options.permissionMode, skills: ["unslop:unslop"], slash_commands: ["clear"], plugins: [{ name: "unslop" }] };
      for await (const m of prompt) {
        yield { type: "stream_event", event: { type: "message_start" } };
        for (const w of ["Hel", "lo ", m.message.content]) yield { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: w } } };
        await new Promise((r) => setTimeout(r, 150));
        assert.equal(readJson(path.join(dir, "live.json")).partial, `Hello ${m.message.content}`);
        assert.equal(readJson(path.join(dir, "live.json")).state, "working");
        yield { type: "assistant", message: { content: [] } };
        yield { type: "result", subtype: "success", is_error: false, result: "ok" };
      }
    })();
    gen.interrupt = async () => {}; gen.setPermissionMode = async () => {}; gen.setModel = async () => {};
    return gen;
  };
  send(k, { type: "message", text: "you" });
  const run = serve(k, home, { bin: "claude" }, fake);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(readJson(path.join(dir, "live.json")).state, "idle");
  assert.equal(readJson(path.join(dir, "init.json")).skills[0], "unslop:unslop");
  assert.equal(seen[0].env.HC_TERMINAL_ID, k);
  assert.equal(seen[0].permissionMode, "bypassPermissions");
  send(k, { type: "stop" });
  await run;
  assert.equal(readJson(path.join(dir, "live.json")).state, "ended");
  assert.deepEqual(fs.readdirSync(path.join(dir, "inbox")), []);
  fs.rmSync(home, { recursive: true, force: true });
  console.log("kodr-agent: ok");
}
