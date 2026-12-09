// Kodr's pane header: herdr's own (icon, name, folder, status, split/zoom/close), plus a
// Terminal | Chat switch on Claude terminals started with Kodr's settings. Chat opens beside the
// terminal, zoomed over it; the terminal keeps its pane (parking would drop the agent from herdr's
// Agents list and its "Needs you"). Terminal closes the chat. A chat's × does the same.
// Props from the app: { pane, terminal }. Command: "kodr-pane.toggle" switches the focused pane.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, terminals, spaces, agents, props, run, theme, home, exec, hc, readTextFile, notify, nextCommand, setShared, shared, settings } from "herdr";
import { hereFolder } from "./here.js";
import { attention, allowed, canChat, titleOf } from "./attention.js";

const CHAT = "kodr-chat";
const LABEL = "kodr.chat";
const SHELL = /^(pwsh|powershell|cmd|bash|zsh|fish|sh|nu)(.exe)?$/i;
const kodrHome = () => `${home()}/.kodr-herdr`;
let lastSwap = 0; // shared by every header copy: one swap at a time
const seen = new Map(); // agent statuses, for desktop notifications (one watcher for all copies)
let lastWatch = 0;
let lastMission = 0;
let resumeRan = false; // feed/kodr-resume.mjs, once per start: Claudes a lost terminal dropped come back

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") || cwd.startsWith(h + "\\") ? "~" + cwd.slice(h.length) : cwd;
}

// herdr's sheet-pane: a program that paints its own background colors the header too, with ink that reads on it.
function programInk(theme, background) {
  const rgb = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const light = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  const ink = (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? 0 : 255;
  const mix = (w) => "#" + rgb.map((c) => Math.round(c + (ink - c) * w).toString(16).padStart(2, "0")).join("");
  const foreground = mix(1);
  return { ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12), border: mix(0.25), selected: mix(0.18),
    accent: foreground, working: foreground, blocked: foreground, done: foreground };
}

// Any Claude Code pane can switch: one not started with Kodr's settings is attached on the way.

// The live agent terminal a chat pane shows (labelled when the chat opened).
const agentOf = (chatPane) => terminals().find((x) => x.labels?.[LABEL] === chatPane && x.state === "live") ?? null;
// A chat-only session's pane (feed/kodr-agent.mjs open names it "kodr:<key>"): its key, or null.
const sdkKey = (p) => /^kodr:([A-Za-z0-9_-]+)$/.exec(p?.name ?? "")?.[1] ?? null;

export default class KodrPane extends View {
  init(_props, cx) {
    this.hovered = false;
    this.busy = false;
    this.kodr = null; // does this terminal run a Kodr session? (its session.json exists)
    this.born = Date.now();
    cx.spawn(async (cx) => {
      this.config = JSON.parse((await readTextFile(`${kodrHome()}/config.json`).catch(() => null)) ?? "null");
      cx.notify();
      if (!resumeRan && this.config?.node) {
        resumeRan = true;
        const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-resume.mjs`], { timeout: 30_000 }).catch(() => null);
        const n = JSON.parse(r?.stdout || "{}").resumed?.length ?? 0;
        if (n) notify({ title: "Kodr", body: `Resumed ${n} Claude session${n > 1 ? "s" : ""} herdr lost`, level: "info" });
      }
    });
    this.check(cx);
    cx.timer.every(3000, (cx) => this.check(cx));
    cx.timer.every(1000, () => this.watch());
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const p = this.me();
        // "kodr-pane.review": the Review tab (opened if needed), on the focused pane's session.
        if (c === "review" && p?.focused) {
          const t = p.mod === CHAT ? agentOf(p.pane)?.address : p.terminal;
          if (t) setShared("kodr.review.select", { terminal: t, at: Date.now() });
          const tab = panes().find((x) => x.mod === "kodr-review")?.tab;
          if (tab) run("tab.select", { id: tab });
          else run("tab.new", { name: "Review", mod: "kodr-review" });
          continue;
        }
        // "kodr-pane.mission": Mission in the side panel. Every header copy gets the key: one acts.
        if (c === "mission") {
          if (Date.now() - lastMission < 1000) continue;
          lastMission = Date.now();
          run("layout.select", { stack: "panel-body", child: "mission" });
          run("layout.show", { id: "panel" });
          continue;
        }
        // "kodr-pane.browser": a blank Browser pane beside the focused one.
        if (c === "browser") {
          if (p?.focused) run("pane.split", { direction: "right", pane: p.pane, mod: "herdr-browser", props: { url: "about:blank", key: Date.now().toString(36) } });
          continue;
        }
        // "kodr-pane.new-tab" (Ctrl+Shift+T in Kodr's layout): a terminal tab in the folder you're working in, also from
        // a chat pane, which herdr's tab.new can't see a folder in (it took the space's, often ~).
        if (c === "new-tab") {
          const sp = spaces().find((s) => s.active);
          if (p?.focused) run("tab.new", { space: sp?.id, ...(sp && !sp.machine ? { folder: hereFolder(sp, panes(), terminals()) ?? undefined } : {}) });
          continue;
        }
        // A copy that just appeared (the swap's new pane) mustn't swap straight back.
        if (c !== "toggle" || !p?.focused || Date.now() - this.born < 1500 || Date.now() - lastSwap < 1500) continue;
        if (p.mod === CHAT) this.toTerminal(p.pane, cx);
        else if (canChat(p, this.ended || this.goneNow)) this.toChat(p, cx);
      }
    });
  }

  // A Windows notification when an agent needs the person or finished unseen. Herdr's own toast skips
  // the focused tab even when its window is behind another app; kodr-notify.ps1 skips it only when
  // Herdr is the window in front. Off with "Desktop notifications" in the chat's Ctrl+Shift+M menu; per space
  // (All / Needs me / Off) in the same menu, kept in shared "kodr.notify.spaces" {space id: level}.
  watch() {
    if (Date.now() - lastWatch < 800) return; // every header copy ticks; one of them acts
    lastWatch = Date.now();
    const news = allowed(attention(seen, agents()), shared("kodr.notify.spaces") ?? {});
    const c = this.config;
    if (!news.length || !(shared("kodr.notify.desktop") ?? true) || !c?.herdrApp?.toLowerCase().endsWith(".exe")) return;
    for (const { agent: a, kind } of news) {
      const title = `${a.tab_name || a.title || "Claude"} ${kind === "blocked" ? "needs you" : "is done"}`;
      exec("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", `${c.root}/feed/kodr-notify.ps1`,
        "-Title", title, "-Body", [a.title, a.space_name].filter((x) => x && x !== "~").join(" · "), "-App", c.herdrApp.replace(/\//g, "\\")], { timeout: 10_000 }).catch(() => {});
    }
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  // Keeps Terminal | Chat true to what runs: is this terminal (or, in a chat pane, its agent) still a Claude?
  // Ended (SessionEnd) or gone (killed or crashed inside a shell, which herdr keeps calling claude-code: the shell is
  // in front again and feed/kodr-alive.mjs finds no Claude under it). A chat whose Claude is gone, or whose terminal
  // closed, goes back to the terminal by itself, after two checks in a row (a reload can blink).
  check(cx) {
    const p = this.me();
    if (!p) return;
    const chat = p.mod === CHAT;
    // A chat-only session has no terminal to lose: its daemon's live.json says how it's doing.
    const key = chat && sdkKey(p);
    if (key) {
      cx.spawn(async (cx) => {
        const read = async (f) => { try { return JSON.parse((await readTextFile(`${kodrHome()}/t/${key}/${f}`)) ?? "null"); } catch { return null; } };
        const l = await read("live.json"), s = await read("session.json");
        const st = !l || l.state === "ended" ? null : l.asking ? "blocked" : l.state === "working" ? "working" : null;
        const next = { st, cwd: s?.cwd ?? l?.cwd ?? null, session: Boolean(s?.session ?? l?.session) };
        if (JSON.stringify(next) !== JSON.stringify(this.sdk)) { this.sdk = next; cx.notify(); }
      });
      return;
    }
    const t = chat ? agentOf(p.pane)?.address : p.terminal;
    if (chat && !t) return this.stale(p.pane, cx);
    if (!t) return;
    cx.spawn(async (cx) => {
      const s = await readTextFile(`${kodrHome()}/t/${t}/session.json`).catch(() => null);
      let ended = false;
      try { ended = Boolean(JSON.parse(s ?? "{}").ended); } catch {}
      const kodr = Boolean(s);
      const claude = chat || p.app === "claude-code";
      const gone = claude && !ended ? await this.gone(t) : false;
      if (kodr !== this.kodr || ended !== this.ended || gone !== this.goneNow) { this.kodr = kodr; this.ended = ended; this.goneNow = gone; cx.notify(); }
      if (chat && (ended || gone)) this.stale(p.pane, cx); else this.strikes = 0;
    });
  }

  async gone(t) {
    try {
      const info = JSON.parse((await hc(["get", t])).stdout || "{}");
      const fg = info.foreground;
      if (!fg || fg.pid !== info.pid || !SHELL.test(fg.name ?? "")) return false;
      if (!this.config?.node) return false;
      const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-alive.mjs`, t], { timeout: 15_000 });
      return Boolean(JSON.parse(r.stdout || "{}").gone);
    } catch { return false; }
  }

  stale(pane, cx) {
    this.strikes = (this.strikes ?? 0) + 1;
    if (this.strikes >= 2 && !this.busy && Date.now() - this.born > 5000) { this.strikes = 0; this.toTerminal(pane, cx); }
  }

  // One app command, waited for: the swap's steps must happen in order.
  async app(name, args) {
    const r = await exec(this.config?.herdrApp ?? "herdr-app", ["do", name, JSON.stringify(args)]);
    let out = {};
    try { out = JSON.parse(r.stdout || "{}"); } catch {}
    if (r.code !== 0 || out.error) throw new Error(out.error || r.stderr.trim() || `${name} failed`);
    return out;
  }

  swap(cx, title, steps) {
    if (this.busy) return;
    this.busy = true;
    lastSwap = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try { await steps(); } catch (e) { notify({ title, body: String(e?.message ?? e), level: "error" }); }
      this.busy = false;
      cx.notify();
    });
  }

  // Terminal → Chat: the chat opens beside, then the terminal is parked so the chat has its spot.
  toChat(p, cx) {
    // The layout can be installed without Kodr's Node side (from herdr.dev): say so instead of failing.
    if (!this.config) return notify({ title: "Chat needs Kodr's tools", body: "Kodr's tools aren't installed: clone github.com/noxire-dev/kodr-herdr and run node bin/install.mjs.", level: "error" });
    const terminal = p.terminal;
    const open = terminals().find((x) => x.address === terminal)?.labels?.[LABEL];
    if (open && panes().some((x) => x.pane === open)) { run("pane.focus", { pane: open }); return; }
    const attach = !this.kodr;
    this.swap(cx, "Chat didn't open", async () => {
      // A Claude started outside Kodr: find its session first (chat only, no permission cards).
      if (attach) {
        const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-attach.mjs`, terminal]);
        let res = {};
        try { res = JSON.parse(r.stdout); } catch {}
        if (!res.ok) throw new Error(res.error ?? "Couldn't find this terminal's Claude session");
        this.kodr = true;
      }
      if (p.zoomed) await this.app("pane.zoom", { pane: p.pane });
      const out = await this.app("pane.split", { direction: "right", pane: p.pane, mod: CHAT, props: { terminal } });
      if (!out.pane) throw new Error("herdr didn't open the chat pane");
      await hc(["label", terminal, `${LABEL}=${out.pane}`]);
      await this.app("pane.focus", { pane: out.pane });
      await this.app("pane.zoom", { pane: out.pane });
    });
  }

  // Chat → Terminal: the chat closes. A terminal parked some other way gets its pane back first.
  toTerminal(chatPane, cx) {
    const agent = agentOf(chatPane);
    const own = agent && panes().find((x) => x.terminal === agent.address);
    // Closing a chat-only session's pane ends its Claude (the transcript stays: claude --resume picks it up).
    const key = sdkKey(panes().find((x) => x.pane === chatPane));
    if (key && this.config) exec(this.config.node, [`${this.config.root}/feed/kodr-agent.mjs`, "send", key, JSON.stringify({ type: "stop" })]).catch(() => {});
    if (!agent || own) {
      run("pane.close", { pane: chatPane });
      if (agent) hc(["label", agent.address, `${LABEL}=`]);
      if (own) run("pane.focus", { pane: own.pane });
      return;
    }
    this.swap(cx, "Terminal didn't come back", async () => {
      await this.app("pane.focus", { pane: chatPane });
      const out = await this.app("terminal.keep", { terminal: agent.address, place: "right" });
      await hc(["label", agent.address, `${LABEL}=`]);
      if (out.pane) run("pane.focus", { pane: out.pane });
      await this.app("pane.close", { pane: chatPane });
    });
  }

  // Open in terminal (a chat-only session): one way, once Claude is idle (feed/kodr-agent.mjs terminal).
  toPlainTerminal(key, cx) {
    this.swap(cx, "Didn't open in a terminal", async () => {
      const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-agent.mjs`, "terminal", key]);
      let out = {};
      try { out = JSON.parse(r.stdout || "{}"); } catch {}
      if (!out.ok) throw new Error(out.error ?? (r.stderr.trim() || "kodr-agent terminal failed"));
    });
  }

  button(t, id, name, onClick) {
    return div().id(id).p(3).rounded(4).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(svg(`mods/kodr-pane/${name}.svg`).size(14));
  }

  // Terminal | Chat, always visible: the current view is filled, the other is a target.
  switcher(t, pane, chat, onSwitch) {
    const seg = (id, label, on) => div().id(id).px(8).h(20).flex().items_center().rounded(5).text_size(11.5)
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
      .when(!on, (el) => el.text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground)))
      .when(!on && !this.busy, (el) => el.on_click((_e, cx) => { cx.stop_propagation(); onSwitch(cx); }))
      .child(label);
    return h_flex().flex_none().p(2).gap(2).rounded(7).bg(t.hover)
      .child(seg(`kp-t-${pane}`, "Terminal", !chat))
      .child(seg(`kp-c-${pane}`, "Chat", chat));
  }

  render(cx) {
    const p = this.me();
    if (!p) return div();
    const background = p.program_background;
    const t = background ? programInk(theme(), background) : theme();
    const chat = p.mod === CHAT;
    const agent = chat ? agentOf(p.pane) : null;
    const prog = agent?.program ?? p.program;
    const name = this.goneNow && !chat ? "shell" : chat && sdkKey(p) ? "Claude" : chat && !agent ? "Chat" : p.mod === "kodr-review" ? "Review" : ((prog?.agent || prog?.shell) && prog.name) || titleOf(agent?.title ?? p.title) || prog?.name || "shell";
    const key = chat && sdkKey(p);
    const raw = key ? this.sdk?.st ?? null : this.goneNow ? null : agent ? (["working", "blocked", "done", "idle"].includes(agent.status) ? agent.status : null) : p.status;
    // Finished with a background shell still running: herdr says working, Claude's turn is over (kodr-agents tells).
    const st = raw === "working" && (shared("kodr.shellsOnly") ?? []).includes(agent?.address ?? p.terminal) ? "idle" : raw;
    const cwd = key ? this.sdk?.cwd : agent ? (agent.foreground?.cwd ?? agent.cwd) : p.cwd;
    const pic = key ? svg("icons/claude.svg").size(14).flex_none().text_color("#d97757") : this.goneNow && !chat ? null : icon(prog, 14, p.focused ? t.foreground : t.dim);
    const branch = !key && !agent ? p.branch : null;
    const pane = p.pane;
    const swappable = chat ? Boolean(agent) && !this.goneNow : canChat(p, this.ended || this.goneNow); // a chat with no live terminal, or a pane whose Claude ended, has nothing to switch to
    return h_flex().id(`kp-head-${pane}`).size_full().px(14).gap(8).items_center()
      .when(!background, (el) => el.bg(t.background)).text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      // Left, next to the name: the hover buttons on the right never push it around.
      .when(swappable, (el) => el.child(this.switcher(t, pane, chat, (cx) => (chat ? this.toTerminal(pane, cx) : this.toChat(p, cx)))))
      .when(Boolean(key) && Boolean(this.sdk?.session), (el) => el.child(div().id(`kp-o-${pane}`).px(8).h(22).flex().flex_none().items_center().rounded(6)
        .bg(t.hover).text_size(11.5).text_color(t.muted)
        .when(!this.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); this.toPlainTerminal(key, cx); }))
        .tooltip("Go on in a plain Claude Code terminal, when Claude is idle. The chat closes.")
        .child(this.busy ? "Opening when Claude is idle…" : "Open in terminal")))
      .when(p.zoomed && !chat, (el) => el.child(h_flex().id(`kp-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover((s) => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/kodr-pane/unzoom.svg").size(12))
        .child(`Zoomed · ${panes().filter((o) => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().text_color(t.dim).child(branch ? `${folder(cwd)} · ${branch}` : folder(cwd)))
      // The strip's stamp, as the chat and the Agents list draw it: solid while working or waiting on you, a tint once done.
      .when(["working", "blocked", "done"].includes(st), (el) => {
        const tone = { working: t.working, blocked: t.blocked, done: t.done }[st], solid = st !== "done";
        return el.child(h_flex().flex_none().px(7).h(20).gap(5).items_center().rounded(3).bg(solid ? tone : tone + "24")
          .font_family(settings().font_family ?? "monospace").text_size(11.5).font_semibold().text_color(solid ? t.background : t.foreground)
          .when(st === "working", (b) => b.child(div().size(6).rounded_full().bg(t.background).loop("opacity", { from: 0.25, to: 1, period: 1400 })))
          .child({ working: "WORKING", blocked: "NEEDS YOU", done: "DONE" }[st]));
      })
      .when(this.hovered, (el) => el
        .child(this.button(t, `kp-r-${pane}`, "split-right", () => run("pane.split", { direction: "right", pane })))
        .child(this.button(t, `kp-d-${pane}`, "split-down", () => run("pane.split", { direction: "down", pane })))
        .child(this.button(t, `kp-z-${pane}`, p.zoomed ? "unzoom" : "zoom", () => run("pane.zoom", { pane })))
        .child(this.button(t, `kp-x-${pane}`, "close", (cx) => (chat ? this.toTerminal(pane, cx) : run("pane.close", { pane })))));
  }
}
