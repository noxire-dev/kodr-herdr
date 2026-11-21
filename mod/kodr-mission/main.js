// Mission control: the Rinai board (rinai.dev, over GitHub issues) for the shown space's repository,
// with the Claude working on each card. Left, the cards that need attention, in order: waiting on
// you, the cycle, blocked, ongoing, in review, todo (future folded, done counted). Right, the picked
// card: its agent (Go to) or Start (claims it, then a Claude in a new tab told to read the brief with
// gh rinai brief N), Move, the brief. An agent is tied to its card by a terminal label set at Start
// (rinai.issue = owner/repo#N); Rinai itself only records the claim (assignee + Ongoing).
// Data: feed/kodr-mission.mjs (gh rinai). Opened by kodr-pane.mission (Ctrl+Shift+G).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { sections } from "./sections.js";
import { spaces, agents, terminals, home, readTextFile, exec, hc, run, theme } from "herdr";

const icon = (name) => `mods/kodr-mission/${name}.svg`;
const LABEL = "rinai.issue";
const COLUMNS = [["ongoing", "Ongoing"], ["in-review", "In review"], ["blocked", "Blocked"], ["todo", "Todo"], ["future", "Future"], ["done", "Done"]];
const COLUMN = Object.fromEntries(COLUMNS);
const PRIORITY = { urgent: "blocked", high: "working" };
const REFRESH_MS = 60_000;
const ago = (at) => {
  const s = Math.max(0, (Date.now() - at) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
};
const norm = (p) => (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

export default class KodrMission extends View {
  init(_props, cx) {
    this.folder = null; // the folder the board is for
    this.board = null;
    this.error = null;
    this.loading = false;
    this.at = 0;
    this.selected = null; // issue number
    this.briefs = new Map(); // number → brief text | {error}
    this.futureOpen = false;
    this.busy = null; // "start" | "move:<col>" while it runs
    this.note = null; // the last action's failure
    cx.spawn(async (cx) => {
      this.config = JSON.parse((await readTextFile(`${home()}/.kodr-herdr/config.json`).catch(() => null)) ?? "null");
      this.tick(cx);
    });
    cx.timer.every(2000, (cx) => this.tick(cx));
  }

  space() { return spaces().find((w) => w.active && !w.machine) ?? null; }

  // Follow the shown space; reread its board every minute.
  tick(cx) {
    if (!this.config) return;
    const folder = this.space()?.folder || null;
    if (folder !== this.folder) {
      this.folder = folder;
      this.board = null; this.error = null; this.selected = null; this.briefs.clear(); this.note = null;
      if (folder) this.load(cx);
      cx.notify();
    } else if (folder && !this.loading && Date.now() - this.at > REFRESH_MS) this.load(cx);
    else cx.notify(); // agent dots and "updated" stay current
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
        const board = await this.feed("board", folder);
        if (folder !== this.folder) return;
        this.board = board; this.error = null;
      } catch (e) {
        if (folder !== this.folder) return;
        this.error = String(e?.message ?? e);
      }
      this.loading = false;
      this.at = Date.now();
      cx.notify();
    });
  }

  select(n, cx) {
    this.selected = n;
    this.note = null;
    if (!this.briefs.has(n)) {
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
    return { terminal: term.address, status: agents().find((a) => a.address === term.address)?.status ?? "idle", tab: agents().find((a) => a.address === term.address)?.tab_name };
  }

  // Claim it, then a Claude in a new tab here on the card, labelled with it.
  start(card, cx) {
    if (this.busy) return;
    this.busy = "start"; this.note = null;
    cx.notify();
    const folder = this.folder, repo = this.board.repo, space = this.space()?.id;
    cx.spawn(async (cx) => {
      try {
        await this.feed("claim", folder, String(card.number));
        // One line: Herdr hands the first message over a command line, where a whole brief's quotes and
        // newlines don't survive. The agent reads the brief itself.
        const task = `Work Rinai issue #${card.number}: run \`gh rinai brief ${card.number}\` and do what it says. First run \`yap doing "#${card.number} ${card.title.replace(/["`$]/g, "")}"\` if yap is installed.`;
        const r = await exec(this.config.herdrApp, ["do", "tab.new", JSON.stringify({ name: `#${card.number} ${card.title}`.slice(0, 32), space, folder, argv: this.config.launch, task })]);
        const made = JSON.parse(r.stdout || "{}");
        if (!made.terminal) throw new Error(made.error || r.stderr.trim() || "The tab didn't open");
        await hc(["label", made.terminal, `${LABEL}=${repo}#${card.number}`]);
        this.load(cx);
      } catch (e) { this.note = `Didn't start: ${String(e?.message ?? e)}`; }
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

  button(id, label, t, kind, onClick, disabled = false) {
    return div().id(id).px(10).h(26).flex().flex_none().items_center().rounded(4).text_size(12)
      .when(disabled, (el) => el.border_1().border_color(t.border).text_color(t.dim))
      .when(!disabled, (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx))
        .when(kind === "primary", (el) => el.bg(t.solid).text_color(t.solid_foreground))
        .when(kind !== "primary", (el) => el.border_1().border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))))
      .child(label);
  }

  // An agent's status: filled for working/blocked/done, a ring for idle, nothing without one.
  dot(t, status) {
    const d = div().size(7).flex_none().rounded(4);
    if (!status) return d;
    return status === "idle" ? d.border_1().border_color(t.dim) : d.bg(t[status] ?? t.dim);
  }

  entry(c, t) {
    const agent = this.agentFor(c.number);
    const on = this.selected === c.number;
    const pr = c.pulls?.find((p) => p.state === "open");
    return h_flex().id(`m${c.number}`).h(30).px(12).gap(8).items_center().cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.select(c.number, cx))
      .child(this.dot(t, agent?.status))
      .child(div().w(34).flex_none().text_size(11.5).text_color(t.dim).child(`#${c.number}`))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(c.title))
      .when(Boolean(PRIORITY[c.priority]), (el) => el.child(div().flex_none().text_size(11).text_color(t[PRIORITY[c.priority]]).child(c.priority)))
      .when(Boolean(pr), (el) => el.child(div().flex_none().text_size(11).text_color(pr.checks === "failure" ? t.blocked : t.dim).child("PR")));
  }

  list(t) {
    const head = (label, n) => h_flex().px(12).pt(12).pb(4).gap(6).text_size(11).font_semibold().text_color(t.dim).child(label).child(div().font_normal().child(String(n)));
    if (!this.folder) return div().p(12).text_size(12).text_color(t.dim).child("Mission control shows the board for a space's folder on this computer.");
    if (this.error) return v_flex().p(12).gap(8).child(div().text_size(12).text_color(t.blocked).child(this.error))
      .child(h_flex().child(this.button("m-retry", "Try again", t, "plain", (cx) => this.load(cx))));
    if (!this.board) return div().p(12).text_size(12).text_color(t.dim).child("Reading the board…");
    const { open, future, done } = sections(this.board);
    if (!open.length && !future.length) return div().p(12).text_size(12).text_color(t.dim)
      .child(done ? `Nothing open on ${this.board.repo}'s board; ${done} done.` : `No issues on ${this.board.repo}'s board yet.`);
    return v_flex()
      .when(Boolean(this.board.truncated), (el) => el.child(div().mx(12).mt(10).text_size(11.5).text_color(t.working).child("The board was cut at GitHub's page limit; some cards are missing.")))
      .children(open.map(([label, cards]) => v_flex().child(head(label, cards.length)).children(cards.map((c) => this.entry(c, t)))))
      .when(future.length > 0, (el) => el.child(h_flex().id("m-future").px(12).pt(12).pb(4).gap(6).cursor_pointer().text_size(11).font_semibold().text_color(t.dim)
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.futureOpen = !this.futureOpen; cx.notify(); })
        .child(svg(icon(this.futureOpen ? "chevron-down" : "chevron-right")).size(11)).child("Future").child(div().font_normal().child(String(future.length)))))
      .when(this.futureOpen, (el) => el.children(future.map((c) => this.entry(c, t))))
      .when(done > 0, (el) => el.child(div().px(12).pt(12).pb(10).text_size(11).text_color(t.dim).child(`${done} done`)));
  }

  detail(t) {
    const card = this.selected && Object.values(this.board?.columns ?? {}).flat().find((c) => c.number === this.selected);
    if (!card) return div().flex_1().p(24).text_size(12.5).text_color(t.dim).child(this.board ? "Pick a card." : "");
    const agent = this.agentFor(card.number);
    const brief = this.briefs.get(card.number);
    const pr = card.pulls?.[0];
    const meta = [COLUMN[card.column], card.priority !== "normal" ? card.priority : null, card.assignees?.length ? card.assignees.map((a) => `@${a}`).join(" ") : "unassigned",
      pr ? `PR #${pr.number} ${pr.merged ? "merged" : pr.state}${pr.checks ? `, checks ${pr.checks}` : ""}` : null].filter(Boolean).join(" · ");
    const STATUS = { working: "working", blocked: "needs you", done: "finished", idle: "idle" };
    return v_flex().id("m-detail").flex_1().min_w(0).h_full().overflow_y_scrollbar()
      .child(v_flex().px(24).pt(20).pb(12).gap(6).border_b(1).border_color(t.border)
        .child(h_flex().gap(8).items_baseline()
          .child(div().flex_none().text_size(13).text_color(t.dim).child(`#${card.number}`))
          .child(div().flex_1().min_w(0).text_size(16).font_medium().child(card.title)))
        .child(div().text_size(12).text_color(t.muted).child(meta))
        .child(h_flex().pt(8).gap(8).items_center()
          .when(Boolean(agent), (el) => el
            .child(h_flex().h(26).px(10).gap(8).items_center().rounded(4).border_1().border_color(t.border)
              .child(this.dot(t, agent.status)).child(div().text_size(12).child(`Claude ${STATUS[agent.status] ?? agent.status}`)))
            .child(this.button("m-go", "Go to it", t, "primary", () => run("agent.focus", { terminal: agent.terminal }))))
          .when(!agent && card.column !== "done", (el) => el.child(this.button("m-start", this.busy === "start" ? "Starting…" : "Start a Claude on it", t, "primary", (cx) => this.start(card, cx), Boolean(this.busy))))
          .child(div().flex_1())
          .child(this.button("m-open", "Open on rinai.dev", t, "plain", () => exec("explorer", [`https://rinai.dev/${this.board.repo}/issues/${card.number}`]).catch(() => {}))))
        .child(h_flex().pt(4).gap(4).items_center()
          .child(div().pr(4).text_size(11.5).text_color(t.dim).child("Move to"))
          .children(COLUMNS.map(([k, label]) => div().id(`mv-${k}`).px(8).h(22).flex().items_center().rounded(3).text_size(11.5)
            .when(k === card.column, (el) => el.bg(t.selected).text_color(t.foreground))
            .when(k !== card.column && !this.busy, (el) => el.cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.move(card, k, cx)))
            .when(k !== card.column && Boolean(this.busy), (el) => el.text_color(t.dim))
            .child(this.busy === `move:${k}` ? "Moving…" : label))))
        .when(Boolean(this.note), (el) => el.child(div().pt(4).text_size(12).text_color(t.blocked).child(this.note))))
      .child(div().px(24).py(16)
        .child(brief === null || brief === undefined ? div().text_size(12).text_color(t.dim).child("Reading the brief…")
          : brief.error ? div().text_size(12).text_color(t.blocked).child(`Couldn't read the brief: ${brief.error}`)
          : TextView.markdown(`mb${card.number}`, brief).selectable()));
  }

  render() {
    const t = theme();
    return h_flex().id("kodr-mission").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(v_flex().w(380).h_full().flex_none().min_h(0).bg(t.chrome).border_r(1).border_color(t.border)
        .child(h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
          .child(div().flex_none().font_medium().child("Mission"))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(this.board?.repo ?? ""))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(this.loading ? "Refreshing…" : this.at ? `updated ${ago(this.at)}` : ""))
          .child(this.button("m-refresh", "Refresh", t, "plain", (cx) => this.load(cx), this.loading || !this.folder)))
        .child(v_flex().id("mission-list").flex_1().min_h(0).overflow_y_scrollbar().child(this.list(t))))
      .child(this.detail(t));
  }
}
