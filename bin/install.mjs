#!/usr/bin/env node
// Installs Kodr into herdr-app: the mods, the theme, and a Claude settings file with Kodr's hooks.
// Claude reads the hooks only when started with `claude --settings ~/.kodr-herdr/claude-settings.json`,
// so the user's own ~/.claude/settings.json is never touched.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..").replace(/\\/g, "/");
const home = path.join(os.homedir(), ".kodr-herdr");
const app = process.env.HERDR_APP_HOME ?? path.join(os.homedir(), ".config", "herdr-app");
const node = process.execPath.replace(/\\/g, "/");

function which(cmd) {
  try {
    return execFileSync(process.platform === "win32" ? "where" : "which", [cmd], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split(/\r?\n/)[0].trim();
  } catch { return null; }
}
const herdrApp = which("herdr-app") ?? (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "herdr-app", "herdr-app.exe")) ?? "herdr-app";
const hc = which("hc") ?? (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "herdr-core", "hc.exe")) ?? "hc";

const hook = (event, timeout) => ({ type: "command", command: `"${node}" "${root}/hooks/kodr-hook.mjs" ${event}`, timeout });
const settings = {
  env: { KODR_HC: hc.replace(/\\/g, "/") },
  hooks: {
    SessionStart: [{ hooks: [hook("session", 10)] }],
    PermissionRequest: [{ hooks: [hook("ask", 1800)] }],
    Stop: [{ hooks: [hook("stop", 60)] }],
  },
};

fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(path.join(home, "claude-settings.json"), JSON.stringify(settings, null, 2));
fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ root, node, herdrApp: herdrApp.replace(/\\/g, "/"), hc: hc.replace(/\\/g, "/") }, null, 2));
for (const mod of ["kodr-chat", "kodr-review", "kodr-pane"]) {
  const to = path.join(app, "mods", mod);
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(path.join(root, "mod", mod), to, { recursive: true });
}
fs.cpSync(path.join(root, "herdr", "themes", "kodr-zed.json"), path.join(app, "themes", "kodr-zed.json"));
// The kodr layout is Kodr's own (main stays the person's): replaced on every install.
fs.cpSync(path.join(root, "herdr", "layout-kodr.json"), path.join(app, "layouts", "kodr.json"));

// Bypass is offered in the mode menu (the Shift+Tab cycle) but never the default.
const launch = ["claude", "--settings", path.join(home, "claude-settings.json").replace(/\\/g, "/"), "--allow-dangerously-skip-permissions"];

// "Claude (Kodr)" in herdr's own new-agent menu: an entry added to the person's programs.json,
// whose other entries are kept as they are.
const programsFile = path.join(app, "programs.json");
let programs = {};
try { programs = JSON.parse(fs.readFileSync(programsFile, "utf8")); } catch {}
programs.programs = { ...(programs.programs ?? {}), "claude-kodr": { name: "Claude (Kodr)", icon: "icons/claude.svg", tint: true, color: "#d97757", run: launch } };
fs.writeFileSync(programsFile, JSON.stringify(programs, null, 2));

// Kodr's keys, only while the kodr layout shows, and only where the person hasn't bound the key there.
const KEYS = { "ctrl-shift-j": "kodr-pane.toggle", "ctrl-shift-r": "kodr-pane.review", "ctrl-shift-m": "kodr-chat.modes" };
const keysFile = path.join(app, "keys.json");
let keys = null;
try { keys = JSON.parse(fs.readFileSync(keysFile, "utf8")); } catch {}
if (keys) {
  const section = (keys["layout:kodr"] ??= {});
  const added = Object.entries(KEYS).filter(([k]) => !(k in section) && !(k in (keys.global ?? {})));
  for (const [k, v] of added) section[k] = v;
  if (added.length) fs.writeFileSync(keysFile, JSON.stringify(keys, null, 2));
  for (const [k] of Object.entries(KEYS).filter(([k]) => !added.some(([a]) => a === k) && section[k] !== KEYS[k])) console.log(`key ${k} is already yours; Kodr left it`);
}
console.log(`installed. Start a Kodr session in herdr:\n  herdr-app do tab.new '${JSON.stringify({ name: "claude", argv: launch })}'`);
