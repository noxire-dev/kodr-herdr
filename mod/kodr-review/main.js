// Review queue for kodr-agent sessions: what needs a decision first, its diff since you last
// reviewed it, and the checks Kodr ran (not the agent). Sets herdr's agent order to match.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, home, readTextFile, writeTextFile, exec, hc, run, setAgentOrder, theme, nextCommand, settings } from "herdr";

const dirOf = (address) => `${home()}/.kodr-herdr/t/${address}`;
const MAX_LINES = 3000;

// Lower comes first. Checks that failed outrank a clean finish; reviewed work sinks.
function rank(a, v) {
  if (a.status === "blocked") return 0;
  if (v.latest?.checks === "fail") return 1;
  if (a.status === "working" || v.latest?.checks === "running") return 3;
  if (v.latest && v.latest.sha !== v.reviewed) return 2;
  return 4;
}
const REASON = ["needs you", "checks failed", "to review", "working", "reviewed"];

export default class KodrReview extends View {
  init(_props, cx) {
    this.items = [];
    this.selected = null;
    this.diff = null;
    this.diffKey = null;
    this.reload(cx);
    cx.timer.every(2000, (cx) => this.reload(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "next") this.next(cx);
        if (c === "reviewed") this.markReviewed(cx);
        cx.notify();
      }
    });
  }

  reload(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const items = [];
        for (const a of agents()) {
          const d = dirOf(a.address);
          const session = await readTextFile(`${d}/session.json`).catch(() => null);
          if (!session) continue;
          let v;
          try { v = JSON.parse(session); } catch { continue; }
          let turns = [];
          try { turns = JSON.parse((await readTextFile(`${d}/turns.json`).catch(() => null)) ?? "{}").turns ?? []; } catch {}
          v.latest = turns.at(-1) ?? null;
          v.reviewed = ((await readTextFile(`${d}/reviewed`).catch(() => null)) ?? "").trim() || null;
          items.push({ a, v, rank: rank(a, v) });
        }
        items.sort((x, y) => x.rank - y.rank || y.a.seq - x.a.seq);
        this.items = items;
        setAgentOrder(items.map((i) => i.a.address));
        if (!this.current() && items.length) this.selected = items[0].a.address;
        this.loadDiff(cx);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  current() {
    return this.items.find((i) => i.a.address === this.selected);
  }

  select(address, cx) {
    this.selected = address;
    this.loadDiff(cx);
    cx.notify();
  }

  // Since the last reviewed checkpoint, else since the session's base commit.
  loadDiff(cx) {
    const v = this.current()?.v;
    if (!v?.latest) { this.diff = null; this.diffKey = null; return; }
    const from = v.reviewed ?? v.base ?? `${v.latest.sha}^`;
    const key = `${v.cwd}:${from}..${v.latest.sha}`;
    if (key === this.diffKey) return;
    this.diffKey = key;
    this.diff = null;
    cx.spawn(async (cx) => {
      const r = await exec("git", ["diff", "--no-color", from, v.latest.sha], { cwd: v.cwd })
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
      if (this.diffKey !== key) return;
      const lines = r.code === 0 ? r.stdout.split("\n") : [`git diff failed: ${r.stderr}`];
      this.diff = { lines: lines.slice(0, MAX_LINES), cut: lines.length > MAX_LINES, empty: r.code === 0 && !r.stdout.trim() };
      cx.notify();
    });
  }

  setReviewed(address, sha, cx) {
    const file = `${dirOf(address)}/reviewed`;
    cx.spawn(async () => {
      const prev = await readTextFile(file).catch(() => null);
      await writeTextFile(file, sha, prev).catch(() => {});
    });
  }

  markReviewed(cx) {
    const it = this.current();
    if (!it?.v.latest) return;
    this.setReviewed(it.a.address, it.v.latest.sha, cx);
    it.v.reviewed = it.v.latest.sha;
    it.rank = rank(it.a, it.v);
    this.next(cx);
  }

  sendFailures(cx) {
    const it = this.current();
    const failed = it?.v.latest?.results?.filter((r) => !r.ok);
    if (!failed?.length) return;
    const text = "Kodr ran the project's checks on your last checkpoint and these failed. Fix them:\n\n" +
      failed.map((r) => `${r.name}:\n\`\`\`\n${r.tail.trim()}\n\`\`\``).join("\n\n");
    const t = it.a.address;
    cx.spawn(async () => { await hc(["send", t, text]); });
  }

  next(cx) {
    const open = this.items.filter((i) => i.rank < 3);
    const it = open.find((i) => i.a.address !== this.selected) ?? open[0];
    if (it) this.select(it.a.address, cx);
  }

  button(id, label, t, primary, onClick) {
    return div().id(id).px(10).h(24).flex().items_center().rounded(3).cursor_pointer().text_size(12)
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  entry(it, t) {
    const { a, v } = it;
    const color = [t.blocked, t.blocked, t.done, t.working, t.dim][it.rank];
    const ask = a.title || "Claude Code";
    const meta = [v.latest?.stat?.replace(/ changed.*$/, "").replace(/ files?/, (m) => m), v.latest?.checks && `checks ${v.latest.checks}`]
      .filter(Boolean).join(" · ");
    const selected = a.address === this.selected;
    return v_flex().id(`e-${a.address}`).px(12).py(8).gap(3).cursor_pointer()
      .border_b(1).border_color(t.border).when(selected, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.select(a.address, cx))
      .child(h_flex().gap(8).items_center()
        .child(div().size(6).flex_none().rounded(1).bg(color))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(`${a.space_name} / ${a.tab_name}`))
        .child(div().flex_none().text_size(11).text_color(color).child(REASON[it.rank])))
      .child(div().pl(14).truncate().text_size(12).text_color(t.muted).child(ask))
      .when(Boolean(meta), (el) => el.child(div().pl(14).text_size(11).text_color(t.dim).child(meta)));
  }

  diffLine(line, i, t) {
    const head = line.startsWith("diff --git");
    const color = head ? t.foreground : line.startsWith("@@") ? t.accent
      : line.startsWith("+") && !line.startsWith("+++") ? t.ansi2
      : line.startsWith("-") && !line.startsWith("---") ? t.ansi1
      : line.startsWith("+++") || line.startsWith("---") || line.startsWith("index ") ? t.dim : t.muted;
    return div().id(`d${i}`).px(12).min_h(18).text_color(color)
      .when(head, (el) => el.mt(i ? 10 : 0).py(4).bg(t.chrome).border_t(1).border_b(1).border_color(t.border).font_semibold())
      .child(head ? line.replace(/^diff --git a\/(.*) b\/.*$/, "$1") : line || " ");
  }

  detail(t) {
    const it = this.current();
    if (!it) return v_flex().flex_1().h_full().p(16).text_color(t.dim).child("No kodr sessions yet. Start one and it shows up here.");
    const { a, v } = it;
    const failed = v.latest?.results?.filter((r) => !r.ok) ?? [];
    const mono = settings().font_family ?? "monospace";
    return v_flex().flex_1().h_full().min_w(0).min_h(0)
      .child(h_flex().h(32).flex_none().px(12).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(`${a.space_name} / ${a.tab_name}`))
        .child(this.button("open", "Open chat", t, false, () => run("agent.focus", { terminal: a.address })))
        .when(failed.length > 0, (el) => el.child(this.button("send", "Send failures", t, false, (cx) => this.sendFailures(cx))))
        .when(Boolean(v.latest) && v.latest.sha !== v.reviewed, (el) => el.child(this.button("ok", "Mark reviewed", t, true, (cx) => this.markReviewed(cx)))))
      .child(h_flex().h(26).flex_none().px(12).gap(8).items_center().text_size(11.5).text_color(t.dim).border_b(1).border_color(t.border)
        .child(v.latest ? `${(v.reviewed ? "since reviewed " + v.reviewed.slice(0, 7) : "since " + (v.base ?? "start").slice(0, 7))} → ${v.latest.sha.slice(0, 7)}` : "No checkpoint yet")
        .when(Boolean(v.latest?.results), (el) => el.children(v.latest.results.map((r, i) =>
          div().id(`c${i}`).text_color(r.ok ? t.done : t.blocked).child(`${r.ok ? "✓" : "✕"} ${r.name}`)))))
      .child(v_flex().id("review-body").flex_1().min_h(0).overflow_y_scrollbar().font_family(mono).text_size(12)
        .children(failed.map((r, i) => div().id(`f${i}`).m(12).p(8).rounded(3).border_1().border_color(t.blocked).bg(t.chrome)
          .text_color(t.muted).child(`${r.name} failed\n\n${r.tail.trim()}`)))
        .child(this.diff
          ? (this.diff.empty
            ? div().p(12).text_color(t.dim).child("No changes since the last review.")
            : v_flex().py(8).children(this.diff.lines.map((l, i) => this.diffLine(l, i, t)))
                .when(this.diff.cut, (el) => el.child(div().p(12).text_color(t.dim).child(`Showing the first ${MAX_LINES} lines.`))))
          : div().p(12).text_color(t.dim).child(v.latest ? "Loading diff…" : "")));
  }

  render(cx) {
    const t = theme();
    return h_flex().id("kodr-review").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(v_flex().w(300).h_full().flex_none().min_h(0).bg(t.chrome).border_r(1).border_color(t.border)
        .child(h_flex().h(32).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
          .child(div().flex_1().font_semibold().child("Review"))
          .child(div().text_size(11.5).text_color(t.dim).child(`${this.items.filter((i) => i.rank < 3).length} open`))
          .child(this.button("next", "Next", t, false, (cx) => this.next(cx))))
        .child(v_flex().id("review-list").flex_1().min_h(0).overflow_y_scrollbar().children(this.items.map((i) => this.entry(i, t)))))
      .child(this.detail(t));
  }
}
