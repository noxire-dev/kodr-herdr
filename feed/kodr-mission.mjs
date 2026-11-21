#!/usr/bin/env node
// Mission control's data: the Rinai board (rinai.dev, over GitHub issues) for a folder's repository,
// through the `gh rinai` extension, so gh's own token is used and never handled here.
//   board <cwd>          {repo, viewer, columns:{future,todo,ongoing,in-review,blocked,done:[card]}, cycle:{open:[N], ...}, truncated}
//                        (`gh rinai api GET /board`: one read; cards carry `waiting` when it's on you)
//   brief <cwd> N        {brief}  the issue as its brief, from its Description on (what a person reads)
//   claim <cwd> N        {ok}     Ongoing, assigned to you
//   move <cwd> N COLUMN  {ok}
//   worktrees <cwd>      {worktrees:[{n, branch, path}]}  the repo's checkouts on rinai/<N>-… branches
//   worktree <cwd> N TITLE  {n, branch, path, made}  the card's checkout, made if missing: branch rinai/<N>-<title>
//                        from the default branch (origin/HEAD, fetched), at <worktrees.directory>/<repo>/<branch slug>
//                        like Herdr's New worktree (settings.json "worktrees.directory", default ~/.herdr/worktrees)
//   unworktree <cwd> PATH   {ok}  git worktree remove (refuses one with changes; the branch stays)
// Every answer is one JSON line; failures are {"error": "..."} with what to do about it.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const gh = (cwd, args) => new Promise((resolve, reject) => {
  execFile("gh", ["rinai", ...args], { cwd, maxBuffer: 32 << 20, timeout: 60_000, windowsHide: true }, (err, stdout, stderr) => {
    if (err) reject(new Error(explain(String(stderr || err.message))));
    else resolve(stdout);
  });
});

const git = (cwd, args) => new Promise((resolve, reject) => {
  execFile("git", args, { cwd, maxBuffer: 8 << 20, timeout: 600_000, windowsHide: true }, (err, stdout, stderr) => {
    if (err) reject(new Error(String(stderr || err.message).trim().split("\n").pop() || "git failed"));
    else resolve(stdout.trim());
  });
});

// Herdr's folder name for a branch (mods/worktree slug, minus its hash fallback: ours always has a number).
export const slug = (branch) => branch.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
// rinai/246-agents-tab-delete-a-chat: the number, then up to five words of the title.
export const branchFor = (n, title) => `rinai/${n}-${title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 5).join("-")}`.replace(/-$/, "");
// `git worktree list --porcelain` → the checkouts on rinai/<N>-… branches.
export function parseWorktrees(text) {
  return text.replace(/\r/g, "").split("\n\n").flatMap((block) => {
    const wt = /^worktree (.+)$/m.exec(block)?.[1], br = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    const n = /^rinai\/(\d+)(?:-|$)/.exec(br ?? "")?.[1];
    return wt && n ? [{ n: Number(n), branch: br, path: wt }] : [];
  });
}
function worktreeRoot() {
  let dir = "~/.herdr/worktrees";
  try { dir = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".config", "herdr-app", "settings.json"), "utf8")).worktrees?.directory || dir; } catch {}
  dir = dir.replace(/\\/g, "/");
  if (dir === "~" || dir.startsWith("~/")) dir = os.homedir().replace(/\\/g, "/") + dir.slice(1);
  return dir.replace(/\/+$/, "");
}

async function worktree(cwd, n, title) {
  const existing = parseWorktrees(await git(cwd, ["worktree", "list", "--porcelain"])).find((w) => w.n === Number(n));
  if (existing) return { ...existing, made: false };
  const common = await git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const main = common.endsWith("/.git") ? common.slice(0, -5) : common;
  const branch = branchFor(n, title);
  const dir = `${worktreeRoot()}/${main.split("/").pop()}/${slug(branch)}`;
  const known = await git(main, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).then(() => true, () => false);
  if (known) await git(main, ["worktree", "add", dir, branch]);
  else {
    // Start from the default branch as the remote has it, not from whatever this checkout is on.
    let base = await git(main, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).catch(() => null);
    if (base) await git(main, ["fetch", "--quiet", "origin", base.replace(/^origin\//, "")]).catch(() => {});
    await git(main, ["worktree", "add", "-b", branch, dir, base ?? "HEAD"]);
  }
  return { n: Number(n), branch, path: dir, made: true };
}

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
  if (verb === "worktrees") return { worktrees: parseWorktrees(await git(cwd, ["worktree", "list", "--porcelain"])) };
  if (verb === "unworktree") { await git(cwd, ["worktree", "remove", n]); return { ok: true }; }
  if (!/^\d+$/.test(n ?? "")) return { error: "usage: kodr-mission.mjs board|worktrees|brief|claim|move|worktree|unworktree <cwd> [N|PATH] [COLUMN|TITLE]" };
  if (verb === "worktree") return await worktree(cwd, n, col ?? "");
  if (verb === "brief") return { brief: forPerson(await gh(cwd, ["brief", n])) };
  if (verb === "claim") { await gh(cwd, ["claim", n]); return { ok: true }; }
  if (verb === "move" && ["future", "todo", "ongoing", "in-review", "blocked", "done"].includes(col)) { await gh(cwd, ["move", n, col]); return { ok: true }; }
  return { error: `unknown: ${verb} ${col ?? ""}`.trim() };
}

if (process.argv[2] === "--self-check") {
  assert.equal(forPerson("# #1 T\n\n## How to work this task\nx\n## Description\nbody"), "## Description\nbody");
  assert.equal(explain("gh rinai: not in a repository; pass -R OWNER/REPO\n"), "This folder isn't a GitHub repository.");
  assert.equal(explain('unknown command "rinai" for "gh"'), "Rinai isn't installed: gh extension install noxire-dev/gh-rinai");
  assert.equal(branchFor(246, "Agents tab: delete a chat!"), "rinai/246-agents-tab-delete-a-chat");
  assert.equal(branchFor(7, "Ünïcode — only"), "rinai/7-n-code-only");
  assert.equal(slug("rinai/246-agents-tab"), "rinai-246-agents-tab");
  assert.deepEqual(parseWorktrees("worktree C:/r\nHEAD 1\nbranch refs/heads/main\n\nworktree C:/w/r/rinai-12-x\nHEAD 2\nbranch refs/heads/rinai/12-x\n\nworktree C:/d\nHEAD 3\ndetached\n"),
    [{ n: 12, branch: "rinai/12-x", path: "C:/w/r/rinai-12-x" }]);
  console.log("mission: ok");
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((v) => process.stdout.write(JSON.stringify(v)))
    .catch((e) => process.stdout.write(JSON.stringify({ error: String(e?.message ?? e) })));
}
