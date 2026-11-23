// Browser pane: a page in Kodr's headless Chromium (feed/kodr-browser.mjs starts it, one per machine on CDP port
// 9333), drawn from CDP screencast frames, with clicks, wheel and keys sent back over CDP. Agents attach to the same
// Chromium (Playwright connectOverCDP("http://127.0.0.1:9333")) and drive the page you're looking at.
// Props: { url, key }. The pane remembers its page (localStorage, per props), so a restored layout or a reload
// reattaches to it; key (any unique string) keeps two panes on the same URL apart.
//
// Herdr can't embed a webview, and fs.writeFile drops binary data, so each JPEG frame is written as a small SVG
// wrapping it as a data URL, alternating two files in mods/kodr-browser-frames: herdr reloads a changed image only
// under mods/, and a write inside a mod's own folder reloads that mod.
// ponytail: a frame is a ~300 KB file write; a native webview element in herdr-app replaces all of this.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, theme, props, home, appHome, readTextFile, checking, nextCommand, window as win } from "herdr";
import { WebSocket } from "websocket";
import * as fs from "fs/promises";
import { toUrl, keyToCdp, fit, toPage } from "./input.js";

const DIR = "mods/kodr-browser-frames";
const ICON = "mods/kodr-browser";
const BAR = 34; // toolbar height, taken off the pane for the page's viewport

export default class Browser extends View {
  init(_p, cx) {
    let saved = null;
    try { saved = localStorage.getItem("url"); } catch {}
    this.url = saved || props()?.url || "about:blank";
    // Frame files are named per pane and kept across reloads (which skip close()), so they never pile up.
    let id = null;
    try { id = localStorage.getItem("frames"); } catch {}
    this.id = id || Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem("frames", this.id); } catch {}
    this.n = 0;
    this.frame = null; // { path, width, height }: the last frame, in page (CSS) pixels
    this.state = "starting"; // starting | ready | error | gone
    this.error = null;
    this.loading = false;
    this.nav = { back: false, forward: false };
    this.size = null; // the page area, logical pixels
    this.calls = new Map();
    this.seq = 0;
    this.note = null;
    this.mac = win()?.platform === "macos";
    this.handle = cx.focus_handle();
    this.address = InputState.new({ placeholder: "Type a URL, or a port for a dev server (3000)" });
    this.address.set_value(this.url === "about:blank" ? "" : this.url);
    this.address.on("submit", (_e, cx) => this.go(this.address.value(), cx));
    if (checking()) return;
    this.start(cx);
    cx.spawn(async () => {
      for (;;) if ((await nextCommand()) === "focus") (this.url === "about:blank" ? this.address : this.handle).focus();
    });
  }

  start(cx) {
    this.state = "starting";
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await this.connect(cx); } catch (e) { this.state = "error"; this.error = String(e?.message ?? e); }
      cx.notify();
    });
  }

  async connect(cx) {
    const config = JSON.parse((await readTextFile(`${home()}/.kodr-herdr/config.json`)) ?? "null");
    if (!config?.node) throw new Error("Kodr isn't installed: run node bin/install.mjs");
    const r = await exec(config.node, [`${config.root}/feed/kodr-browser.mjs`], { timeout: 20_000 });
    const out = JSON.parse(r.stdout || "{}");
    if (!out.ok) throw new Error(out.error || r.stderr.trim() || "kodr-browser didn't answer");
    this.port = out.port;
    // Reattach to this pane's page when it's still open: herdr reloads a mod without calling close(), and a
    // restored layout should come back to the same page, not leave the old one running unseen.
    let mine = null;
    try { mine = localStorage.getItem("target"); } catch {}
    const open = mine ? await (await fetch(`http://127.0.0.1:${out.port}/json/list`)).json() : [];
    const target = open.find((x) => x.id === mine && x.type === "page")
      ?? await (await fetch(`http://127.0.0.1:${out.port}/json/new?${encodeURIComponent(this.url)}`, { method: "PUT" })).json();
    this.target = target.id;
    try { localStorage.setItem("target", target.id); } catch {}
    this.ws = await WebSocket.connect(target.webSocketDebuggerUrl);
    await fs.mkdir(`${appHome()}/${DIR}`, { recursive: true });
    cx.spawn(async (cx) => this.pump(cx));
    await this.send("Page.enable");
    this.state = "ready";
    await this.resize();
    await this.send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: 3840, maxHeight: 2400 });
  }

  send(method, params = {}) {
    if (!this.ws) return Promise.resolve(null);
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.calls.set(id, resolve);
      this.ws.write(JSON.stringify({ id, method, params })).catch(() => resolve(null));
    });
  }

  async pump(cx) {
    for (;;) {
      let msg;
      try { msg = JSON.parse(await this.ws.read()); } catch {
        if (this.closing) return;
        this.ws = null;
        this.state = "gone";
        cx.notify();
        return;
      }
      if (msg.id) { this.calls.get(msg.id)?.(msg.result ?? null); this.calls.delete(msg.id); continue; }
      const p = msg.params ?? {};
      if (msg.method === "Page.screencastFrame") {
        const { deviceWidth: w, deviceHeight: h } = p.metadata;
        const path = `${DIR}/${this.id}-${this.n++ % 2}.svg`;
        await fs.writeFile(`${appHome()}/${path}`, `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" preserveAspectRatio="none" xlink:href="data:image/jpeg;base64,${p.data}"/></svg>`).catch(() => {});
        this.send("Page.screencastFrameAck", { sessionId: p.sessionId });
        this.frame = { path, width: w, height: h };
        cx.notify();
      } else if ((msg.method === "Page.frameNavigated" && !p.frame.parentId) || msg.method === "Page.navigatedWithinDocument") {
        this.url = p.frame?.url ?? p.url;
        try { localStorage.setItem("url", this.url); } catch {}
        this.address.set_value(this.url === "about:blank" ? "" : this.url);
        this.history(cx);
        cx.notify();
      } else if (msg.method === "Page.frameStartedLoading" && p.frameId === this.target) {
        this.loading = true;
        cx.notify();
      } else if (msg.method === "Page.frameStoppedLoading" && p.frameId === this.target) {
        this.loading = false;
        cx.notify();
      }
    }
  }

  history(cx) {
    cx.spawn(async (cx) => {
      const h = await this.send("Page.getNavigationHistory");
      if (!h) return;
      this.entries = h.entries;
      this.at = h.currentIndex;
      this.nav = { back: h.currentIndex > 0, forward: h.currentIndex < h.entries.length - 1 };
      cx.notify();
    });
  }

  step(by) {
    const e = this.entries?.[this.at + by];
    if (e) this.send("Page.navigateToHistoryEntry", { entryId: e.id });
  }

  go(text, cx) {
    const url = toUrl(text);
    if (!url) return;
    this.handle.focus();
    if (this.state !== "ready") { this.url = url; return this.start(cx); }
    this.send("Page.navigate", { url });
  }

  async resize() {
    if (!this.size) return;
    await this.send("Emulation.setDeviceMetricsOverride", {
      width: Math.max(1, Math.round(this.size.width)), height: Math.max(1, Math.round(this.size.height)),
      deviceScaleFactor: this.mac ? 2 : 1, mobile: false, // ponytail: herdr doesn't expose the display scale
    });
  }

  box() { return fit(this.size, this.frame); }

  mouse(type, e, extra = {}) {
    const at = toPage(e.local_position, this.box());
    if (!at || !this.ws) return;
    const modifiers = (e.modifiers?.alt ? 1 : 0) | (e.modifiers?.control ? 2 : 0) | (e.modifiers?.platform ? 4 : 0) | (e.modifiers?.shift ? 8 : 0);
    return this.send("Input.dispatchMouseEvent", { type, ...at, modifiers, ...extra });
  }

  move(e) {
    if (this.moving) return; // one in flight: a fast pointer would queue more moves than the page can take
    this.moving = true;
    const buttons = this.pressed ? { button: this.pressed, buttons: this.pressed === "left" ? 1 : 2 } : {};
    Promise.resolve(this.mouse("mouseMoved", e, buttons)).finally(() => { this.moving = false; });
  }

  key(e, cx) {
    const k = keyToCdp(e, this.mac);
    if (!k || !this.ws) return;
    cx.stop_propagation();
    if (k.paste) {
      const text = cx.read_from_clipboard();
      if (text) this.send("Input.insertText", { text });
    } else if (k.copy || k.cut) {
      cx.spawn(async (cx) => {
        const r = await this.send("Runtime.evaluate", { expression: "String(getSelection()) || (document.activeElement?.value ?? '').slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)", returnByValue: true });
        const text = r?.result?.value;
        if (text) cx.write_to_clipboard(text);
        if (k.cut) this.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
      });
    } else for (const ev of k.send) this.send("Input.dispatchKeyEvent", ev);
  }

  async close() {
    this.closing = true;
    if (this.target && this.port) await fetch(`http://127.0.0.1:${this.port}/json/close/${this.target}`).catch(() => {});
    for (const i of [0, 1]) await fs.unlink(`${appHome()}/${DIR}/${this.id}-${i}.svg`).catch(() => {});
  }

  render() {
    const t = theme();
    const tool = (id, icon, on, enabled = true) => div().id(id).flex_none().size(24).flex().items_center().justify_center().rounded(4)
      .text_color(enabled ? t.dim : t.border)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); on(cx); }))
      .child(svg(`${ICON}/${icon}.svg`).size(14));

    const center = (text, color, action) => v_flex().size_full().items_center().justify_center().gap(10).p(24)
      .child(div().max_w(460).text_size(13).text_color(color).text_center().child(text))
      .when(Boolean(action), (el) => el.child(div().id("kb-act").px(10).h(26).flex().items_center().rounded(4).border_1().border_color(t.border)
        .text_size(12).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => action[1](cx)).child(action[0])));

    const box = this.box();
    const body = this.state === "error" ? center(`Couldn't start the browser: ${this.error}`, t.blocked, ["Retry", (cx) => this.start(cx)])
      : this.state === "gone" ? center("The browser closed.", t.dim, ["Reopen", (cx) => this.start(cx)])
      : this.state === "starting" ? center("Starting the browser…", t.dim)
      : this.url === "about:blank" ? center(`Type a URL above, or just a dev server's port: 3000 opens localhost:3000. Agents can drive this page too, over CDP on port ${this.port}.`, t.dim)
      : !this.frame || !box ? center("Loading…", t.dim)
      : div().w(box.width).h(box.height).child(image(this.frame.path).size_full());

    return v_flex().id("root").size_full().bg(t.background).text_size(13)
      .on_size_change((size, cx) => {
        this.size = { width: size.width, height: Math.max(1, size.height - BAR) };
        this.resize();
        cx.notify();
      })
      .child(h_flex().flex_none().h(BAR).px(6).gap(2).items_center().border_b_1().border_color(t.border).bg(t.surface ?? t.background)
        .child(tool("kb-back", "back", () => this.step(-1), this.nav.back))
        .child(tool("kb-fwd", "forward", () => this.step(1), this.nav.forward))
        .child(this.loading ? tool("kb-stop", "stop", () => this.send("Page.stopLoading"))
          : tool("kb-reload", "reload", (cx) => (this.state === "ready" ? this.send("Page.reload") : this.start(cx))))
        .child(h_flex().flex_1().min_w(0).h(24).mx(4).px(8).items_center().rounded(4).bg(t.background).border_1().border_color(t.border)
          .child(Input.new(this.address).flex_1().h_full().text_size(12.5)))
        .child(div().id("kb-cdp").flex_none().px(6).h(22).flex().items_center().rounded(4).text_size(11).text_color(t.dim)
          .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => {
            if (!this.port) return;
            cx.write_to_clipboard(`http://127.0.0.1:${this.port}`);
            this.note = "copied";
            cx.notify();
            cx.timer.after(1500, (cx) => { this.note = null; cx.notify(); });
          })
          .child(this.note === "copied" ? "Copied" : this.state === "ready" ? `CDP ${this.port}` : ""))
        .child(tool("kb-ext", "external", (cx) => cx.open_url(this.url), /^https?:/.test(this.url))))
      .child(div().flex_none().h(2).when(this.loading, (el) => el.bg(t.accent)))
      .child(div().id("kb-view").flex_1().min_h(0).overflow_hidden().track_focus(this.handle)
        .on_mouse_down("left", (e) => { this.handle.focus(); this.pressed = "left"; this.mouse("mousePressed", e, { button: "left", clickCount: e.click_count }); })
        .on_mouse_up("left", (e) => { this.pressed = null; this.mouse("mouseReleased", e, { button: "left", clickCount: e.click_count }); })
        .on_mouse_down("right", (e) => { this.handle.focus(); this.mouse("mousePressed", e, { button: "right", clickCount: 1 }); })
        .on_mouse_up("right", (e) => this.mouse("mouseReleased", e, { button: "right", clickCount: 1 }))
        .on_mouse_move((e) => this.move(e))
        .on_scroll_wheel((e) => this.mouse("mouseWheel", e, { deltaX: -e.delta.x, deltaY: -e.delta.y }))
        .on_key_down((e, cx) => this.key(e, cx))
        .child(body));
  }
}
