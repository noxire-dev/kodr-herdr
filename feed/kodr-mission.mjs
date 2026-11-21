#!/usr/bin/env node
// Mission control's data: the Rinai board (rinai.dev, over GitHub issues) for a folder's repository,
// through the `gh rinai` extension, so gh's own token is used and never handled here.
//   board <cwd>          {repo, viewer, columns:{future,todo,ongoing,in-review,blocked,done:[card]}, cycle:{open:[N], ...}, truncated}
//                        (`gh rinai api GET /board`: one read; cards carry `waiting` when it's on you)
//   brief <cwd> N        {brief}  the issue as its brief, from its Description on (what a person reads)
//   claim <cwd> N        {ok}     Ongoing, assigned to you
//   move <cwd> N COLUMN  {ok}
// Every answer is one JSON line; failures are {"error": "..."} with what to do about it.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const gh = (cwd, args) => new Promise((resolve, reject) => {
  execFile("gh", ["rinai", ...args], { cwd, maxBuffer: 32 << 20, timeout: 60_000, windowsHide: true }, (err, stdout, stderr) => {
    if (err) reject(new Error(explain(String(stderr || err.message))));
    else resolve(stdout);
  });
});

// gh's and gh rinai's failures, said as what the person can do.
export function explain(msg) {
  const m = msg.trim();
  if (/ENOENT|not recognized|command not found/i.test(m) && !/rinai/.test(m)) return "GitHub CLI (gh) isn't installed.";
  if (/unknown command "rinai"|extension.*not found/i.test(m)) return "Rinai isn't installed: gh extension install noxire-dev/gh-rinai";
  if (/not in a repository/i.test(m)) return "This folder isn't a GitHub repository.";
  if (/gh auth login|not logged in/i.test(m)) return "GitHub CLI isn't signed in: gh auth login";
  return m.replace(/^gh rinai: /, "").split("\n")[0] || "gh rinai failed";
}

// The brief from its Description on: the instructions before it are for agents.
export const forPerson = (brief) => {
  const i = brief.indexOf("\n## Description");
  return i < 0 ? brief : brief.slice(i + 1);
};

async function main([verb, cwd, n, col]) {
  if (verb === "board") return JSON.parse(await gh(cwd, ["api", "GET", "/board"]));
  if (!/^\d+$/.test(n ?? "")) return { error: "usage: kodr-mission.mjs board|brief|claim|move <cwd> [N] [COLUMN]" };
  if (verb === "brief") return { brief: forPerson(await gh(cwd, ["brief", n])) };
  if (verb === "claim") { await gh(cwd, ["claim", n]); return { ok: true }; }
  if (verb === "move" && ["future", "todo", "ongoing", "in-review", "blocked", "done"].includes(col)) { await gh(cwd, ["move", n, col]); return { ok: true }; }
  return { error: `unknown: ${verb} ${col ?? ""}`.trim() };
}

if (process.argv[2] === "--self-check") {
  assert.equal(forPerson("# #1 T\n\n## How to work this task\nx\n## Description\nbody"), "## Description\nbody");
  assert.equal(explain("gh rinai: not in a repository; pass -R OWNER/REPO\n"), "This folder isn't a GitHub repository.");
  assert.equal(explain('unknown command "rinai" for "gh"'), "Rinai isn't installed: gh extension install noxire-dev/gh-rinai");
  console.log("mission: ok");
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((v) => process.stdout.write(JSON.stringify(v)))
    .catch((e) => process.stdout.write(JSON.stringify({ error: String(e?.message ?? e) })));
}
