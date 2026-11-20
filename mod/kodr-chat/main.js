// Structured chat for a Claude Code terminal started with Kodr's hooks: rows come from the
// session's transcript (feed/kodr-feed.mjs), messages go in with hc send, and permission cards
// answer the PermissionRequest hook. The terminal stays fully usable alongside.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, ScrollHandle } from "gpui-base";
import { focused, props, home, readTextFile, writeTextFile, exec, hc, agents, theme } from "herdr";

const root = () => `${home()}/.kodr-herdr`;
const termDir = (terminal) => `${root()}/t/${terminal}`;
const icon = (name) => `mods/kodr-chat/${name}.svg`;
const decision = (allow) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest",
  decision: allow ? { behavior: "allow" } : { behavior: "deny", message: "The person declined this in the chat." } } });

export default class KodrChat extends View {
  init(_props, cx) {
    this.target = null;
    this.view = null;
    this.open = new Set();
    this.ticks = 0;
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Message Claude" });
    this.input.on("submit", (_e, cx) => this.send(cx));
    cx.spawn(async (cx) => {
      this.config = JSON.parse((await readTextFile(`${root()}/config.json`).catch(() => null)) ?? "null");
      this.tick(cx);
    });
    cx.timer.every(1000, (cx) => this.tick(cx));
  }

  status() {
    return agents().find((a) => a.address === this.target)?.status ?? "idle";
  }

  // Follows the focused terminal when it runs a Kodr session; keeps the last one otherwise
  // (focus moves to this pane while you type). Refreshes every second while the agent works.
  tick(cx) {
    if (!this.config) return;
    // Opened by the pane header's switch, a chat shows its own agent; otherwise it follows focus.
    const t = props()?.terminal ?? focused()?.terminal;
    this.ticks++;
    if (t && t !== this.target) {
      cx.spawn(async (cx) => {
        if (!(await readTextFile(`${termDir(t)}/session.json`).catch(() => null))) return;
        if (!props()?.terminal && focused()?.terminal !== t) return;
        this.target = t;
        this.view = null;
        this.refresh(cx);
      });
      return;
    }
    const busy = ["working", "blocked"].includes(this.status());
    if (this.target && (busy || this.dirty || this.ticks % 5 === 0)) this.refresh(cx);
  }

  refresh(cx) {
    if (this.loading) { this.dirty = true; return; }
    this.loading = true;
    this.dirty = false;
    const t = this.target;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-feed.mjs`, t]);
        const next = r.code === 0 ? JSON.parse(r.stdout) : null;
        if (next && !next.none && this.target === t) {
          const grew = JSON.stringify(next.rows.at(-1)) !== JSON.stringify(this.view?.rows?.at(-1)) || next.rows.length !== this.view?.rows?.length;
          this.view = next;
          if (grew) this.stick = true;
        }
      } catch {}
      finally { this.loading = false; cx.notify(); }
    });
  }

  answer(id, allow, cx) {
    const t = this.target;
    cx.spawn(async (cx) => {
      await writeTextFile(`${termDir(t)}/asks/${id}.ans.json`, decision(allow), null).catch(() => {});
      this.dirty = true;
      cx.notify();
    });
  }

  send(cx) {
    const text = this.input.value().trim();
    if (!text || !this.target) return;
    const t = this.target;
    this.input.set_value("");
    cx.spawn(async (cx) => { await hc(["send", t, text]); this.dirty = true; cx.notify(); });
  }

  interrupt(cx) {
    const t = this.target;
    cx.spawn(async () => { await hc(["interrupt", t]); });
  }

  toggle(key, cx) {
    if (this.open.has(key)) this.open.delete(key);
    else this.open.add(key);
    cx.notify();
  }

  button(id, label, t, primary, onClick) {
    return div().id(id).px(10).h(24).flex().items_center().rounded(3).cursor_pointer().text_size(12)
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  avatar(name, t, user) {
    return div().size(22).flex_none().rounded(4).flex().items_center().justify_center()
      .bg(user ? t.accent : t.raised).text_color(user ? t.accent_foreground : t.muted)
      .child(svg(icon(name)).size(12));
  }

  // Every row: a 24px gutter (an avatar, or empty) and the content column.
  line(id, gutter, content) {
    return h_flex().id(id).items_start().gap(12)
      .child(gutter ?? div().w(22).flex_none())
      .child(v_flex().flex_1().min_w(0).child(content));
  }

  tool(r, t) {
    const asking = r.ask?.state === "pending";
    const dot = asking || r.state === "error" ? t.blocked : r.state === "running" ? t.working : t.dim;
    const open = this.open.has(r.id);
    return v_flex().id(`tool-${r.id}`)
      .child(h_flex().id(`tool-line-${r.id}`).h(24).gap(8).items_center().cursor_pointer().text_size(12)
        .on_click((_e, cx) => this.toggle(r.id, cx))
        .child(div().size(6).flex_none().rounded(1).bg(dot))
        .child(div().flex_none().font_semibold().text_color(t.muted).child(r.name))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(r.summary))
        .when(Boolean(r.ask) && !asking, (el) => el.child(div().flex_none().text_size(11)
          .text_color(r.ask.state === "allowed" ? t.done : t.blocked).child(r.ask.state))))
      .when(open && Boolean(r.output), (el) => el.child(div().ml(14).mb(4).p(8).rounded(3).bg(t.chrome).border_1().border_color(t.border)
        .font_family("monospace").text_size(11.5).text_color(t.muted).child(r.output)))
      .when(asking, (el) => el.child(v_flex().ml(14).my(6).p(10).gap(8).rounded(4)
        .border_1().border_color(t.blocked).bg(t.chrome)
        .child(div().text_size(12.5).text_color(t.foreground).child(`Allow ${r.name}?`))
        .child(div().text_size(12).text_color(t.muted).child(r.summary))
        .child(h_flex().gap(6)
          .child(this.button(`allow-${r.id}`, "Allow", t, true, (cx) => this.answer(r.ask.id, true, cx)))
          .child(this.button(`deny-${r.id}`, "Deny", t, false, (cx) => this.answer(r.ask.id, false, cx))))));
  }

  // A finished run of 2+ tools folds into one line, like Kodr's "Worked for" row.
  tools(group, t) {
    const list = () => v_flex().children(group.map((r) => this.tool(r, t)));
    const settled = group.every((r) => r.state !== "running" && r.ask?.state !== "pending");
    if (!settled || group.length < 2) return list();
    const key = `g-${group[0].id}`, open = this.open.has(key);
    const counts = new Map();
    for (const r of group) counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
    const label = [...counts].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join(" · ");
    const failed = group.filter((r) => r.state === "error").length;
    const fold = h_flex().id(key).h(24).gap(6).items_center().cursor_pointer().text_size(12)
      .text_color(t.dim).on_click((_e, cx) => this.toggle(key, cx))
      .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(12))
      .child(div().min_w(0).truncate().child(`${group.length} tools · ${label}`))
      .when(failed > 0, (el) => el.child(div().flex_none().text_color(t.blocked).child(`${failed} failed`)));
    return open ? v_flex().child(fold).child(list()) : fold;
  }

  end(r, t) {
    const stat = (r.stat || "")
      .replace(/(\d+) files? changed/, (_m, n) => `${n} file${n === "1" ? "" : "s"}`)
      .replace(/, (\d+) insertions?\(\+\)/, " +$1")
      .replace(/, (\d+) deletions?\(-\)/, " −$1");
    const parts = [r.ms != null ? `Done in ${(r.ms / 1000).toFixed(1)}s` : "Done", stat, r.checkpoint?.slice(0, 7)];
    const checks = { running: ["checks running", t.working], pass: ["checks pass", t.done], fail: ["checks failed", t.blocked] }[r.checks];
    return h_flex().h(22).gap(6).items_center().text_size(11.5).text_color(r.error ? t.blocked : t.dim)
      .child(parts.filter(Boolean).join(" · "))
      .when(Boolean(checks), (el) => el.child(div().text_color(checks[1]).child(`· ${checks[0]}`)));
  }

  items(rows, t) {
    const out = [];
    let speaker = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.kind === "user") {
        speaker = "user";
        out.push(div().id(`su${i}`).h(16));
        out.push(this.line(`u${i}`, this.avatar("user", t, true), div().pt(2).text_color(t.foreground).child(r.text)));
        out.push(div().id(`sa${i}`).h(10));
        continue;
      }
      const gutter = speaker === "agent" ? null : this.avatar("bot", t, false);
      speaker = "agent";
      if (r.kind === "text") {
        const md = TextView.markdown(`md${i}`, r.streaming ? `${r.text} ▍` : r.text).selectable();
        out.push(this.line(`t${i}`, gutter, v_flex().pt(2).pb(4).child(md)));
      } else if (r.kind === "tool") {
        const group = [r];
        while (rows[i + 1]?.kind === "tool") group.push(rows[++i]);
        out.push(this.line(`g${i}`, gutter, this.tools(group, t)));
      } else if (r.kind === "end") out.push(this.line(`e${i}`, gutter, this.end(r, t)));
    }
    return out;
  }

  render(cx) {
    const t = theme(), v = this.view;
    const status = v ? this.status() : "idle";
    const items = v ? this.items(v.rows, t) : [];
    items.push(div().id("bottom").h(12));
    if (this.stick) { this.scroll.scroll_to_item(items.length - 1); this.stick = false; }
    return v_flex().id("kodr-chat").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .when(!props()?.terminal, (el) => el.child(h_flex().h(32).flex_none().px(16).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border)
        .child(div().size(6).rounded(1).bg(t[status] ?? t.idle))
        .child(div().font_semibold().child(v ? v.cwd.split(/[\\/]/).pop() : "Chat"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim)
          .child(v ? [v.model, this.target].filter(Boolean).join(" · ") : ""))))
      .child(v
        ? v_flex().id("kodr-rows").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(16).children(items)
        : v_flex().flex_1().p(16).text_color(t.dim).text_size(12.5).child("Focus a Claude terminal started with Kodr’s settings to see its chat here."))
      .when(Boolean(v), (el) => el.child(h_flex().flex_none().px(16).py(8).gap(8).items_center().bg(t.chrome).border_t(1).border_color(t.border)
        .child(Input.new(this.input).flex_1().h(30).px(10).rounded(3).border_1().border_color(t.border).bg(t.background).text_size(13))
        .when(status === "working" || status === "blocked", (el) =>
          el.child(this.button("stop", "Stop", t, false, (cx) => this.interrupt(cx))))));
  }
}
