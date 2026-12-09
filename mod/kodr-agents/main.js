// Kodr's Agents list for the sidebar: the agents part of herdr's sheet-side (0.1.19), with Kodr's additions:
// chat-only sessions (feed/kodr-agent.mjs), each agent's stage under its row (feed/kodr-stages.mjs), and a click
// that opens the view last picked for an agent. agents.js is sheet-side's list; the Kodr parts are marked "Kodr:".
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, panes, spaces, openOverlay, theme, layout, checking, home, readTextFile, exec, setShared } from "herdr";
import { AgentList, groupedBySpace } from "./agents.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, toggleSidebar } from "./sidebar.js";

const icon = (name, size) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();

// An agent shown as Chat (kodr-pane's switch labels its terminal with the chat's pane) opens in Chat: the view
// last picked for it. Terminal closes the chat, so then it's the terminal.
const chatOf = (address) => {
  const p = terminals().find((x) => x.address === address)?.labels?.["kodr.chat"];
  return p && panes().some((x) => x.pane === p) ? p : null;
};

// A chat-only session has no terminal, so herdr doesn't list it. Its pane is named "kodr:<key>", and its daemon's
// live.json says how it's doing.
const sdkKey = (p) => (p.mod === "kodr-chat" && /^kodr:([A-Za-z0-9_-]+)$/.exec(p.name ?? "")?.[1]) || null;
const SDK_PROGRAM = { name: "Claude", icon: "icons/claude.svg", tint: true, agent: true };

export default class KodrAgents extends View {
  init(_props, cx) {
    if (checking()) return;
    this.agents = new AgentList(cx, true, {
      extra: () => this.sdkAgents(),
      stageLine: (t, a) => this.stageLine(t, a),
      viewOf: (a) => chatOf(a.address) ?? a.pane,
      statusOf: (a) => (a.status === "working" && this.stages?.[a.address]?.shellsOnly ? "idle" : a.status),
      shownChat: () => {
        const f = panes().find((p) => p.focused);
        return f && (terminals().find((x) => x.labels?.["kodr.chat"] === f.pane)?.address ?? sdkKey(f));
      },
    });
    // Stages, polled; a failed run keeps the last ones.
    this.stages = {};
    cx.spawn(async (cx) => {
      this.config = JSON.parse((await readTextFile(`${home()}/.kodr-herdr/config.json`).catch(() => null)) ?? "null");
      this.poll(cx);
    });
    cx.timer.every(4000, (cx) => this.poll(cx));
    // Chat-only sessions' states, read often enough that a card shows as Needs you within a second.
    this.sdkLive = {};
    this.sdkDone = new Set();
    cx.timer.every(1000, (cx) => this.pollSdk(cx));
  }

  pollSdk(cx) {
    const keys = panes().map(sdkKey).filter(Boolean);
    if (!keys.length || this.sdkPolling) return;
    this.sdkPolling = true;
    cx.spawn(async (cx) => {
      const next = {};
      for (const k of keys) {
        try { next[k] = JSON.parse((await readTextFile(`${home()}/.kodr-herdr/t/${k}/live.json`)) ?? "null"); } catch {}
      }
      const word = (l) => (!l || l.state === "ended" ? "idle" : l.asking ? "blocked" : l.state === "working" ? "working" : "idle");
      let changed = false;
      for (const k of keys) {
        const was = word(this.sdkLive[k]), now = word(next[k]);
        if (was !== now) changed = true;
        // Finished while you weren't looking: done, until you look (as herdr does for terminals).
        if (was === "working" && now === "idle" && !panes().find((p) => sdkKey(p) === k)?.focused) this.sdkDone.add(k);
      }
      this.sdkLive = next;
      this.sdkPolling = false;
      if (changed) cx.notify();
    });
  }

  sdkAgents() {
    const where = new Map(spaces().flatMap((sp) => sp.tabs.map((tab, i) => [tab.id, { sp, tab, i }])));
    return panes().flatMap((p) => {
      const k = sdkKey(p), w = where.get(p.tab);
      if (!k || !w) return [];
      const l = this.sdkLive[k];
      if (p.focused) this.sdkDone.delete(k);
      const status = !l || l.state === "ended" ? "idle" : l.asking ? "blocked" : l.state === "working" ? "working" : this.sdkDone.has(k) ? "done" : "idle";
      return [{ address: k, pane: p.pane, space: w.sp.id, space_name: w.sp.name, tab: p.tab, tab_index: w.i, tab_name: w.tab.name,
        status, app: "claude-code", program: SDK_PROGRAM, title: w.tab.name, pane_name: p.name, seq: 0, pinned: false, focused: p.focused, sdk: true }];
    });
  }

  // One feed run for every agent on this computer (`vps/t7` has no Kodr state here).
  poll(cx) {
    const ts = [...agents().map((a) => a.address).filter((a) => !a.includes("/")), ...panes().map(sdkKey).filter(Boolean)];
    if (!this.config || this.polling || !ts.length) return;
    this.polling = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-stages.mjs`, ...ts]);
        const next = JSON.parse(r.stdout || "{}");
        if (JSON.stringify(next) !== JSON.stringify(this.stages)) {
          this.stages = next;
          // Claudes that finished but say working while a background shell runs: the chat, pane header and tabs read this too.
          setShared("kodr.shellsOnly", Object.keys(next).filter((k) => next[k].shellsOnly));
          cx.notify();
        }
      } catch {}
      this.polling = false;
    });
  }

  // The stage line under a row, lined up with the name; null when there's nothing to say.
  stageLine(t, a) {
    const st = this.stages?.[a.address];
    // Waiting on you: the state in words, then what it wants ("Needs you · Run npm install"), so a red holder never reads
    // as an error and the row says what to decide before you open it.
    if (a.status === "blocked") return h_flex().pl(22).gap(5).text_size(11.5)
      .child(div().flex_none().font_semibold().text_color(t.blocked).child("Needs you"))
      .when(Boolean(st?.waiting), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`· ${st.waiting}`)));
    if (!st) return null;
    const text = st.stage ?? (st.total && st.done === st.total ? "All tasks done" : null);
    if (!text && !st.total) return null;
    const live = a.status === "working";
    return h_flex().pl(22).gap(6).items_center().text_size(11.5)
      .child(div().flex_1().min_w(0).truncate().text_color(live ? t.muted : t.dim).child(text ?? ""))
      .when(st.total > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${st.done}/${st.total}`)));
  }

  // "Agents 12": the window has no status row to count them.
  title(t, count) {
    const needs = groupedBySpace() ? [...agents(), ...this.sdkAgents()].filter((a) => a.status === "blocked").length : 0;
    return h_flex().gap(6).items_center().child("Agents")
      .when(count > 0, (el) => el.child(div().text_color(t.dim).opacity(0.8).child(String(count))))
      .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
  }

  render() {
    const t = theme();
    if (!this.agents) return div().size_full();
    const node = findNode(layout(), SIDEBAR.id);
    const narrow = !expanded(node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH);
    const grouped = groupedBySpace();
    const count = agents().length + this.sdkAgents().length;
    const sort = h_flex().id("kodr-agent-sort").size(26).flex_none().items_center().justify_center().rounded(7)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .tooltip(`Sort agents: ${grouped ? "Grouped by space" : "Priority"}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
      .child(icon(grouped ? "layers" : "clock", 15));
    return v_flex().size_full().min_h(0).text_size(13)
      .when(!narrow, (el) => el.child(h_flex().h(30).flex_none().px(8).mx(8).mt(6).items_center().justify_between()
        .text_size(11.5).font_medium().text_color(t.dim).child(this.title(t, count)).child(sort)))
      .when(!narrow && count === 0, (el) => el.child(div().px(16).text_size(12).line_height("18px").text_color(t.dim)
        .child("Agents show up here once they report their status.")))
      .child(v_flex().id("kodr-agents").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").children(this.agents.rows(t, narrow)))
      .when(narrow, (el) => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("kodr-agents-expand").text_color(t.dim).hover((s) => s.text_color(t.foreground)).tooltip("Expand sidebar")
          .on_click(toggleSidebar).child("»"))));
  }
}
