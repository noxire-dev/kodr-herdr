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
//   review <worktree> N  {ok}  starts a read-only Claude (claude -p, detached) on the branch's diff against the
//                        default branch; it writes <worktree's git dir>/kodr-review.json, which `worktrees` reports
//                        as each checkout's `review`: running | done {findings, summary, head} | error. Never edits or merges.
//                        Model: KODR_REVIEW_MODEL, else config.json "reviewModel", else Claude's default.
//   pr <worktree> N TITLE  {number, url, head}  after a clean review of HEAD: pushes the branch and opens a PR into the
//                        default branch that closes #N (or reuses the open one); kept in <git dir>/kodr-pr.json
//   merge <worktree>     {merged}  gh pr merge --squash --match-head-commit HEAD, only when that PR holds the reviewed commit
// Every answer is one JSON line; failures are {"error": "..."} with what to do about it.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { mergeStep } from "../mod/kodr-mission/board.js";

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
    const n = /^rinai\/(\d+)(?:-|$)/.exec(br ?? "")?.[1], head = /^HEAD (\w+)$/m.exec(block)?.[1];
    return wt && n ? [{ n: Number(n), branch: br, path: wt, head }] : [];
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

// ---- review before merge

const REVIEW_TOOLS = ["Read", "Grep", "Glob", "Bash(git diff:*)", "Bash(git log:*)", "Bash(git show:*)", "Bash(git status:*)", "Bash(gh rinai brief:*)"];
const FINDINGS = {
  type: "object",
  required: ["summary", "findings"],
  properties: {
    summary: { type: "string", description: "One sentence: is this branch ready to merge, and why." },
    findings: { type: "array", items: { type: "object", required: ["level", "file", "what", "fix"], properties: {
      level: { enum: ["blocker", "major", "minor"] }, file: { type: "string" }, line: { type: "integer" },
      what: { type: "string" }, fix: { type: "string" } } } },
  },
};
export const reviewPrompt = (n, base) => [
  `You review the work on this branch (Rinai issue #${n}) before it can merge. Read only: never edit files, commit or push.`,
  `- Read the task with \`gh rinai brief ${n}\`, then the diff with \`git diff ${base}...HEAD\` and the files it touches.`,
  `- Each finding has a level: blocker (wrong, breaks something, or unsafe), major (should be fixed before merging), minor (a nit or a later improvement).`,
  `- Be concrete: file, line, what is wrong and what to do instead. No praise, no summary of the diff. No findings is a fine answer.`,
  `- Something the task asked for and the diff doesn't do is a finding.`,
].join("\n");

// The state file, as the card shows it: a running review whose process is gone has stopped; a done one
// for an older commit is stale.
export function reviewState(s, head, alive) {
  if (!s) return null;
  if (s.state === "running" && !alive(s.pid)) return { ...s, state: "error", error: "The review stopped before it finished." };
  if (s.state === "done") {
    const fix = s.findings.filter((f) => f.level !== "minor").length;
    return { ...s, fix, stale: Boolean(head && s.head && s.head !== head) };
  }
  return s;
}
const alive = (pid) => { try { return Boolean(pid) && process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; } };
const stateFile = async (wt) => path.join(await git(wt, ["rev-parse", "--absolute-git-dir"]), "kodr-review.json");
const readState = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

// origin's default branch when there is one, else a local main or master.
async function baseOf(wt) {
  const remote = await git(wt, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).catch(() => null);
  if (remote) return remote;
  for (const b of ["main", "master"]) if (await git(wt, ["rev-parse", "--verify", "--quiet", b]).then(() => true, () => false)) return b;
  throw new Error("No default branch to review against (no origin/HEAD, main or master).");
}

async function startReview(wt, n) {
  const file = await stateFile(wt);
  const now = readState(file);
  if (now?.state === "running" && alive(now.pid)) return { error: "A review is already running." };
  const env = { ...process.env };
  delete env.HC_TERMINAL_ID; // Kodr's hooks stay out of the reviewer's session
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "review-run", wt, n],
    { cwd: wt, env, detached: true, stdio: "ignore", windowsHide: true });
  fs.writeFileSync(file, JSON.stringify({ state: "running", pid: child.pid, at: Date.now() }));
  child.unref();
  return { ok: true };
}

async function runReview(wt, n) {
  const file = await stateFile(wt), at = Date.now();
  const write = (s) => fs.writeFileSync(file, JSON.stringify({ ...s, at, ms: Date.now() - at }));
  try {
    const base = await baseOf(wt), head = await git(wt, ["rev-parse", "HEAD"]);
    const dirty = Boolean(await git(wt, ["status", "--porcelain"]));
    if (!(await git(wt, ["diff", "--stat", `${base}...HEAD`]))) {
      return write({ state: "done", base, head, dirty, empty: true, findings: [], summary: `No commits on this branch beyond ${base} yet.` });
    }
    let model = process.env.KODR_REVIEW_MODEL;
    try { model ??= JSON.parse(fs.readFileSync(path.join(os.homedir(), ".kodr-herdr", "config.json"), "utf8")).reviewModel; } catch {}
    const args = ["-p", reviewPrompt(n, base), "--output-format", "json", "--json-schema", JSON.stringify(FINDINGS),
      "--permission-mode", "dontAsk", "--allowedTools", ...REVIEW_TOOLS, "--disallowedTools", "Edit", "Write", "NotebookEdit",
      ...(model ? ["--model", model] : [])];
    const out = await new Promise((resolve, reject) => execFile("claude", args, { cwd: wt, maxBuffer: 32 << 20, timeout: 20 * 60_000, windowsHide: true },
      (err, stdout, stderr) => (err && !stdout ? reject(new Error(String(stderr || err.message).trim().split("\n").pop())) : resolve(stdout))));
    const r = JSON.parse(out), got = r.structured_output;
    if (!got?.findings) throw new Error(r.result ? String(r.result).slice(0, 300) : "The reviewer gave no findings.");
    write({ state: "done", base, head, dirty, findings: got.findings, summary: got.summary ?? "", cost: r.total_cost_usd });
  } catch (e) {
    write({ state: "error", error: String(e?.message ?? e) });
  }
}

async function worktreesWithReviews(cwd) {
  const list = parseWorktrees(await git(cwd, ["worktree", "list", "--porcelain"]));
  return Promise.all(list.map(async (w) => {
    try {
      const dir = path.dirname(await stateFile(w.path));
      return { ...w, review: reviewState(readState(path.join(dir, "kodr-review.json")), w.head, alive), pr: readState(path.join(dir, "kodr-pr.json")) };
    } catch { return w; }
  }));
}

// ---- push + PR, then merge (squash, pinned to the reviewed commit). Both refuse unless mergeStep allows.

const ghPlain = (cwd, args) => new Promise((resolve, reject) => {
  execFile("gh", args, { cwd, maxBuffer: 8 << 20, timeout: 120_000, windowsHide: true }, (err, stdout, stderr) => {
    if (err) reject(new Error(explain(String(stderr || err.message))));
    else resolve(stdout.trim());
  });
});

async function where(wt) {
  const dir = path.dirname(await stateFile(wt)), head = await git(wt, ["rev-parse", "HEAD"]);
  const review = reviewState(readState(path.join(dir, "kodr-review.json")), head, alive);
  const prPath = path.join(dir, "kodr-pr.json");
  return { head, review, prPath, pr: readState(prPath), step: mergeStep(review, readState(prPath), head) };
}

export const prBody = (n, review) =>
  `Closes #${n}\n\nReviewed by Kodr at ${review.head.slice(0, 7)}: ${review.summary || "no findings to fix."}` +
  (review.findings?.length ? `\n\nMinor, left for later:\n${review.findings.map((f) => `- ${f.file}${f.line ? `:${f.line}` : ""}: ${f.what}`).join("\n")}` : "");

async function openPr(wt, n, title) {
  const w = await where(wt);
  if (w.step !== "open" && w.step !== "push") return { error: "Open a PR after a clean review of the latest commit." };
  const branch = await git(wt, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const base = (await baseOf(wt)).replace(/^origin\//, "");
  await git(wt, ["push", "-u", "origin", branch]);
  let pr = w.pr;
  if (!pr) {
    // One made outside Kodr for this branch is used as it is.
    const found = JSON.parse(await ghPlain(wt, ["pr", "list", "--head", branch, "--state", "open", "--json", "number,url"]) || "[]")[0];
    if (found) pr = { number: found.number, url: found.url, base };
    else {
      const url = await ghPlain(wt, ["pr", "create", "--base", base, "--head", branch, "--title", title || branch, "--body", prBody(n, w.review)]);
      pr = { number: Number(/\/pull\/(\d+)/.exec(url)?.[1]), url: url.split("\n").pop(), base };
    }
  }
  pr = { ...pr, head: w.head, at: Date.now() };
  fs.writeFileSync(w.prPath, JSON.stringify(pr));
  return pr;
}

async function mergePr(wt) {
  const w = await where(wt);
  const why = { push: "The PR is behind this branch: push first.", open: "Open a PR first.", merged: "Already merged.",
    review: "Merge needs a clean review of the latest commit." };
  if (w.step !== "merge") return { error: why[w.step] };
  await ghPlain(wt, ["pr", "merge", String(w.pr.number), "--squash", "--match-head-commit", w.head]);
  const pr = { ...w.pr, merged: true, mergedAt: Date.now() };
  fs.writeFileSync(w.prPath, JSON.stringify(pr));
  return pr;
}

// gh's and gh rinai's failures, said as what the person can do.
export function explain(msg) {
  const m = msg.trim();
  if (/ENOENT|not recognized|command not found/i.test(m) && !/rinai/.test(m)) return "GitHub CLI (gh) isn't installed.";
  if (/unknown command "rinai"|extension.*not found/i.test(m)) return "Rinai isn't installed: gh extension install noxire-dev/gh-rinai";
  if (/not in a repository/i.test(m)) return "This folder isn't a GitHub repository.";
  if (/point to a known GitHub host/i.test(m)) return "This repository's remote isn't on GitHub, so there's no PR to open.";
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
  if (verb === "worktrees") return { worktrees: await worktreesWithReviews(cwd) };
  if (verb === "review-run") { await runReview(cwd, n); return { ok: true }; }
  if (verb === "review" && /^\d+$/.test(n ?? "")) return await startReview(cwd, n);
  if (verb === "pr" && /^\d+$/.test(n ?? "")) return await openPr(cwd, n, col);
  if (verb === "merge") return await mergePr(cwd);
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
  assert.equal(explain("None of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`"),
    "This repository's remote isn't on GitHub, so there's no PR to open.");
  assert.equal(branchFor(246, "Agents tab: delete a chat!"), "rinai/246-agents-tab-delete-a-chat");
  assert.equal(branchFor(7, "Ünïcode — only"), "rinai/7-n-code-only");
  assert.equal(slug("rinai/246-agents-tab"), "rinai-246-agents-tab");
  assert.deepEqual(parseWorktrees("worktree C:/r\nHEAD 1\nbranch refs/heads/main\n\nworktree C:/w/r/rinai-12-x\nHEAD 2\nbranch refs/heads/rinai/12-x\n\nworktree C:/d\nHEAD 3\ndetached\n"),
    [{ n: 12, branch: "rinai/12-x", path: "C:/w/r/rinai-12-x", head: "2" }]);
  // review states as the card sees them
  const up = () => true, gone = () => false;
  assert.equal(reviewState(null, "a", up), null);
  assert.equal(reviewState({ state: "running", pid: 1 }, "a", up).state, "running");
  assert.equal(reviewState({ state: "running", pid: 1 }, "a", gone).state, "error");
  const done = { state: "done", head: "a", findings: [{ level: "minor" }, { level: "blocker" }, { level: "major" }] };
  assert.deepEqual([reviewState(done, "a", up).fix, reviewState(done, "a", up).stale], [2, false]);
  assert.equal(reviewState(done, "b", up).stale, true);
  assert.equal(reviewState({ state: "done", head: "a", findings: [{ level: "minor" }] }, "a", up).fix, 0);
  assert.match(reviewPrompt(7, "origin/main"), /gh rinai brief 7[\s\S]*git diff origin\/main\.\.\.HEAD/);
  assert.match(prBody(7, { head: "abcdef123", summary: "Ready.", findings: [{ file: "a.js", line: 3, what: "nit" }] }),
    /^Closes #7\n\nReviewed by Kodr at abcdef1: Ready\.[\s\S]*- a\.js:3: nit$/);
  console.log("mission: ok");
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((v) => process.stdout.write(JSON.stringify(v)))
    .catch((e) => process.stdout.write(JSON.stringify({ error: String(e?.message ?? e) })));
}
