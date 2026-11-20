#!/usr/bin/env node
// Kodr's side of the YAP daemon (127.0.0.1:$YAP_PORT or 4170, token in ~/.yap/token), for the chat mod:
//   peers <cwd> <session>                    who else works in this repo, the claims, and this session's own entry
//   say <cwd> <to> <text> [--re id] [--question|--blocker]   a message from the person to a session
// Prints JSON: { ok, ... } or { down: true } when no daemon answers.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const url = `http://127.0.0.1:${process.env.YAP_PORT ?? 4170}`;
const out = (v) => { process.stdout.write(JSON.stringify(v)); process.exit(0); };

async function call(verb, body) {
  let token;
  try { token = fs.readFileSync(path.join(process.env.YAP_HOME ?? path.join(os.homedir(), ".yap"), "token"), "utf8").trim(); } catch { out({ down: true }); }
  let res;
  try {
    res = await fetch(`${url}/yap/${verb}`, { method: "POST", headers: { "content-type": "application/json", "x-yap-token": token }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000) });
  } catch { out({ down: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) out({ error: data?.error ?? `yap answered ${res.status}` });
  return data;
}

const [verb, cwd, ...rest] = process.argv.slice(2);
if (!cwd) out({ error: "no cwd" });
if (verb === "peers") {
  const session = rest[0] ?? "";
  const [all, claims] = await Promise.all([call("sessions", { cwd }), call("claims", { cwd })]);
  const self = all.find((p) => session && p.id.startsWith(session)) ?? null;
  const peers = all.filter((p) => p !== self).map((p) => ({
    id: p.id.slice(0, 8), name: p.name || p.id.slice(0, 8), doing: p.doing ?? "", at: p.at, files: p.files.length,
    conflicts: p.conflicts ?? [], unanswered: (p.unanswered ?? []).length,
  }));
  out({ ok: true, peers, claims: claims.map((c) => ({ name: c.name || c.session.slice(0, 8), path: c.path, why: c.why, mine: Boolean(self && c.session === self.id) })),
    self: self && { name: self.name || self.id.slice(0, 8), conflicts: self.conflicts ?? [], unanswered: self.unanswered ?? [] } });
} else if (verb === "say") {
  const [to, ...words] = rest;
  const opts = {};
  const text = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i] === "--re") opts.re = words[++i];
    else if (words[i] === "--question" || words[i] === "--blocker") opts.kind = words[i].slice(2);
    else text.push(words[i]);
  }
  const r = await call("say", { cwd, text: text.join(" "), ...(to && to !== "everyone" ? { to: to.replace(/^@/, "") } : {}), ...opts });
  out({ ok: true, to: r.to ?? [], woke: r.woke ?? [] });
} else out({ error: `unknown verb ${verb}` });
