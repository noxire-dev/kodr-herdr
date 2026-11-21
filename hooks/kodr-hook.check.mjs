// node hooks/kodr-hook.check.mjs
// A Claude started inside a Kodr terminal by a tool (claude -p, the SDK) inherits HC_TERMINAL_ID. Its hooks
// must leave the terminal alone, or the chat starts following that run instead of the terminal's Claude.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { terminalDir } from "../lib/store.mjs";

const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), "kodr-hook.mjs");
const t = `hookcheck-${process.pid}`, dir = terminalDir(t);
const session = (id, entry) => execFileSync(process.execPath, [hook, "session"], {
  input: JSON.stringify({ session_id: id, transcript_path: `/x/${id}.jsonl`, cwd: dir }),
  env: { ...process.env, HC_TERMINAL_ID: t, CLAUDE_CODE_ENTRYPOINT: entry },
});
try {
  session("real", "cli");
  session("nested", "sdk-cli");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "session.json"), "utf8")).session, "real");
  console.log("hook: ok");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
