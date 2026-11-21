// Mission control, in the kodr layout's side panel beside Files and Changes (the Mission button in the
// tab bar, or Ctrl+Shift+G): the Rinai board (rinai.dev, over GitHub issues) of the shown space's
// repository, grouped by column, each card with the Claude working on it. A filter and chips (All,
// Cycle, Waiting on you, Mine) narrow it. A card opens in the panel: its agent (Go to) or Start
// (claims it, makes its worktree, a branch rinai/<N>-... off the default branch, then a Claude in a
// space for it told to read the brief with gh rinai brief N), its worktree (Open, Remove), Move, the
// brief. An agent is tied to its card by a terminal label set at Start (rinai.issue = owner/repo#N);
// Rinai itself only records the claim (assignee + Ongoing).
// Data: feed/kodr-mission.mjs (gh rinai); grouping and the space's real folder: board.js.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input } from "gpui-base";
import { lanes, folderOf, mergeStep } from "./board.js";
import { spaces, panes, agents, terminals, home, readTextFile, exec, hc, run, theme, nextCommand } from "herdr";

const icon = (name) => `mods/kodr-mission/${name}.svg`;
const LABEL = "rinai.issue";
const COLUMNS = [["todo", "Todo"], ["ongoing", "Ongoing"], ["in-review", "In review"], ["blocked", "Blocked"], ["future", "Future"], ["done", "Done"]];
const COLUMN = Object.fromEntries(COLUMNS);
const ORDER = ["blocked", "ongoing", "in-review", "todo", "future", "done"]; // attention first
const FILTERS = [["all", "All"], ["cycle", "Cycle"], ["waiting", "Waiting on you"], ["mine", "Mine"]];
const PRIORITY = { urgent: "blocked", high: "working" };
const STATUS = { working: "Claude working", blocked: "Claude needs you", done: "Claude finished", idle: "Claude idle" };
const REFRESH_MS = 60_000;
const ago = (at) => {
  const s = Math.max(0, (Date.now() - at) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
};

// A worktree's review in a card row's second line.
const reviewLine = (r) => !r ? "worktree" : r.state === "running" ? "reviewing" : r.state === "error" ? "review failed"
  : r.stale ? "review out of date" : r.fix ? `review: ${r.fix} to fix` : "reviewed clean";
const LEVEL = { blocker: "blocked", major: "working", minor: "dim" };

// Same folder, whichever slashes and case Herdr and git each use.
const norm = (p) => (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const same = (a, b) => norm(a) === norm(b);

export default class KodrMission extends View {
  init(_props, cx) {
    this.folder = null; // the folder the board is for
    this.board = null;
    this.worktrees = []; // the repo's checkouts on rinai/<N>-… branches: {n, branch, path}
    this.error = null;
    this.loading = false;
    this.at = 0;
    this.selected = null; // the open card's number
    this.briefs = new Map(); // number → brief text | {error}
    this.filter = "all";
    this.closed = new Set(["future", "done"]); // folded groups
    this.busy = null; // "start" | "move:<col>" while it runs
    this.note = null; // the last action's failure
    this.query = InputState.new({ placeholder: "Filter cards" });
    this.query.on("change", (_e, cx) => cx.notify());
    cx.spawn(async (cx) => {
      this.config = JSON.parse((await readTextFile(`${home()}/.kodr-herdr/config.json`).catch(() => null)) ?? "null");
      this.tick(cx);
    });
    cx.timer.every(2000, (cx) => this.tick(cx));
    // "kodr-mission.open-<N>" opens that card, "kodr-mission.board" goes back (keys, scripts, agents).
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand(), n = /^open-(\d+)$/.exec(c)?.[1];
        if (n) { this.wanted = Number(n); if (this.board) { this.open(this.wanted, cx); this.wanted = null; } }
        else if (c === "board") { this.wanted = null; this.open(null, cx); }
      }
    });
  }

  space() { return spaces().find((w) => w.active && !w.machine) ?? null; }

  // Follow the shown space; reread its board every minute.
  tick(cx) {
    if (!this.config) return;
    const folder = folderOf(this.space(), panes());
    if (folder !== this.folder) {
      // A card's worktree space shows the same board: keep the board and the open card until the
      // new folder's board turns out to be another repo's.
      this.folder = folder;
      this.error = null; this.note = null;
      if (folder) this.load(cx);
      else { this.board = null; this.selected = null; }
      cx.notify();
    } else if (folder && !this.loading && Date.now() - this.at > REFRESH_MS) this.load(cx);
    else if (this.worktrees.some((w) => w.review?.state === "running") || (this.selected != null && this.worktreeFor(this.selected))) this.loadWorktrees(cx);
    else cx.notify(); // agent status and "updated" stay current
  }

  // Only the checkouts and their reviews: cheap, so it runs every tick while a review is going or a card
  // with a worktree is open (a new commit there makes its review stale).
  loadWorktrees(cx) {
    const folder = this.folder;
    if (this.wtLoading) return;
    this.wtLoading = true;
    cx.spawn(async (cx) => {
      try { const wt = await this.feed("worktrees", folder); if (folder === this.folder) this.worktrees = wt.worktrees; } catch {}
      this.wtLoading = false;
      cx.notify();
    });
  }

  // A read-only Claude on the branch's diff (feed/kodr-mission.mjs review); the card shows what it finds.
  review(wt, cx) {
    if (this.busy) return;
    this.busy = "review"; this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await this.feed("review", wt.path, String(wt.n)); wt.review = { state: "running", at: Date.now() }; this.loadWorktrees(cx); }
      catch (e) { this.note = `Didn't start the review: ${String(e?.message ?? e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  // Push the branch and open its PR (or bring the PR up to the reviewed commit); then merge it.
  ship(verb, card, wt, cx) {
    if (this.busy) return;
    this.busy = verb; this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        wt.pr = await this.feed(...(verb === "merge" ? ["merge", wt.path] : ["pr", wt.path, String(card.number), card.title]));
        this.loadWorktrees(cx);
        if (verb === "merge") this.load(cx); // the board sees the PR merged and the issue closed
      } catch (e) { this.note = `${verb === "merge" ? "Didn't merge" : "Didn't open the PR"}: ${String(e?.message ?? e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  // The last step, after the review: Open PR, Push to PR, Merge, Merged. Every click is the person's.
  mergeView(t, card, wt) {
    const step = mergeStep(wt.review, wt.pr, wt.head), pr = wt.pr, busy = Boolean(this.busy);
    const box = v_flex().mt(4).gap(8).px(12).py(10).rounded(4).border_1().border_color(t.border);
    const head = (label, color = t.foreground) => h_flex().gap(8).items_center().child(div().flex_1().text_size(12.5).text_color(color).child(label));
    const web = pr?.url ? this.button("m-pr-web", "View PR", t, "plain", () => exec("explorer", [pr.url]).catch(() => {})) : null;
    const hint = (text) => div().text_size(11.5).text_color(t.dim).child(text);
    if (step === "merged") return box.child(head(`Merged PR #${pr.number} into ${pr.base ?? "the default branch"}`, t.done).when(Boolean(web), (el) => el.child(web))
        .when(card.column !== "done", (el) => el.child(this.button("m-done", this.busy === "move:done" ? "Moving…" : "Move to Done", t, "primary", (cx) => this.move(card, "done", cx), busy))))
      .child(hint("The worktree can go now: Remove, above. The branch stays."));
    if (step === "review") return box.child(head(pr ? `PR #${pr.number}` : "Merge", t.muted).when(Boolean(web), (el) => el.child(web)))
      .child(hint(pr ? "Merging waits for a clean review of the latest commit." : "Opens after a clean review of the latest commit: Kodr pushes the branch and opens a PR that closes the issue."));
    if (step === "empty") return box.child(head("Nothing to merge yet", t.muted)).child(hint("The branch has no commits beyond the default branch."));
    if (step === "open") return box.child(head("Ready to merge").child(this.button("m-pr", this.busy === "pr" ? "Opening…" : "Open PR", t, "primary", (cx) => this.ship("pr", card, wt, cx), busy)))
      .child(hint(`Pushes ${wt.branch} and opens a PR into the default branch that closes #${card.number}.`));
    if (step === "push") return box.child(head(`PR #${pr.number} is behind this branch`).when(Boolean(web), (el) => el.child(web))
        .child(this.button("m-push", this.busy === "pr" ? "Pushing…" : "Push to PR", t, "primary", (cx) => this.ship("pr", card, wt, cx), busy)))
      .child(hint("The reviewed commit isn't on GitHub yet."));
    return box.child(head(`PR #${pr.number} holds the reviewed commit`).when(Boolean(web), (el) => el.child(web))
        .child(this.button("m-merge", this.busy === "merge" ? "Merging…" : "Squash and merge", t, "primary", (cx) => this.ship("merge", card, wt, cx), busy)))
      .child(hint(`GitHub refuses it if the PR changed since ${wt.head?.slice(0, 7)}, or its required checks haven't passed.`));
  }

  // The findings to fix, typed into the card's own Claude.
  sendFindings(agent, wt, cx) {
    const fix = wt.review.findings.filter((f) => f.level !== "minor");
    const text = [`A review of this branch found ${fix.length} thing${fix.length === 1 ? "" : "s"} to fix before it merges:`,
      ...fix.map((f, i) => `${i + 1}. [${f.level}] ${f.file}${f.line ? `:${f.line}` : ""}: ${f.what} Fix: ${f.fix}`),
      "Fix them, commit, and say when it's ready for another review."].join("\n");
    cx.spawn(async (cx) => {
      try { await hc(["send", agent.terminal, text]); this.note = null; }
      catch (e) { this.note = `Didn't reach its Claude: ${String(e?.message ?? e)}`; }
      cx.notify();
    });
  }

  async feed(...args) {
    const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-mission.mjs`, ...args], { timeout: 90_000 });
    let out;
    try { out = JSON.parse(r.stdout); } catch { throw new Error(r.stderr.trim() || "No answer from gh rinai"); }
    if (out.error) throw new Error(out.error);
    return out;
  }

  load(cx) {
    const folder = this.folder;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const [board, wt] = await Promise.all([this.feed("board", folder), this.feed("worktrees", folder).catch(() => ({ worktrees: [] }))]);
        if (folder !== this.folder) return;
        if (board.repo !== this.board?.repo) { this.selected = null; this.briefs.clear(); }
        this.board = board; this.worktrees = wt.worktrees; this.error = null;
        // A card asked for by command before its board arrived opens now.
        if (this.wanted != null) { this.open(this.wanted, cx); this.wanted = null; }
      } catch (e) {
        if (folder !== this.folder) return;
        this.board = null; this.selected = null;
        this.error = String(e?.message ?? e);
      }
      this.loading = false;
      this.at = Date.now();
      cx.notify();
    });
  }

  open(n, cx) {
    this.selected = n;
    this.note = null;
    if (n !== null && !(this.briefs.get(n) && !this.briefs.get(n).error)) {
      const folder = this.folder;
      this.briefs.set(n, null);
      cx.spawn(async (cx) => {
        try { this.briefs.set(n, (await this.feed("brief", folder, String(n))).brief); }
        catch (e) { this.briefs.set(n, { error: String(e?.message ?? e) }); }
        cx.notify();
      });
    }
    cx.notify();
  }

  // The live agent terminal started on this card, and its status.
  agentFor(n) {
    const key = `${this.board?.repo}#${n}`;
    const term = terminals().find((x) => x.state === "live" && x.labels?.[LABEL] === key);
    if (!term) return null;
    const a = agents().find((x) => x.address === term.address);
    return { terminal: term.address, status: a?.status ?? "idle" };
  }

  worktreeFor(n) { return this.worktrees.find((w) => w.n === n) ?? null; }

  // The space showing a folder, if any (a worktree space is named after its checkout).
  spaceAt(path) {
    return spaces().find((w) => !w.machine && same(folderOf(w, panes()), path)) ?? null;
  }

  // Claim it, put it in its own worktree (rinai/<N>-… from the default branch, made once and reused),
  // and start a Claude there in a space of its own, labelled with the card. Your checkout isn't touched.
  start(card, cx) {
    if (this.busy) return;
    this.busy = "start"; this.note = null;
    cx.notify();
    const folder = this.folder, repo = this.board.repo;
    cx.spawn(async (cx) => {
      try {
        await this.feed("claim", folder, String(card.number));
        const wt = await this.feed("worktree", folder, String(card.number), card.title);
        // One line: Herdr hands the first message over a command line, where a whole brief's quotes and
        // newlines don't survive. The agent reads the brief itself.
        const task = `Work Rinai issue #${card.number}: run \`gh rinai brief ${card.number}\` and do what it says. You are in its own worktree on branch ${wt.branch}. First run \`yap doing "#${card.number} ${card.title.replace(/["`$]/g, "")}"\` if yap is installed.`;
        const there = this.spaceAt(wt.path);
        // Spaces stay unnamed so they follow the checkout and nest under the repo's (as Herdr's New worktree does).
        const [cmd, args] = there ? ["tab.new", { space: there.id, folder: wt.path, argv: this.config.launch, task }]
          : ["space.new", { folder: wt.path, argv: this.config.launch, task }];
        const r = await exec(this.config.herdrApp, ["do", cmd, JSON.stringify(args)]);
        const made = JSON.parse(r.stdout || "{}");
        if (!made.terminal) throw new Error(made.error || r.stderr.trim() || "The agent didn't open");
        await hc(["label", made.terminal, `${LABEL}=${repo}#${card.number}`]);
        this.load(cx);
      } catch (e) { this.note = `Didn't start: ${String(e?.message ?? e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  openWorktree(wt) {
    const there = this.spaceAt(wt.path);
    if (there) run("space.select", { id: there.id });
    else run("space.new", { folder: wt.path });
  }

  // git worktree remove: refuses one with uncommitted changes; the branch stays.
  removeWorktree(wt, cx) {
    if (this.busy) return;
    this.busy = "remove"; this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await this.feed("unworktree", this.folder, wt.path); this.worktrees = this.worktrees.filter((w) => w !== wt); }
      catch (e) { this.note = `Didn't remove the worktree: ${String(e?.message ?? e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  move(card, col, cx) {
    if (this.busy || card.column === col) return;
    this.busy = `move:${col}`; this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await this.feed("move", this.folder, String(card.number), col); card.column = col; this.load(cx); }
      catch (e) { this.note = `Didn't move: ${String(e?.message ?? e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  openOnWeb(card) {
    exec("explorer", [`https://rinai.dev/${this.board.repo}/issues/${card.number}`]).catch(() => {});
  }

  iconButton(id, name, t, onClick, disabled = false) {
    return div().id(id).size(26).flex().flex_none().items_center().justify_center().rounded(4)
      .text_color(disabled ? t.dim : t.muted)
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => onClick(cx)))
      .child(svg(icon(name)).size(14));
  }

  button(id, label, t, kind, onClick, disabled = false) {
    return div().id(id).px(10).h(28).flex().flex_none().items_center().justify_center().rounded(4).text_size(12.5)
      .when(disabled, (el) => el.border_1().border_color(t.border).text_color(t.dim))
      .when(!disabled, (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx))
        .when(kind === "primary", (el) => el.bg(t.solid).text_color(t.solid_foreground))
        .when(kind !== "primary", (el) => el.border_1().border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))))
      .child(label);
  }

  // A card's mark: its agent's status when one is on it (filled; a ring when idle), else its column's.
  mark(t, card, agent) {
    const d = div().size(8).flex_none().rounded(4);
    if (agent) return agent.status === "idle" ? d.border_1().border_color(t.muted) : d.bg(t[agent.status] ?? t.dim);
    const color = { blocked: t.blocked, ongoing: t.working, "in-review": t.accent, done: t.done }[card.column];
    return color ? d.border_1().border_color(color) : d.border_1().border_color(t.dim);
  }

  row(c, t) {
    const agent = this.agentFor(c.number);
    const pr = c.pulls?.find((p) => p.state === "open");
    const second = agent ? STATUS[agent.status] : [c.assignees?.length ? c.assignees.map((a) => `@${a}`).join(" ") : null,
      pr ? `PR #${pr.number}${pr.checks === "failure" ? " failing" : ""}` : null, this.worktreeFor(c.number) ? reviewLine(this.worktreeFor(c.number).review) : null,
      this.board.cycle?.open?.includes(c.number) ? "cycle" : null].filter(Boolean).join(" · ");
    return h_flex().id(`m${c.number}`).mx(6).px(8).py(6).gap(10).items_start().rounded(5).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.open(c.number, cx))
      .child(div().pt(5).flex_none().child(this.mark(t, c, agent)))
      .child(div().w(38).pt(1).flex_none().font_family("monospace").text_size(11.5).text_color(t.dim).child(`#${c.number}`))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(13).text_color(c.column === "done" ? t.muted : t.foreground).child(c.title))
        .when(Boolean(second), (el) => el.child(div().truncate().text_size(11.5).text_color(agent?.status === "blocked" ? t.blocked : t.dim).child(second))))
      .when(Boolean(PRIORITY[c.priority]), (el) => el.child(div().pt(1).flex_none().text_size(11).text_color(t[PRIORITY[c.priority]]).child(c.priority)))
      .when(c.waiting, (el) => el.child(div().pt(1).flex_none().text_size(11).text_color(t.accent).child("you")));
  }

  // Review before merge: start it, watch it run, read what it found. Merging stays yours.
  reviewView(t, wt, agent) {
    const r = wt.review, running = r?.state === "running";
    const mins = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
    const again = this.button("m-review", this.busy === "review" ? "Starting…" : r ? "Review again" : "Review", t, r ? "plain" : "primary",
      (cx) => this.review(wt, cx), Boolean(this.busy) || running);
    const head = h_flex().gap(8).items_center();
    const box = v_flex().mt(4).gap(8).px(12).py(10).rounded(4).border_1().border_color(t.border).bg(t.chrome);
    if (!r) return box.child(head.child(div().flex_1().text_size(12.5).text_color(t.foreground).child("Review before merge")).child(again))
      .child(div().text_size(11.5).text_color(t.dim).child("A read-only Claude reads this branch's diff against the default branch and the brief, then lists what to fix. It never edits or merges."));
    if (running) return box.child(head
      .child(div().size(8).rounded(4).bg(t.working).loop("opacity", { from: 0.25, to: 1, period: 1200 }))
      .child(div().flex_1().text_size(12.5).text_color(t.foreground).child(`Reviewing… ${mins(Date.now() - r.at)}`)))
      .child(div().text_size(11.5).text_color(t.dim).child("Usually a minute or two. You can leave this card; it keeps going."));
    if (r.state === "error") return box.child(head.child(div().flex_1().text_size(12.5).text_color(t.blocked).child("The review failed")).child(again))
      .child(div().text_size(11.5).text_color(t.muted).child(r.error));
    const fix = r.findings.filter((f) => f.level !== "minor"), minor = r.findings.length - fix.length;
    const title = fix.length ? `${fix.length} to fix${minor ? ` · ${minor} minor` : ""}` : minor ? `Clean · ${minor} minor` : "Clean";
    return box
      .child(head.child(div().flex_1().text_size(12.5).font_medium().text_color(fix.length ? t.blocked : t.done).child(title))
        .when(fix.length > 0 && Boolean(agent), (el) => el.child(this.button("m-send", "Send to its Claude", t, "primary", (cx) => this.sendFindings(agent, wt, cx))))
        .child(again))
      .when(Boolean(r.summary), (el) => el.child(div().text_size(12).text_color(t.muted).child(r.summary)))
      .when(r.stale, (el) => el.child(div().text_size(11.5).text_color(t.working).child(`Reviewed ${r.head?.slice(0, 7)}; the branch has moved on since. Review again before merging.`)))
      .when(Boolean(r.dirty), (el) => el.child(div().text_size(11.5).text_color(t.dim).child("It had uncommitted changes; only commits are reviewed.")))
      .children(r.findings.map((f, i) => v_flex().id(`rf${i}`).gap(3).pt(8).border_t(1).border_color(t.border)
        .child(h_flex().gap(8).items_center()
          .child(div().px(5).h(17).flex().flex_none().items_center().rounded(3).border_1().border_color(t[LEVEL[f.level]] ?? t.dim)
            .text_size(10.5).text_color(t[LEVEL[f.level]] ?? t.dim).child(f.level))
          .child(div().flex_1().min_w(0).truncate().font_family("monospace").text_size(11.5).text_color(t.muted).child(`${f.file}${f.line ? `:${f.line}` : ""}`)))
        .child(div().text_size(12.5).text_color(t.foreground).child(f.what))
        .child(div().text_size(12).text_color(t.dim).child(`Fix: ${f.fix}`))))
      .child(div().pt(2).text_size(11).text_color(t.dim).child(`${r.base ? `Against ${r.base} · ` : ""}${mins(r.ms ?? 0)}${r.cost ? ` · $${r.cost.toFixed(2)}` : ""}`));
  }

  message(t, text, color = t.dim) {
    return div().px(16).py(14).text_size(12.5).text_color(color).child(text);
  }

  boardView(t) {
    if (!this.folder) return this.message(t, "Mission shows the Rinai board for the space you're in.");
    if (this.error) return v_flex().px(16).py(14).gap(10).child(div().text_size(12.5).text_color(t.blocked).child(this.error))
      .child(h_flex().child(this.button("m-retry", "Try again", t, "plain", (cx) => this.load(cx))));
    if (!this.board) return this.message(t, "Reading the board…");
    const { lanes: groups, counts, total } = lanes(this.board, { filter: this.filter, query: this.query.value(), extra: true });
    const shown = ORDER.map((k) => groups.find((g) => g.key === k)).filter((g) => g.cards.length);
    const chips = h_flex().px(12).pb(8).gap(2).flex_wrap().children(FILTERS.map(([k, label]) => {
      const on = this.filter === k;
      return h_flex().id(`f-${k}`).h(25).px(7).gap(5).items_center().rounded(4).cursor_pointer().text_size(11.5)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.filter = k; cx.notify(); })
        .child(label).child(div().text_size(10.5).text_color(on ? t.accent : t.dim).child(String(counts[k])));
    }));
    const group = (g) => {
      const open = !this.closed.has(g.key) || Boolean(this.query.value().trim());
      return v_flex()
        .child(h_flex().id(`g-${g.key}`).h(28).mx(6).px(8).gap(8).items_center().rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.closed.has(g.key) ? this.closed.delete(g.key) : this.closed.add(g.key); cx.notify(); })
          .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(12).text_color(t.dim))
          .child(div().flex_1().text_size(12).text_color(t.muted).child(g.title))
          .child(div().text_size(11.5).text_color(t.dim).child(String(g.cards.length))))
        .when(open, (el) => el.children(g.cards.map((c) => this.row(c, t))));
    };
    return v_flex().flex_1().min_h(0)
      .child(h_flex().mx(12).mb(8).h(30).flex_none().px(8).gap(8).items_center().rounded(5).border_1().border_color(t.border).bg(t.background)
        .child(svg(icon("search")).size(14).text_color(t.dim))
        .child(Input.new(this.query).flex_1().h_full().text_size(12.5)))
      .child(chips)
      .when(Boolean(this.board.truncated), (el) => el.child(div().px(16).pb(6).text_size(11.5).text_color(t.working).child("The board was cut at GitHub's page limit; some cards are missing.")))
      .child(v_flex().id("m-list").flex_1().min_h(0).pb(8).overflow_y_scrollbar()
        .children(shown.map(group))
        .when(!shown.length, (el) => el.child(this.message(t, total === 0 ? `No issues on ${this.board.repo}'s board yet.`
          : this.query.value().trim() ? "No cards match." : this.filter === "waiting" ? "Nothing is waiting on you." : this.filter === "mine" ? "Nothing is assigned to you."
          : this.filter === "cycle" ? "Nothing is in the cycle." : "Nothing open."))));
  }

  cardView(t, card) {
    const agent = this.agentFor(card.number);
    const wt = this.worktreeFor(card.number);
    const brief = this.briefs.get(card.number);
    const pr = card.pulls?.[0];
    const meta = [COLUMN[card.column], card.priority !== "normal" ? card.priority : null, card.assignees?.length ? card.assignees.map((a) => `@${a}`).join(" ") : "unassigned",
      pr ? `PR #${pr.number} ${pr.merged ? "merged" : pr.state}${pr.checks ? `, checks ${pr.checks}` : ""}` : null].filter(Boolean).join(" · ");
    return v_flex().id("m-card").flex_1().min_h(0).overflow_y_scrollbar()
      .child(v_flex().px(16).pt(4).pb(14).gap(8).border_b(1).border_color(t.border)
        .child(div().text_size(15).font_medium().text_color(t.foreground)
          .child(`${card.title}`))
        .child(div().text_size(12).text_color(t.muted).child(`#${card.number} · ${meta}`))
        .when(Boolean(agent), (el) => el.child(h_flex().pt(4).gap(8).items_center()
          .child(h_flex().flex_1().h(28).px(10).gap(8).items_center().rounded(4).border_1().border_color(t.border)
            .child(this.mark(t, card, agent)).child(div().text_size(12.5).text_color(agent.status === "blocked" ? t.blocked : t.foreground).child(STATUS[agent.status])))
          .child(this.button("m-go", "Go to it", t, "primary", () => run("agent.focus", { terminal: agent.terminal })))))
        .when(!agent && card.column !== "done", (el) => el.child(div().pt(4).child(
          this.button("m-start", this.busy === "start" ? "Starting…" : wt ? "Start a Claude in its worktree" : "Start a Claude in a new worktree", t, "primary", (cx) => this.start(card, cx), Boolean(this.busy)))))
        .when(!agent && !wt && card.column !== "done", (el) => el.child(div().text_size(11.5).text_color(t.dim)
          .child("Claims the card. Claude asks once whether to trust the new folder; answer it in its tab.")))
        .when(Boolean(wt), (el) => el.child(h_flex().gap(6).items_center()
          .child(svg(icon("branch")).size(13).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().font_family("monospace").text_size(11.5).text_color(t.muted).child(wt.branch))
          .when(!same(this.folder, wt.path), (el) => el.child(this.button("m-wt-open", "Open", t, "plain", () => this.openWorktree(wt))))
          .child(this.button("m-wt-rm", this.busy === "remove" ? "Removing…" : "Remove", t, "plain", (cx) => this.removeWorktree(wt, cx),
            Boolean(this.busy) || Boolean(agent) || same(this.folder, wt.path)))))
        .when(Boolean(wt) && (Boolean(agent) || same(this.folder, wt.path)), (el) => el.child(div().text_size(11.5).text_color(t.dim)
          .child(agent ? "Remove it once its Claude is closed." : "You're in it: remove it from the repo's space.")))
        .when(Boolean(wt), (el) => el.child(this.reviewView(t, wt, agent)).child(this.mergeView(t, card, wt)))
        .child(h_flex().pt(2).gap(2).flex_wrap().items_center()
          .children(COLUMNS.map(([k, label]) => div().id(`mv-${k}`).px(7).h(24).flex().items_center().rounded(4).text_size(11.5)
            .when(k === card.column, (el) => el.bg(t.selected).text_color(t.foreground))
            .when(k !== card.column && !this.busy, (el) => el.cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.move(card, k, cx)))
            .when(k !== card.column && Boolean(this.busy), (el) => el.text_color(t.dim))
            .child(this.busy === `move:${k}` ? "Moving…" : label))))
        .when(Boolean(this.note), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.note))))
      .child(div().px(16).py(12).text_size(12.5)
        .child(brief === null || brief === undefined ? div().text_color(t.dim).child("Reading the brief…")
          : brief.error ? div().text_color(t.blocked).child(`Couldn't read the brief: ${brief.error}`)
          : TextView.markdown(`mb${card.number}`, brief).selectable()));
  }

  render() {
    const t = theme();
    const card = this.selected !== null && Object.values(this.board?.columns ?? {}).flat().find((c) => c.number === this.selected);
    const head = card
      ? h_flex().h(42).flex_none().px(8).gap(6).items_center()
        .child(h_flex().id("m-back").h(26).px(6).gap(4).items_center().rounded(4).cursor_pointer().text_size(12.5).text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.open(null, cx))
          .child(svg(icon("chevron-left")).size(14)).child("Board"))
        .child(div().flex_1())
        .child(this.iconButton("m-web", "external", t, () => this.openOnWeb(card)))
      : h_flex().h(42).flex_none().pl(16).pr(8).gap(8).items_center()
        .child(div().flex_none().text_size(13).font_medium().text_color(t.foreground).child("Mission"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(this.board?.repo ?? ""))
        .child(this.iconButton("m-refresh", "refresh", t, (cx) => this.load(cx), this.loading || !this.folder));
    return v_flex().id("kodr-mission").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(head)
      .child(card ? this.cardView(t, card) : this.boardView(t))
      .when(!card && Boolean(this.folder), (el) => el.child(h_flex().h(26).flex_none().px(16).items_center().border_t(1).border_color(t.border)
        .text_size(11).text_color(t.dim).child(this.loading ? "Refreshing…" : this.board ? `${Object.values(this.board.columns).flat().length} cards · updated ${ago(this.at)}` : "")));
  }
}
