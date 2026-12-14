#!/usr/bin/env node
// A Kodr chat session's Claude, run through the Agent SDK (the person's own `claude` binary and login) instead of a
// terminal. A herdr mod can only exec one-shot commands and watch folders, so this runs detached and talks through
// files in ~/.kodr-herdr/t/<key>/ (lib/store.mjs):
//   inbox/<n>.json  what the chat sends: { type: "message", text } | "interrupt" | { type: "mode", mode } |
//                   { type: "model", model } | "stop"
//   live.json       { pid, cwd, state: "starting"|"working"|"idle"|"ended", partial, asking, mode, session, error?, at }:
//                   the reply as it streams, and how many cards wait on the person
//   asks/<id>.req.json  a tool waiting on a card (the PermissionRequest hook's files): the chat answers in
//                   <id>.ans.json, and <id>.end.json keeps the note the tool shows after
//   init.json       the session's model, permission mode, skills, slash commands and plugins
// The transcript, session.json, asks and checkpoints come from Claude itself and Kodr's hooks, as for a terminal
// session: the daemon passes HC_TERMINAL_ID=<key> and KODR_SDK=1, so the hooks treat it as the chat's Claude.
//
//   kodr-agent.mjs start <key> <cwd> [--resume <session>] [--model <m>] [--mode <m>]   start one in the background
//   kodr-agent.mjs send <key> <json>                                                   drop a message in its inbox (a
//                                                                                      message restarts an ended one)
//   kodr-agent.mjs terminal <key>      Open in terminal: once Claude is idle, the session goes on as a plain Claude
//                                      Code terminal (claude --resume) in a new tab, and the chat closes
//   kodr-agent.mjs here [folder] [--resume <s>] [--space <id>] [--name <n>] [--model <m>] [--mode <m>]  a chat on this folder in a new tab (`kc` typed in a shell)
//   kodr-agent.mjs serve <key> <cwd> [...]                                             what start runs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { terminalDir, readJson, writeJson, askNote } from "../lib/store.mjs";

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

const alive = (pid) => { try { return Boolean(pid) && process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; } };
// Is this session's daemon up? (live.json says so, and its process is there.)
export function running(key) {
  const l = readJson(path.join(terminalDir(key), "live.json"), null);
  return Boolean(l && l.state !== "ended" && alive(l.pid));
}

// A message to a session whose daemon is gone (closed, crashed, a restart) starts it again on the same conversation:
// the inbox keeps the message until it's up.
export function send(key, msg, startFn = start) {
  const dir = terminalDir(key), inbox = path.join(dir, "inbox");
  fs.mkdirSync(inbox, { recursive: true });
  writeJson(path.join(inbox, `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 6)}.json`), msg);
  if (msg.type !== "message" || running(key)) return;
  const l = readJson(path.join(dir, "live.json"), {}), s = readJson(path.join(dir, "session.json"), {});
  const cwd = s.cwd ?? l.cwd;
  if (!cwd) return;
  const session = s.session ?? l.session;
  startFn(key, [cwd, ...(session ? ["--resume", session] : []), ...(l.mode ? ["--mode", l.mode] : [])]);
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

// Appended to Claude Code's prompt: what the person reads its answers in.
const RUNTIME = "<runtime_info>In case you're asked: you are running in Kodr's chat (a herdr pane) through the Claude Agent SDK; there is no terminal the person types in. " +
  "A local image linked on its own line as ![caption](C:/absolute/path.png) shows as a picture; link other files you produce by absolute path.</runtime_info>";

export async function serve(key, cwd, opts = {}, query) {
  const dir = terminalDir(key), inbox = path.join(dir, "inbox");
  fs.mkdirSync(inbox, { recursive: true });
  let live = { pid: process.pid, cwd, state: "starting", partial: "", asking: 0, mode: opts.mode, session: opts.resume, at: Date.now() };
  let dirty = false, flushTimer = null;
  // A failed write never takes the session down: it tries again on the next flush.
  const flush = () => {
    flushTimer = null;
    if (!dirty) return;
    dirty = false;
    try { writeJson(path.join(dir, "live.json"), { ...live, at: Date.now() }); } catch { dirty = true; flushTimer ??= setTimeout(flush, 100); }
  };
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
        // Sent while Claude works: it reads the message at its next step, as in the terminal, not after the turn.
        waiting.push({ type: "user", message: { role: "user", content: content(m) }, parent_tool_use_id: null, session_id: "", ...(live.state === "working" ? { priority: "next" } : {}) });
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

  // A tool that needs the person (a permission, a question, a plan): a card in the chat, as the PermissionRequest hook
  // makes for a terminal session; the answer comes back in the hook's shape.
  let asked = 0;
  const canUseTool = async (tool, input, { signal }) => {
    const asks = path.join(dir, "asks"), id = `${Date.now()}-${process.pid}-${++asked}`;
    const req = path.join(asks, `${id}.req.json`), ans = path.join(asks, `${id}.ans.json`), end = path.join(asks, `${id}.end`);
    const close = (note, declined) => writeJson(end, { note, declined, tool, key: JSON.stringify(input ?? {}), at: Date.now() });
    writeJson(req, { id, tool, input: input ?? {}, at: Date.now() });
    set({ asking: live.asking + 1 }, true);
    try {
      for (;;) {
        if (signal?.aborted) { close("Stopped", true); return { behavior: "deny", message: "Stopped", interrupt: true }; }
        const d = readJson(ans, null)?.hookSpecificOutput?.decision;
        if (d) {
          close(askNote(tool, d), d.behavior === "deny");
          return d.behavior === "deny" ? { behavior: "deny", message: d.message || "The person declined this in the chat." }
            : { behavior: "allow", updatedInput: d.updatedInput ?? input ?? {} };
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    } finally {
      fs.rmSync(req, { force: true });
      fs.rmSync(ans, { force: true });
      set({ asking: Math.max(0, live.asking - 1) }, true);
    }
  };

  let stderrTail = "";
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
      // Claude Code's own prompt, as in the terminal, plus where its answer shows.
      systemPrompt: { type: "preset", preset: "claude_code", append: RUNTIME },
      // Thinking comes back as readable summaries (newer models send it empty otherwise): the chat shows them as thinking rows.
      thinking: { type: "adaptive", display: "summarized" },
      extraArgs: { "thinking-display": "summarized" },
      canUseTool,
      pathToClaudeCodeExecutable: opts.bin ?? claudeBin(),
      settings: fs.existsSync(settingsFile) ? settingsFile : undefined,
      mcpServers: mcp,
      env: { ...process.env, HC_TERMINAL_ID: key, KODR_SDK: "1" },
      stderr: (d) => { stderrTail = (stderrTail + d).slice(-2000); },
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
        // The finished block is in the transcript now: blocks tells the chat to read it at once, not at its next tick.
        set({ partial: "", blocks: (live.blocks ?? 0) + 1 }, true);
      } else if (m.type === "user" && !m.parent_tool_use_id) {
        set({ blocks: (live.blocks ?? 0) + 1 }, true); // a tool's result
      } else if (m.type === "result") {
        set({ state: waiting.length ? "working" : "idle", partial: "", error: m.is_error ? (m.result || m.subtype) : undefined }, true);
      }
      if (stopped && !waiting.length && live.state !== "working") break;
    }
  } catch (e) {
    set({ error: [String(e?.message ?? e), stderrTail.trim().split("\n").pop()].filter(Boolean).join(": ") }, true);
  } finally {
    clearInterval(poll);
    watcher?.close();
    clearTimeout(flushTimer);
    dirty = true;
    live = { ...live, state: "ended", partial: "", asking: 0 };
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
} else if (cmd === "terminal" && KEY.test(key ?? "")) {
  await toTerminal(key);
} else if (cmd === "open" || cmd === "here") {
  // open: from herdr's new-agent menu or Mission (a program run in a new terminal): a new chat-only session in this
  // folder, in a new tab; the launcher's terminal (and its tab) closes.
  // here: `kc` typed in a shell (the installer's shim): the same, in the shell's folder, and the shell stays.
  // The chat pane starts the daemon: closing this terminal ends everything started from it.
  const all = key?.startsWith("--") ? [key, ...rest] : rest;
  // --space <id> and --name <tab name> are the tab's (Past sessions passes the folder's space and the session's
  // title); the rest go to start.
  const tab = {}, flags = [];
  for (let i = 0; i < all.length; i++) if (all[i] === "--space" || all[i] === "--name") tab[all[i].slice(2)] = all[++i]; else flags.push(all[i]);
  const folder = key?.startsWith("--") ? undefined : key;
  const cwd = path.resolve(folder ?? process.cwd()), k = `c${Date.now().toString(36)}`;
  if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) { console.error(`kc: no folder ${cwd}`); process.exit(2); }
  const conf = readJson(path.join(HOME, "config.json"), {});
  const made = execFileSync(conf.herdrApp ?? "herdr-app", ["do", "tab.new", JSON.stringify({ name: tab.name || "Claude", ...(tab.space ? { space: tab.space } : {}), folder: cwd, mod: "kodr-chat", props: { terminal: k, start: [cwd, ...flags] } })], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let out = {};
  try { out = JSON.parse(made); writeJson(path.join(terminalDir(k), "tab.json"), out); } catch {}
  // The pane header (kodr-pane) sees a pane's name, not its props: the name says it's a chat-only session.
  if (out.pane) execFileSync(conf.herdrApp ?? "herdr-app", ["do", "pane.rename", JSON.stringify({ pane: out.pane, name: `kodr:${k}` })], { stdio: "ignore" });
  const t = cmd === "open" && process.env.HC_TERMINAL_ID;
  if (t) for (const a of ["kill", "rm"]) try { execFileSync(conf.hc ?? "hc", [a, t], { stdio: "ignore" }); } catch {}
} else if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1] ?? "")) {
  if (!key || !KEY.test(key)) { console.error("usage: kodr-agent.mjs open|here [cwd] | start|send|serve <key> ..."); process.exit(2); }
  if (cmd === "send") send(key, JSON.parse(rest[0]));
  else if (cmd === "start") start(key, rest);
  else if (cmd === "serve") await serve(key, rest[0], args(rest.slice(1)), await sdkQuery());
}

// Open in terminal: one way. Claude finishes its turn, the daemon ends, and `claude --resume` (Kodr's launch, so hooks,
// checkpoints and the Terminal | Chat switch work as for any Claude (Kodr)) goes on with the same conversation in a new
// tab in its folder. The chat pane closes.
async function toTerminal(k) {
  const dir = terminalDir(k), conf = readJson(path.join(HOME, "config.json"), {});
  const s = readJson(path.join(dir, "session.json"), null) ?? {}, l = readJson(path.join(dir, "live.json"), {});
  const session = s.session ?? l.session, cwd = s.cwd ?? l.cwd;
  if (!session || !cwd) { console.log(JSON.stringify({ ok: false, error: "This chat has no conversation yet: send a message first." })); process.exit(1); }
  send(k, { type: "stop" });
  for (let i = 0; running(k) && i < 1200; i++) await new Promise((r) => setTimeout(r, 500));
  const app = (name, a) => JSON.parse(execFileSync(conf.herdrApp ?? "herdr-app", ["do", name, JSON.stringify(a)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) || "{}");
  const launch = conf.launch ?? ["claude"];
  const out = app("tab.new", { name: "Claude", folder: cwd, argv: [...launch, "--resume", session], focus: true });
  const pane = readJson(path.join(dir, "tab.json"), {}).pane;
  if (pane) try { app("pane.close", { pane }); } catch {}
  console.log(JSON.stringify({ ok: true, ...out }));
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
  const seen = [], asked = [], prios = {};
  // A fake Claude: answers each message with streamed text, then a result; stops when the input ends.
  const fake = ({ prompt, options }) => {
    seen.push(options);
    const gen = (async function* () {
      yield { type: "system", subtype: "init", session_id: "s1", model: "haiku", permissionMode: options.permissionMode, skills: ["unslop:unslop"], slash_commands: ["clear"], plugins: [{ name: "unslop" }] };
      for await (const m of prompt) {
        prios[m.message.content] = m.priority ?? null;
        if (m.message.content === "ask") {
          // A question card: the chat's answer comes back as the tool's input.
          const r = await options.canUseTool("AskUserQuestion", { questions: [{ question: "Which?" }] }, { signal: new AbortController().signal });
          asked.push(r);
          yield { type: "result", subtype: "success", is_error: false, result: "ok" };
          continue;
        }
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
  assert.equal(seen[0].systemPrompt.preset, "claude_code"); // Claude Code's own prompt, as in the terminal
  assert.equal(readJson(path.join(dir, "live.json")).blocks, 1); // the reply landed: the chat reads it at once

  // A card: the request appears in asks/, the chat's answer file (hook-shaped) ends it with the answers.
  send(k, { type: "message", text: "ask" });
  let req = null;
  for (let i = 0; !req && i < 40; i++) { await new Promise((r) => setTimeout(r, 50)); req = fs.readdirSync(path.join(dir, "asks")).find((f) => f.endsWith(".req.json")); }
  assert.ok(req, "a card request");
  assert.equal(readJson(path.join(dir, "live.json")).asking, 1);
  // Sent while Claude works: Claude reads it at its next step, not after the turn.
  send(k, { type: "message", text: "steer" });
  await new Promise((r) => setTimeout(r, 100));
  const id = req.replace(".req.json", "");
  writeJson(path.join(dir, "asks", `${id}.ans.json`), { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedInput: { answers: { "Which?": "A" } } } } });
  for (let i = 0; !asked.length && i < 40; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(asked[0], { behavior: "allow", updatedInput: { answers: { "Which?": "A" } } });
  assert.equal(readJson(path.join(dir, "asks", `${id}.end`)).note, "Answered: A");
  for (let i = 0; !("steer" in prios) && i < 40; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(prios, { you: null, ask: null, steer: "next" });
  assert.deepEqual(fs.readdirSync(path.join(dir, "asks")).filter((f) => !f.endsWith(".end")), []);

  send(k, { type: "stop" });
  await run;
  assert.equal(readJson(path.join(dir, "live.json")).state, "ended");
  assert.equal(readJson(path.join(dir, "live.json")).asking, 0);
  assert.deepEqual(fs.readdirSync(path.join(dir, "inbox")), []);

  // A message to an ended session starts it again on the same conversation, in its folder and mode.
  const starts = [];
  writeJson(path.join(dir, "live.json"), { ...readJson(path.join(dir, "live.json")), mode: "plan" });
  send(k, { type: "interrupt" }, (...a) => starts.push(a));
  assert.equal(starts.length, 0, "only a message restarts it");
  send(k, { type: "message", text: "again" }, (...a) => starts.push(a));
  assert.deepEqual(starts, [[k, [home, "--resume", "s1", "--mode", "plan"]]]);
  // Windows: a rename over a file someone is reading (the chat polls live.json) fails with EPERM for a moment.
  // The write waits it out instead of throwing (it used to kill the daemon mid-reply); held for good, it writes in place.
  const real = fs.renameSync, f2 = path.join(home, "busy.json");
  let fails = 3;
  fs.renameSync = (...x) => { if (fails-- > 0) throw Object.assign(new Error("EPERM"), { code: "EPERM" }); return real(...x); };
  writeJson(f2, { n: 1 });
  assert.deepEqual(readJson(f2), { n: 1 });
  fs.renameSync = () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); };
  writeJson(f2, { n: 2 });
  fs.renameSync = real;
  assert.deepEqual(readJson(f2), { n: 2 });
  assert.deepEqual(fs.readdirSync(home).filter((x) => x.endsWith(".tmp")), []);
  fs.rmSync(home, { recursive: true, force: true });
  console.log("kodr-agent: ok");
}
