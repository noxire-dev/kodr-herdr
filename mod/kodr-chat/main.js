// Structured chat for a kodr-agent terminal: reads the view the sidecar writes, sends messages
// and permission answers back through its inbox folder.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, ScrollHandle } from "gpui-base";
import { focused, home, readTextFile, writeTextFile, watchFolder, theme } from "herdr";

const root = () => `${home()}/.kodr-herdr`;
const viewDir = (terminal) => `${root()}/t/${terminal}`;

export default class KodrChat extends View {
  init(_props, cx) {
    this.target = null;
    this.view = null;
    this.open = new Set();
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Message Claude" });
    this.input.on("submit", (_e, cx) => this.send(cx));
    cx.timer.every(1500, (cx) => this.follow(cx));
    this.follow(cx);
  }

  // Follows the focused terminal when it is a kodr-agent one; keeps the last one otherwise
  // (focus moves to this pane while you type).
  follow(cx) {
    const t = focused()?.terminal;
    if (!t || t === this.target) return;
    cx.spawn(async (cx) => {
      const text = await readTextFile(`${viewDir(t)}/view.json`).catch(() => null);
      if (!text || focused()?.terminal !== t) return;
      this.watching?.cancel();
      this.target = t;
      this.apply(text);
      this.watch(t, cx);
      cx.notify();
    });
  }

  watch(t, cx) {
    cx.spawn(async (cx) => {
      while (this.target === t) {
        this.watching = watchFolder(viewDir(t));
        await this.watching;
        if (this.target !== t) return;
        const text = await readTextFile(`${viewDir(t)}/view.json`).catch(() => null);
        if (text && this.target === t) { this.apply(text); cx.notify(); }
      }
    });
  }

  apply(text) {
    let next;
    try { next = JSON.parse(text); } catch { return; } // caught mid-rename; the next change rereads
    const grew = (next.rows?.length ?? 0) !== (this.view?.rows?.length ?? 0);
    this.view = next;
    if (grew) this.scroll.scroll_to_item(next.rows.length - 1);
  }

  post(cmd, cx) {
    if (!this.target) return;
    const file = `${viewDir(this.target)}/inbox/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
    cx.spawn(async () => { await writeTextFile(file, JSON.stringify(cmd), null); });
  }

  send(cx) {
    const text = this.input.value().trim();
    if (!text) return;
    this.post({ type: "say", text }, cx);
    this.input.set_value("");
    cx.notify();
  }

  button(id, label, color, t, onClick) {
    return div().id(id).px(10).h(26).flex().items_center().rounded(6).cursor_pointer()
      .border_1().border_color(t.border).text_size(12).text_color(color).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  row(r, i, t) {
    const gutter = (glyph, color) => div().w(22).flex_none().text_size(12).text_color(color).child(glyph);
    if (r.kind === "user")
      return h_flex().id(`r${i}`).items_start().gap(8).pt(14).pb(4)
        .child(div().size(22).flex_none().rounded(11).bg(t.accent).text_color(t.accent_foreground).text_size(11).flex().items_center().justify_center().child("you"))
        .child(div().flex_1().min_w(0).text_color(t.foreground).child(r.text));
    if (r.kind === "text")
      return h_flex().id(`r${i}`).items_start().gap(8).py(4)
        .child(gutter("", t.dim))
        .child(div().flex_1().min_w(0).child(TextView.markdown(`md${i}`, r.text).selectable()));
    if (r.kind === "tool") {
      const color = r.state === "error" ? t.blocked : r.state === "running" ? t.working : t.dim;
      const open = this.open.has(r.id);
      return v_flex().id(`r${i}`).py(1)
        .child(h_flex().id(`tool${i}`).gap(8).items_center().cursor_pointer().text_size(12)
          .on_click((_e, cx) => { open ? this.open.delete(r.id) : this.open.add(r.id); cx.notify(); })
          .child(gutter(r.state === "running" ? "…" : r.state === "error" ? "✕" : "·", color))
          .child(div().flex_none().font_semibold().text_color(t.muted).child(r.name))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(r.summary)))
        .when(open && Boolean(r.output), (el) => el.child(div().ml(30).mt(4).p(8).rounded(6).bg(t.raised).text_size(11.5).text_color(t.muted).child(r.output)));
    }
    if (r.kind === "ask") {
      const pending = r.state === "pending";
      return v_flex().id(`r${i}`).my(8).ml(30).p(10).gap(8).rounded(8).border_1()
        .border_color(pending ? t.blocked : t.border).bg(t.raised)
        .child(div().text_size(12).text_color(t.muted).child(`${r.tool} wants to run`))
        .child(div().text_size(12.5).text_color(t.foreground).child(r.summary))
        .child(pending
          ? h_flex().gap(6)
              .child(this.button(`allow${i}`, "Allow", t.foreground, t, (cx) => this.post({ type: "answer", id: r.id, allow: true }, cx)))
              .child(this.button(`deny${i}`, "Deny", t.muted, t, (cx) => this.post({ type: "answer", id: r.id, allow: false }, cx)))
          : div().text_size(12).text_color(r.state === "allowed" ? t.done : t.dim).child(r.state === "allowed" ? "Allowed" : "Denied"));
    }
    if (r.kind === "end")
      return div().id(`r${i}`).pl(30).py(6).text_size(11.5).text_color(r.error ? t.blocked : t.dim)
        .child(`${r.error ? "Stopped" : "Done"} in ${(r.ms / 1000).toFixed(1)}s${r.cost != null ? ` · $${r.cost.toFixed(3)}` : ""}`);
    return div().id(`r${i}`);
  }

  render(cx) {
    const t = theme(), v = this.view;
    const status = v?.status ?? "idle";
    return v_flex().id("kodr-chat").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(40).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().size(7).rounded(4).bg(t[status] ?? t.idle))
        .child(div().font_semibold().child("Chat"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim)
          .child(v ? `${v.cwd.split(/[\\/]/).pop()} · ${this.target}` : "")))
      .child(v
        ? v_flex().id("kodr-rows").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(14).pb(12)
            .children(v.rows.map((r, i) => this.row(r, i, t)))
        : v_flex().flex_1().p(16).gap(6).text_color(t.dim).text_size(12.5)
            .child("Focus a kodr-agent terminal to see its chat here.")
            .child("Start one with: herdr-app do terminal.open --argv '[\"node\",\"<kodr-herdr>/sidecar/kodr-agent.mjs\"]' --place right"))
      .when(Boolean(v), (el) => el.child(h_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.border)
        .child(Input.new(this.input).flex_1().h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.surface).text_size(13))
        .when(status === "working" || status === "blocked", (el) =>
          el.child(this.button("stop", "Stop", t.muted, t, (cx) => this.post({ type: "interrupt" }, cx))))));
  }
}
