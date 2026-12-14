// Chat view of a Claude Code session, laid out as flight strips (a holder end per turn carrying its state; the latest turn is the Now strip).
// Rows come from the session's transcript (feed/kodr-feed.mjs); messages, slash commands and keys
// go to the terminal with hc, so the terminal and the chat are two views of one session.
// Permission cards answer the PermissionRequest hook. Opened by kodr-pane's switch (props.terminal).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, TextView, ScrollHandle, InputState, Input } from "gpui-base";
import { focused, props, home, appHome, readTextFile, writeTextFile, exec, hc, agents, panes, terminals, notify, run, openOverlay, setShared, shared, theme, settings, window, nextCommand } from "herdr";
import { icon, diffView, button, questionCard, planCard, todosPanel } from "./cards.js";
import { yapRow, yapStrip } from "./yap.js";
import { crewRow } from "./crew.js";
import { splitBlocks, fenced, keepLines, escapeTags } from "./blocks.js";
import { turns, summary, headline, plain, mergeTurns } from "./turns.js";
import { hits as findHits, findRe, markMarkdown, countMarks, MARK } from "./find.js";
import { ts, zoom, chatFont, codeFont, SIZES, FONTS } from "./size.js";
import { draftOf, clearKeys, dropImageKeys } from "./draft.js";

const root = () => `${home()}/.kodr-herdr`;
const termDir = (terminal) => `${root()}/t/${terminal}`;
const ALLOW = { behavior: "allow" };
const DENY = { behavior: "deny", message: "The person declined this in the chat." };

// Claude Code's permission modes, as its status line names them; Shift+Tab cycles the available ones.
const MODES = [
  { id: "manual", label: "Ask", desc: "Asks before edits and commands" },
  { id: "acceptEdits", label: "Accept edits", desc: "Edits files without asking; asks before commands" },
  { id: "auto", label: "Auto", desc: "Approves safe actions itself; asks before risky ones" },
  { id: "plan", label: "Plan", desc: "Reads and plans; changes nothing" },
  { id: "bypass", label: "Bypass", desc: "Never asks. Only in a repo you trust" },
];
const modeOf = (id) => MODES.find((m) => m.id === id);
const MODE_SCREEN = [[/bypass permissions on/i, "bypass"], [/accept edits on/i, "acceptEdits"], [/plan mode on/i, "plan"], [/auto mode on/i, "auto"], [/manual mode on/i, "manual"]];
const TOOL_ICON = { Read: "file", Write: "pencil", Edit: "pencil", MultiEdit: "pencil", NotebookEdit: "pencil",
  Bash: "terminal", PowerShell: "terminal", Grep: "search", Glob: "search", WebFetch: "globe", WebSearch: "globe",
  Task: "agent", Agent: "agent", TodoWrite: "list", TaskCreate: "list", TaskUpdate: "list", TaskList: "list", Skill: "sparkle", AskUserQuestion: "at", ExitPlanMode: "list" };
const TOOL_VERB = { Read: "Read", Write: "Write", Edit: "Edit", MultiEdit: "Edit", Bash: "Run", PowerShell: "Run",
  Grep: "Search", Glob: "Find", WebFetch: "Fetch", WebSearch: "Search the web", Task: "Agent", Agent: "Agent",
  TodoWrite: "Update plan", TaskCreate: "Add task", TaskUpdate: "Update task", TaskList: "List tasks", Skill: "Skill", AskUserQuestion: "Question", ExitPlanMode: "Plan" };
// The Browser pane's tools (browser/tools.mjs), however the MCP server is named in Claude's config.
const BROWSER_TOOL = /^mcp__herdr-browser__(\w+)$/;
const BROWSER_VERB = { navigate: "Open", click: "Click", type: "Type into", point: "Point out", read_page: "Read the page",
  screenshot: "Screenshot", scroll: "Scroll", list_tabs: "List tabs", switch_tab: "Switch tab", close_tabs: "Close tabs" };
// Per-space notification levels, as mod/kodr-pane/attention.js names them (a mod can't import another mod's files).
const NOTIFY_LEVELS = [["all", "All"], ["needs", "Needs me"], ["off", "Off"]];
const MAX_W = 960;
const FADE_MS = 220;
// Flight strips: a session's turn is a strip whose holder end (GUTTER wide) carries its state and stamp; the strip's
// words start at BODY_X. Older log entries hang off the same column so everything lines up with the holders.
const GUTTER = 92;
const BODY_X = GUTTER + 22;
const STEP_VERB = { Read: "read", Write: "write", Edit: "edit", MultiEdit: "edit", NotebookEdit: "edit", Bash: "run", PowerShell: "run",
  Grep: "grep", Glob: "find", WebFetch: "fetch", WebSearch: "search", Task: "agent", Agent: "agent", TodoWrite: "plan",
  TaskCreate: "task", TaskUpdate: "task", TaskList: "tasks", Skill: "skill", AskUserQuestion: "ask", ExitPlanMode: "plan", ToolSearch: "load" };
// What a step under way is doing, for the Now view's big line.
const DOING = { Read: "Reading", Write: "Writing", Edit: "Editing", MultiEdit: "Editing", NotebookEdit: "Editing", Bash: "Running", PowerShell: "Running",
  Grep: "Searching for", Glob: "Finding", WebFetch: "Fetching", WebSearch: "Searching the web for", Task: "Running an agent", Agent: "Running an agent",
  TodoWrite: "Updating the plan", TaskCreate: "Adding a task", TaskUpdate: "Updating a task", Skill: "Using skill", ToolSearch: "Loading tools" };
const BROWSER_DOING = { navigate: "Opening", click: "Clicking", type: "Typing into", point: "Pointing out", read_page: "Reading the page",
  screenshot: "Looking at the page", scroll: "Scrolling", list_tabs: "Listing tabs", switch_tab: "Switching tabs", close_tabs: "Closing tabs" };
const dur = (ms) => { if (ms == null) return null; const s = Math.round(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
const clock = (at) => { const d = new Date(at ?? NaN); return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

// "claude-haiku-5-5" → "Haiku 5.5"
// Tools whose object is a path, a pattern or a command: drawn in the code font.
const CODE_OBJECT = new Set(["Bash", "Read", "Edit", "MultiEdit", "Write", "Glob", "Grep", "NotebookEdit", "LS", "PowerShell"]);

// a with p of b mixed in (#rrggbb).
function mix(a, b, p) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}/i.test(a ?? "") || !/^#[0-9a-f]{6}/i.test(b ?? "")) return a;
  const x = rgb(a), y = rgb(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * p).toString(16).padStart(2, "0")).join("");
}
// A tinted holder's text: the state's colour, lifted toward the ink until it reads on the tint (4.5:1).
const tintInk = (t, tone) => readable(tone, t.foreground, mix(t.raised, tone, 0x24 / 255));

// Text that must read on the chat's background (4.5:1): the theme's dim, lifted toward the foreground until it does.
function readable(c, fg, bg) {
  const hex = /^#[0-9a-f]{6}/i;
  if (![c, fg, bg].every((x) => hex.test(x ?? ""))) return c;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (v) => {
    const [r, g, b] = v.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const a = rgb(c), f = rgb(fg), lb = lum(rgb(bg));
  for (let k = 0; k <= 1; k += 0.05) {
    const m = a.map((x, i) => Math.round(x + (f[i] - x) * k)), l = lum(m);
    if ((Math.max(l, lb) + 0.05) / (Math.min(l, lb) + 0.05) >= 4.5) return "#" + m.map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  return fg;
}

// The model menu's choices: what /model <id> (or the SDK's setModel) takes. "default" is the account's own.
const MODELS = [["default", "default", "your account's default"], ["claude-fable-5-2", "fable 5.2", "most capable"],
  ["claude-opus-5-5", "opus 5.5", "deep work, strong coding"], ["claude-sonnet-5-5", "sonnet 5.5", "fast, most everyday work"],
  ["claude-haiku-5-5", "haiku 5.5", "fastest, quick tasks"]];

const modelName = (m) => {
  if (!m) return "Model"; // none in the transcript yet
  if (m === "default") return "Default";
  const [fam, ...v] = m.replace(/^claude-/, "").replace(/-\d{8}$/, "").split("-");
  return `${fam[0].toUpperCase()}${fam.slice(1)} ${v.join(".")}`.trim();
};

export default class KodrChat extends View {
  init(_props, cx) {
    this.target = null;
    this.view = null;
    this.error = null;
    this.open = new Set();
    this.shut = new Set(); // turns still working that the person folded (a working turn is open, as in the terminal)
    this.ticks = 0;
    this.images = []; // pasted images now in Claude's input: { path } for the preview
    this.menu = null; // { kind: "/" | "$" | "@", start, end, items, index }
    this.modeMenu = false;
    this.modeBusy = null; // the mode being switched to
    this.modeNote = null; // why the last switch didn't land
    this.qa = new Map(); // ask id → { sel: Map(question → Set(label)), other: Map(question → InputState) }
    this.pending = []; // sent, not in the transcript yet: { text, at }
    this.todosOpen = true;
    this.hover = null; // the reply row under the pointer (its Quote button)
    this.copied = null; // the Copy button that just copied, for its "Copied" tick
    this.follow = true; // keep the newest row in view; off while the person has scrolled up to read
    this.away = 0; // how far up they've scrolled, in pixels, as the wheel reported it
    this.unseen = false; // rows arrived while they were scrolled up
    this.newFrom = Infinity; // rows from this index just arrived and fade in from bornAt (Deft's arrival)
    this.bornAt = 0;
    this.typing = false; // the message box has the keyboard
    this.yap = null; // the YAP daemon's view of this repo (feed/kodr-yap.mjs peers), null while unknown or down
    this.yapOpen = false;
    this.answering = null; // { key, to, re, input, error }: answering a YAP message
    this.data = { commands: [], files: [] };
    // Find (Ctrl+F): findQ is the query in use (typing settles for 150 ms: a redraw rebuilds every row), findList
    // the rows holding it, oldest first, findAt the current one, seekRow the row to bring into view.
    this.findOpen = false; this.findQ = ""; this.findList = []; this.findAt = -1; this.findKey = null; this.seekRow = null;
    this.findBox = InputState.new({ placeholder: "Find in this chat" });
    this.findKeys = cx.focus_handle();
    this.rootKeys = cx.focus_handle();
    this.findBox.on("change", (_e, cx) => {
      const gen = (this.findGen = (this.findGen ?? 0) + 1);
      cx.timer.after(150, (cx) => { if (gen === this.findGen) { this.findQ = this.findBox.value().trim(); cx.notify(); } });
    });
    // From the newest hit up: Enter goes to the older one, Shift+Enter the newer.
    this.findBox.on("submit", (e, cx) => this.findStep(e?.shift ? 1 : -1, cx));
    this.scroll = ScrollHandle.new();
    this.menuScroll = ScrollHandle.new();
    // The textarea takes ↑ ↓ Tab and Escape for itself (caret, indent): while a / $ @ menu is open, bindings of ours,
    // matched at the textarea's own depth and added after its own, win them.
    try {
      cx.bind_keys([["up", "kodr_menu_up"], ["down", "kodr_menu_down"], ["tab", "kodr_menu_pick"], ["escape", "kodr_menu_close"]]
        .map(([keystroke, action]) => ({ keystroke, action, context: "KodrMenu > Input" })));
    } catch {}
    this.input = TextareaState.new({ placeholder: "ask Claude · / command · $ skill · @ file" });
    this.input.set_auto_grow(2, 10);
    this.input.on("change", (_e, cx) => this.changed(cx));
    this.input.on("submit", (e, cx) => this.submitted(e, cx));
    this.mods = {};
    this.prevValue = "";
    this.input.on("paste_other", (_e, cx) => this.pasteImage(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; this.mods = {}; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; this.mods = {}; cx.notify(); });
    cx.spawn(async (cx) => {
      this.config = JSON.parse((await readTextFile(`${root()}/config.json`).catch(() => null)) ?? "null");
      this.tick(cx);
    });
    cx.timer.every(1000, (cx) => this.tick(cx));
    // The second step of anchoring on your latest message (see render).
    // Fires once the first step has landed (the view is at its end), so the two requests never share a layout.
    cx.timer.every(40, (cx) => {
      if (!this.anchorStep) return;
      const o = this.scroll.offset(), v = this.scroll.viewport_size(), c = this.scroll.content_size();
      if (o.y + v.height < c.height - 1 && ++this.anchorWait < 12) return;
      this.anchorStep = false;
      this.anchorWait = 0;
      this.anchorFire = true;
      cx.notify();
    });
    // A chat-only session streams its reply into live.json: read just that, four times a second, while it works.
    cx.timer.every(250, (cx) => {
      const sdk = this.view?.sdk, t = this.target;
      if (!sdk || this.streaming) return;
      this.streaming = true;
      cx.spawn(async (cx) => {
        try {
          const l = JSON.parse((await readTextFile(`${termDir(t)}/live.json`).catch(() => null)) ?? "null");
          const sdk = this.view?.sdk;
          if (l && this.target === t && sdk && (l.partial !== sdk.partial || l.state !== sdk.state || (l.asking ?? 0) !== sdk.asking || (l.blocks ?? 0) !== (sdk.blocks ?? 0))) {
            // A turn or a card began or ended, or a block (a tool call, its result, a reply) landed: read the rows now, not at the next tick.
            if (l.state !== sdk.state || (l.asking ?? 0) !== sdk.asking || (l.blocks ?? 0) !== (sdk.blocks ?? 0)) this.refresh(cx);
            this.view.sdk = { ...sdk, state: l.state, partial: l.partial || "", asking: l.asking ?? 0, blocks: l.blocks ?? 0 };
            // No scroll: the thread holds still on your latest message while the reply streams in under it.
            cx.notify();
          }
        } catch {} finally { this.streaming = false; }
      });
    });
    // Keys (or herdr-app do): "kodr-chat.modes" opens the permission menu; "kodr-chat.mode-plan"
    // (mode-manual, -acceptEdits, -auto, -bypass) switches straight to that mode.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "fork-toggle") this.toggleFork(cx);
        // Draws every hover-only control at once, for screenshots (nobody hovers in one): herdr-app do kodr-chat.hovers
        else if (c === "hovers") { this.hovers = !this.hovers; cx.notify(); }
        // Opens every turn and tool group, for screenshots: herdr-app do kodr-chat.unfold (again to fold back).
        else if (c === "unfold") { this.unfolded = !this.unfolded; cx.notify(); }
        else if (c === "notify-toggle") this.toggleNotify(cx);
        // The look from a key or script: kodr-chat.size-<s|m|l>, kodr-chat.font-<zed|default|system|mono>.
        else if (c.startsWith("size-") && SIZES.some(([k]) => k === c.slice(5))) { setShared("kodr.chat.size", c.slice(5)); cx.notify(); }
        else if (c.startsWith("font-") && FONTS.some(([k]) => k === c.slice(5))) { setShared("kodr.chat.font", c.slice(5)); cx.notify(); }
        // Ctrl+F's bar from a script, in the chat of one terminal only (never every open chat):
        // kodr-chat.find:<terminal>:<query>, find-next:<terminal>, find-prev:<terminal>, find-close:<terminal>.
        // The composer from a script, for screenshots of its menus: kodr-chat.compose:<terminal>:<text>, menu-down:<terminal>.
        // Pasting the clipboard's image and its × too: kodr-chat.paste-image:<terminal>, drop-image:<terminal>:<n from 0>.
        // Enter and Ctrl+Enter on what the box holds: send:<terminal>, send-flip:<terminal>.
        else if (/^(compose|menu-down|paste-image|drop-image|send|send-flip):/.test(c)) {
          const [verb, term, ...text] = c.split(":");
          if (term !== this.target) continue;
          if (verb === "menu-down") this.menuMove(1, cx);
          else if (verb === "send" || verb === "send-flip") this.send(cx, verb === "send-flip");
          else if (verb === "paste-image") this.pasteImage(cx);
          else if (verb === "drop-image") this.dropImage(Number(text[0]), cx);
          else { const v = text.join(":"); this.input.set_value(v); this.input.set_selected_range({ start: v.length, end: v.length }); this.prevValue = v; this.complete(cx); }
        }
        else if (/^find(-next|-prev|-close)?:/.test(c)) {
          const [verb, term, ...q] = c.split(":");
          if (term !== this.target) continue;
          if (verb === "find") this.openFind(cx, q.join(":"));
          else if (verb === "find-close") this.closeFind(cx);
          else this.findStep(verb === "find-next" ? 1 : -1, cx);
        }
        else if (c === "opts") { this.modeMenu = this.modeMenu === "opts" ? false : "opts"; this.menu = null; cx.notify(); }
        else if (c === "model") { this.modeMenu = this.modeMenu === "model" ? false : "model"; this.menu = null; cx.notify(); }
        else if (c.startsWith("model-") && MODELS.some(([id]) => id === c.slice(6))) this.setModel(c.slice(6), cx);
        else if (c === "modes") { this.modeMenu = this.modeMenu === "modes" ? false : "modes"; this.menu = null; cx.notify(); }
        else if (c.startsWith("mode-") && modeOf(c.slice(5))) this.setMode(c.slice(5), cx);
      }
    });
  }

  // herdr's word for the agent, except that a spinner on Claude's screen means it works (herdr's status can lag behind),
  // and a turn that ended with a shell left running doesn't.
  status() {
    const sdk = this.view?.sdk;
    if (sdk) return sdk.alive && sdk.asking ? "blocked" : sdk.alive && sdk.state === "working" ? "working" : sdk.alive ? "idle" : "done";
    const s = agents().find((a) => a.address === this.target)?.status ?? "idle";
    if (s !== "blocked" && this.view?.live) return "working";
    // Finished, with only a background shell left running: herdr still says working (kodr-agents tells, from Claude's status).
    return s === "working" && (shared("kodr.shellsOnly") ?? []).includes(this.target) ? "idle" : s;
  }

  // A chat opened by the pane switch shows its own agent; otherwise it follows focus.
  tick(cx) {
    // The window lost focus: whatever modifiers were held are let go somewhere we cannot hear (see on_mouse_down below).
    if (window()?.active === false) this.mods = {};
    if (!this.config) return;
    const t = props()?.terminal ?? focused()?.terminal;
    this.ticks++;
    // A new chat-only session (kodr-agent.mjs open): its Claude starts from here, once.
    const st = props()?.start;
    if (st && !this.started) {
      this.started = true;
      cx.spawn(async () => {
        if (!(await readTextFile(`${termDir(t)}/live.json`).catch(() => null))) await exec(this.config.node, [`${this.config.root}/feed/kodr-agent.mjs`, "start", t, ...st]).catch(() => null);
      });
    }
    if (t && t !== this.target) {
      cx.spawn(async (cx) => {
        if (!(await readTextFile(`${termDir(t)}/session.json`).catch(() => null))) return;
        if (!props()?.terminal && focused()?.terminal !== t) return;
        this.target = t;
        this.view = null;
        this.refresh(cx);
        this.loadCompletions(cx);
      });
      return;
    }
    const busy = ["working", "blocked"].includes(this.status());
    if (this.target && (busy || this.dirty || this.ticks % 4 === 0)) this.refresh(cx);
    if (this.view && this.ticks % 5 === 1) this.loadPeers(cx);
  }

  refresh(cx) {
    if (this.loading) { this.dirty = true; return; }
    this.loading = true;
    this.dirty = false;
    const t = this.target;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-feed.mjs`, t]);
        if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || "the feed failed");
        const next = JSON.parse(r.stdout);
        if (!next.none && this.target === t) {
          next.mode ??= this.view?.mode ?? null; // a dialog hides the status line: keep the last mode
          const last = JSON.stringify(next.rows.at(-1)), prev = JSON.stringify(this.view?.rows?.at(-1));
          if (last !== prev || next.rows.length !== this.view?.rows?.length) { if (!this.follow) this.unseen = true; }
          const before = this.view?.session === next.session ? this.view.rows.length : null;
          if (before != null && next.rows.length > before) {
            this.newFrom = before;
            this.bornAt = Date.now();
            // Driven here, not by a GPUI transition: it always ends fully drawn, even if no frame came in between.
            cx.spawn(async (cx) => {
              while (Date.now() - this.bornAt < FADE_MS) { await cx.sleep(16); cx.notify(); }
              if (this.newFrom === before) this.newFrom = Infinity;
              cx.notify();
            });
          }
          this.view = next;
          if (next.draft && this.here()) this.adopt(cx);
          const draft = shared("kodr.fork.draft");
          if (draft?.session === next.session) { setShared("kodr.fork.draft", null); if (!this.input.value().trim()) this.input.set_value(draft.text); }
          this.error = null;
          // Sent from here and now in the transcript: compared without spacing (a paste's tabs and line breaks can differ).
          const flat = (x) => x.replace(/\s+/g, " ").trim();
          const said = new Set(next.rows.filter((r) => r.kind === "user").map((r) => flat(r.text)));
          // A slash command that only opens a panel (/cost) never reaches the transcript: its "Sending…" goes sooner.
          this.pending = this.pending.filter((p) => !said.has(flat(p.text)) && Date.now() - p.at < (p.text.startsWith("/") ? 15_000 : 120_000));
        }
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  // Who else works in this repo, from the YAP daemon (hidden when it isn't running).
  loadPeers(cx) {
    const v = this.view;
    if (!v?.cwd || this.yapLoading) return;
    this.yapLoading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-yap.mjs`, "peers", v.cwd, (v.session ?? "").slice(0, 8)]);
        const y = JSON.parse(r.stdout || "{}");
        this.yap = y.ok ? y : null;
      } catch { this.yap = null; }
      finally { this.yapLoading = false; cx.notify(); }
    });
  }

  startReply(key, r, cx) {
    const input = InputState.new({ placeholder: r.type === "question" || r.type === "blocker" ? `Your answer to ${r.from}` : `Reply to ${r.from}` });
    input.on("change", (_e, cx) => cx.notify());
    input.on("submit", (_e, cx) => this.sendReply(cx));
    this.answering = { key, to: r.from, re: r.id ?? null, input, error: null };
    input.focus();
    cx.notify();
  }

  // Through the daemon, as the person at this machine (YAP marks it as a local sender).
  sendReply(cx) {
    const rp = this.answering, text = rp?.input.value().trim();
    if (!rp || !text) return;
    const args = [`${this.config.root}/feed/kodr-yap.mjs`, "say", this.view.cwd, rp.to, ...(rp.re ? ["--re", rp.re] : []), text];
    cx.spawn(async (cx) => {
      const r = await exec(this.config.node, args).catch((e) => ({ stdout: JSON.stringify({ error: String(e) }) }));
      let res = {};
      try { res = JSON.parse(r.stdout); } catch {}
      if (res.ok) this.answering = null;
      else rp.error = res.down ? "The yap daemon isn't running." : /^no live session/.test(res.error ?? "") ? `${rp.to} has ended; yap only reaches running sessions.` : res.error ?? "yap didn't take the message.";
      cx.notify();
    });
  }

  loadCompletions(cx) {
    const t = this.target;
    cx.spawn(async (cx) => {
      const r = await exec(this.config.node, [`${this.config.root}/feed/kodr-complete.mjs`, t]).catch(() => null);
      try { if (r?.code === 0 && this.target === t) this.data = JSON.parse(r.stdout); } catch {}
      cx.notify();
    });
  }

  // The / $ or @ word under the cursor opens a menu of commands, skills or files. / only counts at the start.
  complete(cx) {
    const text = this.input.value(), at = this.input.selected_range().start;
    const before = text.slice(0, at), m = /(^|\s)([/@$])([^\s]*)$/.exec(before);
    if (!m || (m[2] === "/" && before.trim() !== m[2] + m[3])) { this.menu = null; cx.notify(); return; }
    const q = m[3].toLowerCase(), kind = m[2];
    // / lists everything Claude's own / menu does (skills too); $ only the skills.
    const pool = kind === "@" ? this.data.files.map((f) => ({ label: f, desc: "", tag: "" }))
      : this.data.commands.filter((c) => kind === "/" || c.kind === "skill").map((c) => ({ label: c.name, desc: c.desc, tag: c.kind }));
    // Starts-with first (a file's name, a plugin skill's name after its "plugin:"), then the name contains it, then the
    // description does. The list scrolls.
    const starts = [], has = [], about = [];
    for (const it of pool) {
      const l = it.label.toLowerCase(), base = kind === "@" ? l.split("/").pop() : l.split(":").pop();
      if (base.startsWith(q) || l.startsWith(q)) starts.push(it);
      else if (l.includes(q)) has.push(it);
      else if (kind !== "@" && q.length > 2 && it.desc.toLowerCase().includes(q)) about.push(it);
    }
    const items = [...starts, ...has, ...about].slice(0, 200);
    // Nothing matches: the menu stays, saying so (keys pass through to the box).
    this.menu = { kind, start: at - m[3].length - 1, end: at, items, index: 0 };
    this.menuSeek = true;
    cx.notify();
  }

  menuMove(step, cx) {
    if (!this.menu?.items.length) return;
    const n = this.menu.items.length;
    this.menu.index = (this.menu.index + step + n) % n;
    this.menuSeek = true;
    cx.notify();
  }

  accept(cx) {
    if (!this.menu?.items.length) { this.menu = null; cx.notify(); return; }
    const { kind, start, end, items, index } = this.menu;
    const text = this.input.value(), insert = `${kind}${items[index].label} `;
    this.input.set_value(text.slice(0, start) + insert + text.slice(end));
    const caret = start + insert.length;
    this.input.set_selected_range({ start: caret, end: caret });
    this.menu = null;
    cx.notify();
  }

  insert(text, cx) {
    const v = this.input.value(), at = this.input.selected_range().start;
    const pad = at > 0 && !/\s$/.test(v.slice(0, at)) ? " " : "";
    this.input.set_value(v.slice(0, at) + pad + text + v.slice(at));
    const caret = at + pad.length + text.length;
    this.input.set_selected_range({ start: caret, end: caret });
    this.input.focus();
    this.complete(cx);
  }

  // The textarea handles Enter itself (a newline), so a send shows up as a newline typed at the
  // cursor: Enter sends (Ctrl+Enter stops the turn first), Shift+Enter keeps the newline, and with
  // a menu open Enter picks the highlighted item.
  // The textarea's newline carries the indent of the line it breaks ("\n  " under an indented line).
  changed(cx) {
    const v = this.input.value(), prev = this.prevValue, at = this.input.selected_range().start, n = v.length - prev.length;
    this.prevValue = v;
    const enter = n > 0 && /^\n[ \t]*$/.test(v.slice(at - n, at)) && v.slice(0, at - n) + v.slice(at) === prev;
    this.trace(`change +${n} enter=${enter} shift=${Boolean(this.mods.shift)}`);
    if (!enter || this.mods.shift) { this.complete(cx); return; }
    this.enterAt = Date.now();
    this.input.set_value(prev);
    this.input.set_selected_range({ start: at - n, end: at - n });
    this.prevValue = prev;
    if (this.menu) this.accept(cx);
    else this.send(cx, Boolean(this.mods.control || this.mods.platform));
  }

  // The textarea's own Enter event, with the modifiers of that keystroke (never stale): the net under changed(), for a
  // newline it missed or a Shift it wrongly thought held. It comes after the change; one changed() just sent is skipped.
  submitted(e, cx) {
    this.trace(`submit shift=${e?.shift} secondary=${e?.secondary}`);
    if (Date.now() - (this.enterAt ?? 0) < 500 || e?.shift) return;
    const v = this.input.value(), at = this.input.selected_range().start, nl = v.lastIndexOf("\n", at - 1);
    if (nl < 0 || !/^[ \t]*$/.test(v.slice(nl + 1, at))) return;
    const prev = v.slice(0, nl) + v.slice(at);
    this.input.set_value(prev);
    this.input.set_selected_range({ start: nl, end: nl });
    this.prevValue = prev;
    this.mods = {};
    if (this.menu) this.accept(cx);
    else this.send(cx, Boolean(e?.secondary));
  }

  // The last few Enter events, in data/kodr-chat/enter.log: what to read when Enter misbehaves.
  trace(line) {
    (this.traced ??= []).push(`${new Date().toISOString().slice(11, 23)} ${line}`);
    if (this.traced.length > 30) this.traced.shift();
    writeTextFile(`${appHome()}/data/kodr-chat/enter.log`, this.traced.join("\n") + "\n").catch(() => {});
  }

  onKey(e, cx) {
    const k = e.keystroke;
    if (/enter/.test(k)) this.trace(`key ${k}`);
    this.mods = e.modifiers ?? this.mods;
    if (k === "escape" && this.modeMenu) { this.modeMenu = false; cx.stop_propagation(); cx.notify(); return; }
    if (this.menu?.items.length) {
      if (k === "up" || k === "down") { this.menuMove(k === "up" ? -1 : 1, cx); cx.stop_propagation(); return; }
      if (k === "tab" || k === "enter") { this.accept(cx); cx.stop_propagation(); return; }
      if (k === "escape") { this.menu = null; cx.stop_propagation(); cx.notify(); return; }
    }
    // GPUI spells Ctrl on Windows and Linux as "cmd" too.
    if (k === "cmd-enter" || k === "ctrl-enter") { this.send(cx, true); cx.stop_propagation(); return; }
    if (k === "enter") { this.send(cx); cx.stop_propagation(); }
  }

  // Claude reads a pasted image from the clipboard itself: forward the paste to its terminal.
  // A copy is kept for the preview: mods draw images only from herdr's folder. (Windows reads the
  // clipboard with PowerShell; elsewhere the preview is a plain chip.)
  pasteImage(cx) {
    const t = this.target;
    if (!t) return;
    const win = window()?.platform === "windows";
    const rel = `data/kodr-chat/img/paste-${Date.now()}.png`;
    const shot = { path: null };
    this.images.push(shot);
    cx.notify();
    cx.spawn(async (cx) => {
      if (win) {
        const file = `${appHome()}/${rel}`.replace(/\//g, "\\");
        const ps = `Add-Type -AssemblyName System.Windows.Forms; $i = [Windows.Forms.Clipboard]::GetImage(); if ($i) { New-Item -ItemType Directory -Force -Path (Split-Path '${file}') | Out-Null; $i.Save('${file}', [Drawing.Imaging.ImageFormat]::Png); 'ok' }`;
        const r = await exec("powershell", ["-NoProfile", "-STA", "-Command", ps]).catch(() => null);
        if (r?.stdout.includes("ok")) { shot.path = rel; cx.notify(); }
      }
      // A chat-only session sends the saved image with the message instead.
      if (this.sdk()) { shot.landed = true; return; }
      await hc(["keys", t, win ? "alt+v" : "ctrl+v"]);
      shot.landed = true;
    });
  }

  // A pasted image's ×: it leaves the preview and Claude's input (after its own paste has landed there).
  dropImage(k, cx) {
    const t = this.target, n = this.images.length, shot = this.images[k];
    if (!t || !shot) return;
    this.images.splice(k, 1);
    cx.notify();
    if (this.sdk()) return;
    cx.spawn(async (cx) => {
      for (let w = 0; !shot.landed && w < 50; w++) await cx.sleep(200);
      await hc(["keys", t, ...dropImageKeys(n, k)]);
    });
  }

  drop(paths, cx) {
    const cwd = (this.view?.cwd ?? "").replace(/\\/g, "/").toLowerCase();
    const refs = paths.map((p) => {
      const f = p.replace(/\\/g, "/");
      const rel = cwd && f.toLowerCase().startsWith(cwd + "/") ? f.slice(cwd.length + 1) : f;
      return `@${/\s/.test(rel) ? `"${rel}"` : rel}`;
    });
    this.insert(refs.join(" ") + " ", cx);
  }

  // $skill is Kodr's shorthand: at the start it runs the skill (/skill), elsewhere it names it.
  skills(text) {
    const known = new Set(this.data.commands.filter((c) => c.kind === "skill").map((c) => c.name));
    return text.replace(/(^|\s)\$([\w:.-]+)/g, (all, pre, name, at) =>
      !known.has(name) ? all : at === 0 && !pre ? `/${name}` : `${pre}the ${name} skill`);
  }

  // While Claude works, Enter steers (stops the current step, sends at once) or queues (Claude reads
  // it after its current step), as the Queue | Steer switch says; Ctrl+Enter does the other one.
  steersByDefault() {
    return (shared("kodr.chat.enter") ?? "steer") === "steer";
  }

  // flip: Ctrl+Enter, the opposite of the switch.
  send(cx, flip = false) {
    const now = this.steersByDefault() !== flip;
    const text = this.skills(this.input.value().trim()), t = this.target;
    if (!t || (!text && !this.images.length)) return;
    // Claude's /resume is a picker the chat can't show (and an SDK session can't run): Past sessions instead.
    if (/^\/resume(\s|$)/.test(text)) {
      this.input.set_value("");
      this.menu = null;
      openOverlay({ mod: "kodr-sessions", kind: "dialog", width: 680, height: 0.75 });
      cx.notify();
      return;
    }
    const busy = this.status() === "working";
    this.input.set_value("");
    this.menu = null;
    if (text) this.pending.push({ text, at: Date.now(), queued: busy && !now });
    const sent = this.images;
    this.images = [];
    this.jump(cx);
    const shots = this.sdk() ? sent.filter((s) => s.path).map((s) => `${appHome()}/${s.path}`) : [];
    cx.spawn(async (cx) => {
      if (this.sdk()) {
        // A chat-only session: straight to its Claude, no terminal in between.
        if (now && busy) await this.agent(t, { type: "interrupt" });
        await this.agent(t, { type: "message", text, images: shots });
        this.dirty = true;
        cx.notify();
        return;
      }
      await this.adopt(cx);
      if (now && busy) await hc(["interrupt", t]);
      await (text ? hc(["send", t, text]) : hc(["keys", t, "enter"]));
      this.dirty = true;
      cx.notify();
    });
  }

  // The person is in this chat: its pane is focused and covers the terminal (zoomed, or the terminal isn't in the tab).
  here() {
    const t = this.target, mine = terminals().find((x) => x.address === t)?.labels?.["kodr.chat"];
    const p = mine && panes().find((x) => x.pane === mine);
    return Boolean(p?.focused && (p.zoomed || !panes().some((x) => x.terminal === t && x.tab === p.tab)));
  }

  // Text typed in the terminal and not sent: hc send would wait on it (up to a minute after the last key), then paste
  // the chat's message after it. It moves into the chat's box instead, ahead of what's there, and out of the terminal
  // (Ctrl+Y there brings it back). Left alone if the terminal didn't let go of it.
  async adopt(cx) {
    const t = this.target;
    if (!t || this.adopting) return false;
    this.adopting = true;
    try {
      const read = async () => draftOf((await hc(["read", t]).catch(() => null))?.stdout ?? "");
      let d = await read();
      if (!d.text || d.text === this.ghost) return false;
      // A message hc send is delivering (this chat's, another agent's) sits in the box for a moment before its Enter:
      // only text that stays put is a draft.
      await cx.sleep(2000);
      const again = await read();
      if (again.text !== d.text) return false;
      d = again;
      await hc(["keys", t, ...clearKeys(d.lines)]);
      // Still there after the keys: Claude's own suggestion for your next message (grey text a plain read can't tell
      // from typing). Left alone from now on.
      const after = (await read()).text;
      if (after) { if (after === d.text) this.ghost = d.text; return false; }
      const v = this.input.value().trim(), next = v ? `${d.text}\n${v}` : d.text;
      this.prevValue = next;
      this.input.set_value(next);
      this.input.set_selected_range({ start: next.length, end: next.length });
      notify({ title: "Kodr", body: "Your unsent text from the terminal is in the chat box now.", level: "info" });
      cx.notify();
      return true;
    } finally { this.adopting = false; }
  }

  // The PermissionRequest hook prints this file as its decision.
  answer(id, decision, cx) {
    const t = this.target;
    const out = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision } });
    cx.spawn(async (cx) => {
      await writeTextFile(`${termDir(t)}/asks/${id}.ans.json`, out, null).catch(() => {});
      this.dirty = true;
      cx.notify();
    });
  }

  questionState(id) {
    if (!this.qa.has(id)) this.qa.set(id, { sel: new Map(), other: new Map() });
    return this.qa.get(id);
  }

  pickOption(id, qi, label, multi, cx) {
    const st = this.questionState(id), cur = st.sel.get(qi) ?? new Set();
    if (multi) { if (cur.has(label)) cur.delete(label); else cur.add(label); }
    // Pick one: the pick replaces whatever was typed under "Something else".
    else { cur.clear(); cur.add(label); st.other.delete(qi); }
    st.sel.set(qi, cur);
    cx.notify();
  }

  otherAnswer(r, qi, cx) {
    const st = this.questionState(r.ask.id), q = r.detail?.questions?.[qi];
    const input = InputState.new({ placeholder: "Your answer · Enter sends" });
    // Typing an answer to a pick-one question replaces its pick; Enter answers once every question has one.
    input.on("change", (_e, cx) => { if (!q?.multiSelect && input.value().trim()) st.sel.delete(qi); cx.notify(); });
    input.on("submit", (_e, cx) => {
      const qs = r.detail?.questions ?? [];
      if (qs.every((_x, i) => (st.sel.get(i)?.size ?? 0) > 0 || st.other.get(i)?.value().trim())) this.answerQuestions(r, cx);
    });
    st.other.set(qi, input);
    input.focus();
    cx.notify();
  }

  // As Claude's own prompt answers: { [question]: "label, label" or the typed answer }.
  answerQuestions(r, cx) {
    const st = this.questionState(r.ask.id), qs = r.detail?.questions ?? [], answers = {};
    qs.forEach((q, i) => {
      // Pick any: the picks and what was typed, together. Pick one: the typed answer replaced the pick.
      const typed = st.other.get(i)?.value().trim();
      answers[q.question] = [...(st.sel.get(i) ?? []), ...(typed ? [typed] : [])].join(", ");
    });
    this.answer(r.ask.id, { behavior: "allow", updatedInput: { questions: qs, answers } }, cx);
  }

  keepPlanning(id, cx) {
    const note = this.input.value().trim();
    if (note) this.input.set_value("");
    this.answer(id, { behavior: "deny", message: note || "Keep planning; don't start yet." }, cx);
  }

  copy(key, text, cx) {
    cx.write_to_clipboard(text);
    this.copied = key;
    cx.notify();
    cx.timer.after(1500, (cx) => { if (this.copied === key) { this.copied = null; cx.notify(); } });
  }

  // A small "Copy" chip; "Copied" with a tick for a moment after a click.
  copyChip(key, text, t, bg) {
    const done = this.copied === key;
    return div().id(key).px(6).h(20).flex().flex_none().gap(4).items_center().rounded(4).border_1().border_color(t.input)
      .bg(bg).text_size(ts(12.5)).text_color(done ? t.foreground : t.muted).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.copy(key, text, cx))
      .child(svg(icon(done ? "check" : "copy")).size(12)).child(done ? "Copied" : "Copy");
  }

  // Quote a reply into the message box.
  quote(text, cx) {
    const q = text.trim().split("\n").slice(0, 6).map((l) => `> ${l}`).join("\n");
    this.insert(`${q}\n\n`, cx);
  }

  // The Review tab, on this session's latest turn.
  openReview() {
    setShared("kodr.review.select", { terminal: this.target, at: Date.now() });
    const tab = panes().find((p) => p.mod === "kodr-review")?.tab;
    if (tab) run("tab.select", { id: tab });
    else run("tab.new", { name: "Review", mod: "kodr-review" });
  }

  // Claude has no "set mode" input, only Shift+Tab: press it until its status line shows the target.
  setMode(id, cx) {
    const t = this.target;
    this.modeMenu = false;
    if (!t || id === this.view?.mode) { cx.notify(); return; }
    this.modeBusy = id;
    this.modeNote = null;
    cx.notify();
    if (this.sdk()) {
      const mode = { manual: "default", acceptEdits: "acceptEdits", plan: "plan", auto: "auto", bypass: "bypassPermissions" }[id];
      cx.spawn(async (cx) => {
        await this.agent(t, { type: "mode", mode });
        for (let w = 0; w < 20 && this.view?.mode !== id; w++) { await cx.sleep(250); this.refresh(cx); }
        if (this.view?.mode !== id) this.modeNote = `${modeOf(id)?.label ?? id} isn't available in this session.`;
        this.modeBusy = null;
        cx.notify();
      });
      return;
    }
    cx.spawn(async (cx) => {
      let now = null;
      for (let i = 0; i < MODES.length + 1 && now !== id; i++) {
        await hc(["keys", t, "shift+tab"]);
        await cx.sleep(350);
        const screen = (await hc(["read", t]).catch(() => null))?.stdout?.split("\n").slice(-4).join("\n") ?? "";
        now = MODE_SCREEN.find(([re]) => re.test(screen))?.[1] ?? "manual";
      }
      if (now !== id) this.modeNote = id === "bypass"
        ? "Bypass isn't on offer in this session. Start Claude with --allow-dangerously-skip-permissions."
        : `${modeOf(id)?.label ?? id} isn't available in this session.`;
      if (this.view) this.view.mode = now;
      this.modeBusy = null;
      this.dirty = true;
      cx.notify();
    });
  }

  // Ease-out from 0 to 1 over FADE_MS since the rows arrived.
  fade() {
    const p = Math.min(1, (Date.now() - this.bornAt) / FADE_MS);
    return 1 - (1 - p) ** 3;
  }

  // Back to the newest row, following again.
  jump(cx) {
    this.follow = true;
    this.away = 0;
    this.unseen = false;
    this.stick = true;
    cx.notify();
  }

  // The wheel moving up (positive y) stops following; back down to where it started follows again.
  wheel(e, cx) {
    this.away = Math.max(0, this.away + (e.delta?.y ?? 0));
    const follow = this.away < 4;
    if (follow === this.follow) return;
    this.follow = follow;
    if (follow) this.unseen = false;
    cx.notify();
  }

  interrupt(cx) {
    const t = this.target;
    cx.spawn(async () => { await (this.sdk() ? this.agent(t, { type: "interrupt" }) : hc(["interrupt", t])); });
  }

  // A chat-only session (feed/kodr-agent.mjs runs its Claude through the SDK): no terminal to type into.
  sdk() {
    return Boolean(this.view?.sdk);
  }

  // The model menu's pick: the SDK's setModel, or /model <id> typed into Claude's terminal. The token shows the pick until
  // the transcript names a model again (Claude's next reply).
  setModel(id, cx) {
    const t = this.target;
    this.modeMenu = false;
    cx.notify();
    if (!t) return;
    this.modelSet = { id, was: this.view?.model ?? null };
    cx.spawn(async (cx) => {
      if (this.sdk()) await this.agent(t, { type: "model", model: id === "default" ? "" : id });
      else {
        await hc(["send", t, `/model ${id}`]);
        // Mid-conversation Claude asks "Switch model?" (its cache is for the old one): the pick here was the answer, so
        // confirm its highlighted "1. Yes, switch". Left open, it read as a panel the chat can't show.
        for (let w = 0; w < 12; w++) {
          await cx.sleep(250);
          const screen = (await hc(["read", t]).catch(() => null))?.stdout ?? "";
          if (/Switch model\?/.test(screen) && /❯\s*1\.\s*Yes/.test(screen)) { await hc(["keys", t, "enter"]); break; }
          if (/(Set|Kept) model to/.test(screen.split("\n").slice(-12).join("\n"))) break;
        }
      }
      this.dirty = true;
      cx.notify();
    });
  }

  // The model the token shows: a pick waits for the transcript to move off the model it had.
  shownModel() {
    const m = this.view?.model ?? null;
    if (this.modelSet && m !== this.modelSet.was) this.modelSet = null;
    return this.modelSet?.id ?? m;
  }

  modelMenuView(t) {
    const cur = this.shownModel();
    return this.popover("model-menu", t, 360, true)
      // Claude's /model in a terminal also saves the pick as the default for new sessions; the SDK's setModel doesn't.
      .child(this.popHead(t, this.sdk() ? "model · this session" : "model · this session and new ones (as /model)"))
      .children(MODELS.map(([id, label, desc]) => {
        const on = id === cur || (cur && id !== "default" && cur.startsWith(id));
        return h_flex().id(`md-${id}`).h(26).px(10).gap(8).items_center().cursor_pointer()
          .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.setModel(id, cx))
          .child(div().w(10).flex_none().text_color(t.accent).child(on ? "›" : ""))
          .child(div().w(ts(92)).flex_none().whitespace_nowrap().text_color(t.foreground).child(label))
          .child(div().flex_1().min_w(0).truncate().font_family(chatFont() ?? "sans-serif").text_size(ts(12)).text_color(t.dim).child(desc));
      }));
  }

  agent(t, msg) {
    return exec(this.config.node, [`${this.config.root}/feed/kodr-agent.mjs`, "send", t, JSON.stringify(msg)]).catch(() => null);
  }

  toggle(key, cx, live = false) {
    const set = live ? this.shut : this.open;
    if (set.has(key)) set.delete(key);
    else set.add(key);
    cx.notify();
  }

  // ---- find in chat

  openFind(cx, q = null) {
    this.findOpen = true;
    if (q != null) { this.findBox.set_value(q); this.findQ = q.trim(); }
    else this.findQ = this.findBox.value().trim();
    // What was searched last is kept, selected, so typing replaces it.
    this.findBox.set_selected_range({ start: 0, end: this.findBox.value().length });
    cx.timer.after(30, () => this.findBox.focus());
    cx.notify();
  }

  closeFind(cx) {
    this.findOpen = false; this.findQ = ""; this.findList = []; this.findAt = -1; this.findKey = null; this.seekRow = null;
    this.input.focus();
    this.jump(cx);
  }

  // -1: the older hit, 1: the newer (both wrap round). A query still settling is taken first.
  findStep(dir, cx) {
    const q = this.findBox.value().trim();
    if (q !== this.findQ) { this.findQ = q; cx.notify(); return; }
    const n = this.findList.length;
    if (!n) return;
    this.findAt = (this.findAt + dir + n) % n;
    this.seekRow = this.curRow();
    cx.notify();
  }

  // The hits, searched again only when the query or the rows changed. A new query goes to the newest hit;
  // new rows keep the current one. While a hit is shown the chat stops following new rows.
  findSync(rows) {
    if (!this.findOpen || !this.findQ) { this.findList = []; this.findAt = -1; this.findKey = null; return; }
    const base = `${this.findQ}|${this.view?.session}|`, key = base + rows.length;
    if (key === this.findKey) return;
    const same = this.findKey?.startsWith(base), was = this.findList[this.findAt];
    this.findKey = key;
    this.findList = findHits(rows, this.findQ);
    const k = same && was ? this.findList.findIndex((h) => h.i === was.i && h.k === was.k) : -1;
    this.findAt = k >= 0 ? k : this.findList.length - 1;
    if (!same && this.findAt >= 0) this.seekRow = this.curRow();
    if (this.findList.length) this.follow = false;
  }

  // findList holds every match ({ i: row, k: its kth mark there }); the current one's row:
  curRow() { return this.findList[this.findAt]?.i; }
  // A row with hits: MARK.current when it holds the current one (a tool line is marked whole), else MARK.hit; or null.
  markIn(i) {
    if (!this.findSet?.has(i)) return null;
    return this.curRow() === i ? MARK.current : MARK.hit;
  }
  // Markdown of row i with its hits marked, the current one brighter; start: marks in the row's earlier blocks.
  marked(md, i, start = 0) {
    if (!this.findSet?.has(i)) return md;
    return markMarkdown(md, this.findQ, MARK.hit, this.curRow() === i ? this.findList[this.findAt].k : -1, start);
  }

  findBar(t) {
    const n = this.findList.length;
    const count = !this.findQ ? "" : n ? `${this.findAt + 1} of ${n}` : "No matches";
    const step = (id, glyph, dir) => div().id(id).flex_none().size(24).flex().items_center().justify_center().rounded(4)
      .text_color(n ? t.muted : t.dim).when(n > 0, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => this.findStep(dir, cx)).child(svg(icon(glyph)).size(13));
    return h_flex().id("find-bar").track_focus(this.findKeys).h(40).flex_none().px(20).justify_center().border_b(1).border_color(t.input).bg(t.chrome)
      // Keys pass through here on their way up from the find box.
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        if (k === "escape") this.closeFind(cx);
        else if (k === "up") this.findStep(-1, cx);
        else if (k === "down" || k === "shift-enter") this.findStep(1, cx);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().w_full().max_w(MAX_W).gap(8).items_center().text_size(ts(13))
        .child(svg(icon("search")).size(13).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).h(26).px(8).flex().items_center().rounded(4).border_1().border_color(this.findQ && !n ? t.blocked : t.border)
          .bg(t.background).text_color(t.foreground).child(Input.new(this.findBox).w_full().text_size(ts(13.5))))
        .child(div().flex_none().min_w(64).text_color(n || !this.findQ ? t.muted : t.blocked).child(count))
        .child(step("find-prev", "chevron-up", -1))
        .child(step("find-next", "chevron-down", 1))
        .child(div().id("find-close").flex_none().size(24).flex().items_center().justify_center().rounded(4).cursor_pointer()
          .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.closeFind(cx))
          .child(svg(icon("x")).size(12))));
  }

  // ---- drawing

  iconButton(id, name, t, onClick, active = false) {
    return div().id(id).size(24).flex().items_center().justify_center().rounded(4).cursor_pointer()
      .text_color(active ? t.foreground : t.muted).when(active, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => onClick(cx)).child(svg(icon(name)).size(14));
  }

  forkOn() { return shared("kodr.chat.fork") ?? true; }
  toggleFork(cx) { setShared("kodr.chat.fork", !this.forkOn()); cx.notify(); }
  // Read by kodr-toast: a Windows notification too, when Herdr isn't the window in front.
  notifyOn() { return shared("kodr.notify.desktop") ?? true; }
  toggleNotify(cx) { setShared("kodr.notify.desktop", !this.notifyOn()); cx.notify(); }

  // A new session holding everything before this message, resumed in a new tab; the message waits in
  // that chat's box to be edited and sent. The original conversation is left as it was.
  fork(r, cx) {
    const v = this.view;
    if (!v?.transcript || this.forking) return;
    this.forking = true;
    cx.spawn(async (cx) => {
      try {
        const res = JSON.parse((await exec(this.config.node, [`${this.config.root}/feed/kodr-fork.mjs`, v.transcript, r.uuid])).stdout || "{}");
        if (!res.ok) { this.forkError = res.error ?? "Couldn't fork"; return; }
        setShared("kodr.fork.draft", { session: res.session, text: r.text });
        run("tab.new", { name: "fork", folder: v.cwd, argv: [...(this.config.launch ?? ["claude"]), "--resume", res.session] });
      } catch (e) { this.forkError = String(e); }
      finally { this.forking = false; cx.notify(); }
    });
  }

  user(r, i, t, pending) {
    const canFork = !pending && Boolean(r.uuid) && i !== this.firstUser && this.forkOn();
    const over = canFork && (this.hover === `u${i}` || this.hovers);
    // Your message opens a log entry: its number and time in the gutter, then a "›" prompt line in the bright ink.
    const mono = codeFont(), n = pending ? (this.userCount ?? 0) + 1 : this.userNo?.get(i);
    return h_flex().id(`uw${i}`).w_full().relative().items_start().mt(i ? 26 : 10).mb(6)
      .when(canFork, (el) => el.on_hover((h, cx) => { if (h) this.hover = `u${i}`; else if (this.hover === `u${i}`) this.hover = null; cx.notify(); }))
      .child(v_flex().w(GUTTER - 14).mr(14).flex_none().items_end().pt(3).font_family(mono).text_size(ts(11)).line_height(`${Math.round(15 * zoom())}px`).text_color(t.dim)
        .child(n ? `T${n}` : "").child(pending ? "" : clock(r.at)))
      .child(div().flex_none().pr(10).font_family(mono).font_weight(600).text_color(t.accent).child("›"))
      .child(v_flex().id(`u${i}`).flex_1().min_w(0).gap(8).text_size(ts(15)).font_weight(500).text_color(t.ansi15 ?? t.foreground)
      .when(Boolean(r.images?.length), (el) => el.child(h_flex().gap(6).children(r.images.map((p, k) =>
        image(p).id(`ui${i}-${k}`).h(96).max_w(240).rounded(4).border_1().border_color(t.input)))))
      .when(Boolean(r.text), (el) => el.child(TextView.markdown(`um${i}`, this.marked(keepLines(escapeTags(r.text)), i)).selectable()))
      // What a ! command or a slash command printed (the terminal's ⎿ lines).
      .when(Boolean(r.out), (el) => el.child(div().font_weight(400).text_size(ts(13)).child(TextView.markdown(`uo${i}`, "```\n" + r.out + "\n```").selectable())))
      .when(Boolean(pending), (el) => el.child(div().font_family(mono).font_weight(400).text_size(ts(11.5)).text_color(t.dim)
        .child(pending.queued ? "queued · Claude reads it after its current step" : "sending…"))))
      .when(over, (el) => el.child(div().id(`fk${i}`).absolute().top(0).right(0).px(8).h(22).flex().gap(5).items_center()
        .rounded(4).border_1().border_color(t.input).bg(t.background).text_size(ts(12.5)).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.fork(r, cx))
        .child(svg(icon("fork")).size(12)).child(this.forking ? "Forking…" : "Fork from here")));
  }

  // Prose as markdown; each fenced code block drawn on its own with a Copy button that's always there.
  // Copy and Quote for the whole reply sit on the turn's end line, never over the text.
  reply(r, i, t) {
    let start = 0; // find numbers its marks across the reply's prose blocks
    return v_flex().id(`t${i}`).py(6).text_color(t.foreground)
      .children(splitBlocks(r.text).map((b, k) => {
        if (b.kind === "images") return this.imageRow(`ir${i}-${k}`, b.items, t);
        if (b.kind !== "md") return this.codeBlock(`cb${i}-${k}`, b, t);
        const md = this.marked(escapeTags(b.text), i, start);
        if (this.findSet?.has(i)) start += countMarks(b.text, this.findQ);
        return TextView.markdown(`md${i}-${k}`, md).selectable();
      }));
  }

  // Pictures Claude linked in its answer (screenshots of what it built): a wrapping row of thumbnails with captions,
  // kept small (herdr evicts big decoded images); a click opens the full image in the system viewer.
  imageRow(key, items, t) {
    const win = window()?.platform === "windows";
    return h_flex().id(key).my(8).gap(12).flex_wrap().items_start()
      .children(items.map((it, k) => {
        const p = it.path.replace(/^~(?=[\\/])/, home());
        const open = () => exec(win ? "explorer" : "open", [win ? p.split("/").join("\\") : p]).catch(() => {});
        return v_flex().id(`${key}-${k}`).gap(6).max_w(300).cursor_pointer().on_click(open)
          .child(image(p).id(`${key}-i${k}`).h(160).max_w(300).rounded(6).border_1().border_color(t.input))
          .when(Boolean(it.alt), (el) => el.child(div().max_w(300).truncate().font_family(codeFont()).text_size(ts(11.5)).text_color(t.dim).child(it.alt)));
      }));
  }

  codeBlock(key, b, t) {
    // As Zed draws one: a header bar with the language and Copy over the code.
    return v_flex().id(key).my(6).rounded(6).border_1().border_color(t.input).overflow_hidden().when(b.indent > 0, (el) => el.ml(22))
      .child(h_flex().h(28).px(10).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.input)
        .child(div().flex_1().font_family(codeFont()).text_size(ts(12)).text_color(t.dim).child(b.lang || "text"))
        .child(this.copyChip(key, b.code, t, t.chrome)))
      .child(TextView.markdown(`${key}m`, fenced(b)).selectable());
  }

  // What a tool line says: the verb, and for a few tools a better object than the raw input.
  label(r) {
    if (r.name === "TodoWrite") {
      const td = r.detail?.todos ?? [];
      return [`Update plan`, `${td.filter((x) => x.status === "completed").length} of ${td.length} done`];
    }
    if (r.name === "Task" || r.name === "Agent") return [r.detail?.agent ? `Agent · ${r.detail.agent}` : "Agent", r.summary];
    if (r.name === "AskUserQuestion") return ["Question", r.detail?.questions?.[0]?.question ?? ""];
    if (r.name === "ExitPlanMode") return ["Plan", "ready for review"];
    const b = BROWSER_TOOL.exec(r.name ?? "");
    if (b) return [BROWSER_VERB[b[1]] ?? b[1], b[1] === "read_page" || b[1] === "screenshot" || b[1] === "list_tabs" || r.summary === "{}" ? "" : r.summary];
    return [TOOL_VERB[r.name] ?? r.name, r.summary];
  }

  // A tool's open body: its change, the agent's brief, or its output.
  body(r, t, mono) {
    const card = v_flex().mt(2).mb(8).max_w(760).rounded(6).border_1().border_color(t.input).overflow_hidden();
    if (r.diff) return card.child(div().px(10).py(4).bg(t.chrome).border_b(1).border_color(t.input).font_family(mono).text_size(ts(11.5)).text_color(t.dim).child(r.summary))
      .child(diffView(r.diff, t, mono))
      .when(r.state === "error" && Boolean(r.output), (el) => el.child(div().px(10).py(8).border_t(1).border_color(t.input).font_family(mono).text_size(ts(13)).text_color(t.blocked).child(r.output)));
    if (r.name === "ExitPlanMode" && r.detail?.plan) return card.child(div().px(14).py(10).child(TextView.markdown(`pl-${r.id}`, r.detail.plan).selectable()));
    if ((r.name === "Task" || r.name === "Agent") && r.detail?.prompt) card.child(div().px(10).py(8).bg(t.chrome).border_b(1).border_color(t.input).text_size(ts(13)).text_color(t.muted).child(r.detail.prompt));
    else card.child(h_flex().px(10).py(6).gap(8).items_start().bg(t.chrome).border_b(1).border_color(t.input)
      .child(div().flex_1().min_w(0).font_family(mono).text_size(ts(13)).text_color(t.muted).child(r.summary))
      .when(Boolean(r.summary), (el) => el.child(this.copyChip(`ct-${r.id}`, r.summary, t, t.background))));
    return card.child(div().px(10).py(8).font_family(mono).text_size(ts(13)).text_color(r.state === "error" ? t.blocked : t.muted)
      .child(r.output || (r.state === "running" ? "Running…" : "No output")));
  }

  // bare: the Now view already asks "Can Claude run this?" above the card, so no header of its own.
  permissionCard(r, t, mono, bare = false) {
    // Bare: inside the Now strip, whose red holder already says it waits on you: an inset well, the command in the ink.
    return v_flex().my(6).max_w(760).rounded(6).overflow_hidden()
      .when(!bare, (el) => el.border_1().border_color(t.blocked).bg(t.chrome).shadow_sm()).when(bare, (el) => el.pt(10).bg(t.background))
      .when(!bare, (el) => el.child(h_flex().px(12).py(9).gap(8).items_center()
        .child(svg(icon("shield")).size(14).flex_none().text_color(t.blocked))
        .child(div().flex_1().text_size(ts(13.5)).text_color(t.foreground).child(`Allow ${TOOL_VERB[r.name] ?? r.name}?`))))
      .child(r.diff
        ? v_flex().border_t(1).border_color(t.input).child(div().px(10).py(6).font_family(mono).text_size(ts(13)).text_color(t.muted).child(r.summary)).child(diffView(r.diff, t, mono))
        : div().px(12).pb(10).font_family(mono).text_size(ts(bare ? 14 : 13)).text_color(bare ? t.foreground : t.muted).child(r.summary))
      .child(h_flex().px(12).py(8).gap(6).items_center().border_t(1).border_color(t.input)
        .child(button(`allow-${r.id}`, "Allow", t, "primary", (cx) => this.answer(r.ask.id, ALLOW, cx)))
        .child(button(`deny-${r.id}`, "Deny", t, "plain", (cx) => this.answer(r.ask.id, DENY, cx)))
        .child(div().flex_1())
        .child(this.terminalHint(t)));
  }

  // "or answer in the terminal", on the first waiting card only (render resets it).
  terminalHint(t) {
    if (this.hinted || this.sdk()) return div(); // a chat-only session has no terminal
    this.hinted = true;
    return div().text_size(ts(12.5)).text_color(t.dim).child("or answer in the terminal");
  }

  // One row on the rail: a dot on the line (its state), the verb, the object, and what came of it at the right.
  // dot: "ok" | "live" | "bad" | "ask" | "hollow".
  step(id, t, { dot = "ok", verb, object, right, rightColor, code = true, italic = false, open, mark, onClick }) {
    const mono = codeFont();
    const tone = { ok: t.dim, live: t.working, bad: t.blocked, ask: t.blocked, hollow: t.dim }[dot];
    const pip = div().absolute().left(-26).top(9).size(7).rounded_full().border_1().border_color(tone)
      .bg(dot === "hollow" ? t.background : tone)
      .when(dot === "live" || dot === "ask", (el) => el.loop("opacity", { from: 0.25, to: 1, period: 1200 }));
    return h_flex().id(id).relative().h(26).gap(10).items_center().pr(4).rounded(4).cursor_pointer()
      .font_family(mono).text_size(ts(12.5))
      // A find hit tints the line; the current one gets an outline too.
      .when(Boolean(mark), (el) => el.bg(MARK.hit)).when(mark === MARK.current, (el) => el.border_1().border_color(MARK.current))
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx))
      .child(pip)
      .child(div().w(52).flex_none().text_color(dot === "live" ? t.working : t.foreground).child(verb))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).when(!code, (el) => el.font_family(chatFont() ?? "sans-serif").text_size(ts(13)))
        .when(italic, (el) => el.italic()).child(object ?? ""))
      .when(Boolean(right), (el) => el.child(div().flex_none().text_size(ts(11)).text_color(rightColor ?? t.dim).child(right)))
      .when(open != null, (el) => el.child(svg(icon(open ? "chevron-down" : "chevron-right")).size(11).flex_none().text_color(t.dim)));
  }

  tool(r, t) {
    const asking = r.ask?.state === "pending";
    const mark = this.markIn(r._i);
    // An edit shows its diff until you fold it; anything else opens on a click.
    const open = (r.diff ? !this.shut.has(r.id) : this.open.has(r.id)) || this.unfolded || (mark === MARK.current && !findRe(this.findQ).test(r.summary ?? ""));
    const mono = codeFont();
    const [, object] = this.label(r);
    const b = BROWSER_TOOL.exec(r.name ?? "");
    const verb = b ? (BROWSER_VERB[b[1]] ?? b[1]).split(" ")[0].toLowerCase() : STEP_VERB[r.name] ?? (r.name ?? "tool").replace(/^mcp__[^_]+__/, "").toLowerCase().slice(0, 8);
    const adds = r.diff?.filter((l) => l.startsWith("+")).length ?? 0, dels = r.diff?.filter((l) => l.startsWith("-")).length ?? 0;
    const note = r.ask?.state === "done" ? r.ask : null;
    const failed = r.state === "error" && !r.ask?.declined;
    const [right, rightColor] = asking ? ["needs you", t.blocked] : r.state === "running" ? ["running", t.working] : failed ? ["failed", t.blocked]
      : r.state === "stopped" && !r.ask ? ["stopped", t.dim] : note ? [note.note, note.declined ? t.blocked : t.dim]
      : r.diff ? [[adds && `+${adds}`, dels && `−${dels}`].filter(Boolean).join(" "), t.dim] : [null];
    const special = asking && (r.name === "AskUserQuestion" || r.name === "ExitPlanMode");
    const text = asking ? "" : /\n/.test(object ?? "") ? `${object.split("\n")[0].trimEnd()} …` : object;
    return v_flex().id(`tool-${r.id}`)
      .child(this.step(`tl-${r.id}`, t, { dot: asking ? "ask" : r.state === "running" ? "live" : failed ? "bad" : "ok", verb, object: text, right, rightColor,
        code: CODE_OBJECT.has(r.name) || Boolean(b), open, mark: this.markIn(r._i), onClick: (cx) => this.toggle(r.id, cx, Boolean(r.diff)) }))
      .when(open && !special, (el) => el.child(this.body(r, t, mono)))
      .when(special && r.name === "AskUserQuestion", (el) => el.child(div().max_w(760).child(questionCard(this, r, t))))
      .when(special && r.name === "ExitPlanMode", (el) => el.child(div().max_w(760).child(planCard(this, r, t))))
      .when(asking && !special, (el) => el.child(this.permissionCard(r, t, mono)));
  }

  // Claude's thinking, as the terminal shows it: one muted line, the whole of it on a click.
  thought(r, t) {
    const key = `th${r._i}`, open = this.open.has(key) || this.curRow() === r._i;
    return v_flex().id(key)
      .child(this.step(`${key}h`, t, { dot: "hollow", verb: "think", object: open ? "" : r.text.replace(/\s+/g, " "), code: false, italic: true, open,
        onClick: (cx) => this.toggle(key, cx) }))
      .when(open, (el) => el.child(div().mb(6).max_w(760).text_size(ts(13.5)).text_color(t.muted).child(TextView.markdown(`${key}m`, this.marked(r.text, r._i)).selectable())));
  }

  // Tool calls and the thinking between them. Three or more finished calls fold into one line; a call
  // still running or asking stays out, and so does the latest thought while Claude works (tail).
  tools(group, t, tail = false) {
    const live = (r) => r.state === "running" || r.ask?.state === "pending";
    const calls = (g) => g.filter((r) => r.kind === "tool");
    let k = group.findIndex(live);
    if (k === -1 && tail) k = Math.max(0, group.map((r) => r.kind).lastIndexOf("thinking"));
    if (k > 0 && calls(group.slice(0, k)).length >= 3) return v_flex().child(this.tools(group.slice(0, k), t)).child(this.tools(group.slice(k), t, tail));
    const list = () => v_flex().children(group.map((r) => (r.kind === "thinking" ? this.thought(r, t) : this.tool(r, t))));
    if (k !== -1 || calls(group).length < 3 || group.some((r) => this.findSet?.has(r._i))) return list();
    const key = `g-${calls(group)[0].id}`, open = this.unfolded || this.open.has(key);
    const failed = group.filter((r) => r.state === "error" && !r.ask?.declined).length;
    const edits = group.filter((r) => r.diff).length;
    const names = [...new Set(calls(group).map((r) => STEP_VERB[r.name] ?? "tool"))].slice(0, 4).join(", ");
    const fold = this.step(key, t, { dot: failed ? "bad" : "hollow", verb: `×${calls(group).length}`, object: names + (edits ? ` · ${edits} edit${edits > 1 ? "s" : ""}` : ""),
      right: failed ? `${failed} failed` : null, rightColor: t.blocked, open, onClick: (cx) => this.toggle(key, cx) });
    return open ? v_flex().child(fold).child(list()) : fold;
  }

  // The turn's receipt: one stamped strip of what it cost and what it changed (time, calls, files, checkpoint, checks),
  // with Review →; the files segment opens the list. Copy and Quote join it on hover.
  receipt(item, t, ms, said, hot) {
    const r = item.end ?? {}, i = r._i ?? `x${item.at}`, mono = codeFont();
    const st = !item.files.length ? /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/.exec(r.stat ?? "") : null;
    const count = st ? Number(st[1]) : item.files.length;
    const add = st ? Number(st[2] ?? 0) : item.files.reduce((n, f) => n + f.add, 0), del = st ? Number(st[3] ?? 0) : item.files.reduce((n, f) => n + f.del, 0);
    const secs = Math.round((ms ?? 0) / 1000), time = ms == null ? null : secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
    const checks = { running: ["checks running", t.working], pass: ["checks pass", t.done], fail: ["checks failed", t.blocked] }[r.checks];
    const listKey = `fc${item.at}`, copied = this.copied === `cr${i}`;
    const seg = (id, onClick) => h_flex().id(id).h(24).gap(6).items_center()
      .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => onClick(cx)));
    const segs = [
      time && seg(`rt${i}`).text_color(t.foreground).child(time),
      item.stats.tools > 0 && seg(`rc${i}`).child(`${item.stats.tools} call${item.stats.tools === 1 ? "" : "s"}`),
      count > 0 && seg(`rf${i}`, item.files.length ? (cx) => this.toggle(listKey, cx) : null)
        .child(`${count} file${count === 1 ? "" : "s"}`)
        .when(add > 0, (el) => el.child(div().text_color(t.ansi2).child(`+${add}`))).when(del > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${del}`))),
      r.checkpoint && seg(`rk${i}`).child(`ckpt ${String(r.checkpoint).slice(0, 7)}`),
      checks && seg(`rx${i}`).text_color(checks[1]).child(checks[0]),
      r.checkpoint && seg(`rv${i}`, () => this.openReview()).text_color(t.foreground).child("Review →"),
      said && (hot || this.hovers || copied) && seg(`cr${i}`, (cx) => this.copy(`cr${i}`, said.text, cx)).child(copied ? "copied" : "copy"),
      said && (hot || this.hovers) && seg(`qt${i}`, (cx) => this.quote(said.text, cx)).child("quote"),
    ].filter(Boolean);
    if (!segs.length) return div().id(`e${i}`).h(8);
    // The last segment has no divider after it: the strip's own border closes it.
    return v_flex().id(`e${i}`).mt(8)
      .child(h_flex().gap(16).flex_wrap().font_family(mono).text_size(ts(11.5)).text_color(t.dim).children(segs))
      .when(this.open.has(listKey) && item.files.length > 0, (el) => el.child(div().max_w(760).child(this.filesCard(item, t))));
  }

  // While Claude works: a pulsing dot with the terminal's spinner line ("Architecting… (1m 1s · ↓ 5k tokens)"), and under
  // it the block it is on, from the feed's read of the screen, falling back to the turn's latest step.
  // open: the steps are drawn above it, so only the spinner line.
  // The rail a turn's steps hang on: a hairline at the gutter's edge, each step a dot on it.
  rail(t, ...children) {
    return v_flex().ml(4).pl(22).border_l(1).border_color(t.input).children(children.filter(Boolean));
  }

  liveRow(t, last, open = false) {
    const live = this.view?.live, mono = codeFont();
    const [verb, object] = last?.kind === "tool" ? this.label(last) : [null, null];
    const now = this.view?.sdk?.partial || open ? "" : live?.now || (last?.kind === "tool" ? `${verb} ${object ?? ""}` : last?.text?.replace(/\s+/g, " ") ?? "");
    return v_flex().id("live")
      .child(this.step("live-step", t, { dot: "live", verb: "work", object: live?.spin ?? "Working", onClick: () => {} }))
      .when(Boolean(now), (el) => el.child(div().pl(62).pb(4).max_h(54).overflow_hidden().font_family(mono).text_size(ts(12)).text_color(t.dim).child(now)));
  }

  // A chat-only session streams the reply: drawn as it arrives, ending on a blinking block caret.
  partialView(t) {
    const partial = this.view?.sdk?.partial;
    if (!partial) return null;
    return v_flex().id("live-wrap").pt(8).max_w(720)
      .child(this.reply({ text: partial }, "partial", t))
      .child(div().w(7).h(15).mt(-4).bg(t.working).loop("opacity", { from: 0.1, to: 1, period: 1060 }));
  }

  // The work inside a turn, as before the fold: narration, thinking and tool calls, three or more finished calls folded.
  work(rows, t, tail) {
    const out = [];
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      if (r.kind === "text") out.push(div().id(`n${r._i}`).py(2).max_w(720).text_size(ts(13.5)).text_color(t.muted).child(this.reply(r, r._i, t)));
      // A background task ended ("Background command … completed"), where the terminal says so.
      else if (r.kind === "event") out.push(this.step(`n${r._i}`, t, { verb: "done", object: r.text, code: false, onClick: () => {} }));
      else if (r.kind === "tool" || r.kind === "thinking") {
        const group = [r];
        while (rows[k + 1]?.kind === "tool" || rows[k + 1]?.kind === "thinking") group.push(rows[++k]);
        out.push(div().id(`g${r._i}`).child(this.tools(group, t, tail && k === rows.length - 1)));
      }
    }
    return v_flex().children(out);
  }

  // A path outside the repo (Claude's memory, a temp file) under ~ instead of the whole of it.
  short(p) {
    const h = home().replace(/\\/g, "/"), q = p.replace(/\\/g, "/");
    return q.toLowerCase().startsWith(h.toLowerCase() + "/") ? "~" + q.slice(h.length) : p;
  }

  // The files a turn changed, with the review one click away (as T3 shows changed files under the answer).
  // A turn whose changes came from commands (no edit diffs) still gets the card, from its checkpoint's stat: the count and
  // the lines, without the list.
  filesCard(item, t) {
    const st = !item.files.length ? /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/.exec(item.end?.stat ?? "") : null;
    const count = st ? Number(st[1]) : item.files.length;
    const add = st ? Number(st[2] ?? 0) : item.files.reduce((n, f) => n + f.add, 0), del = st ? Number(st[3] ?? 0) : item.files.reduce((n, f) => n + f.del, 0);
    const mono = codeFont(), key = `fc${item.at}`, all = this.open.has(key), MAX = 5;
    const shown = all ? item.files : item.files.slice(0, MAX);
    const nums = (a, d) => h_flex().gap(6).flex_none().font_family(mono).text_size(ts(12.5))
      .when(a > 0, (el) => el.child(div().text_color(t.ansi2).child(`+${a}`))).when(d > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${d}`)));
    return v_flex().id(key).mt(10).rounded(6).border_1().border_color(t.input).bg(t.chrome).overflow_hidden()
      .child(h_flex().h(34).px(12).gap(10).items_center().when(shown.length > 0, (el) => el.border_b(1).border_color(t.input))
        .child(div().text_size(ts(13.5)).text_color(t.foreground).child(`${count} changed file${count === 1 ? "" : "s"}`))
        .child(nums(add, del)).child(div().flex_1())
        .when(Boolean(item.end?.checkpoint), (el) => el.child(div().id(`fr${item.at}`).px(8).h(22).flex().items_center().rounded(4).cursor_pointer()
          .text_size(ts(13)).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.openReview()).child("Review →"))))
      .children(shown.map((f, k) => h_flex().id(`ff${item.at}-${k}`).h(26).px(12).gap(10).items_center()
        .child(svg(icon("file")).size(13).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).truncate().font_family(mono).text_size(ts(12.5)).text_color(t.muted).child(this.short(f.file)))
        .child(nums(f.add, f.del))))
      .when(item.files.length > MAX, (el) => el.child(div().id(`fm${item.at}`).h(26).px(12).flex().items_center().cursor_pointer()
        .text_size(ts(12.5)).text_color(t.dim).hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.toggle(key, cx))
        .child(all ? "Show fewer" : `${item.files.length - MAX} more`)));
  }

  // Pictures the turn's tools brought back (a Read of a PNG, a browser screenshot), outside the fold: the terminal
  // can't show them, the chat can. Each with the call that made it underneath.
  pictures(item, t) {
    const pics = item.work.filter((r) => r.kind === "tool" && r.images?.length);
    if (!pics.length) return null;
    const mono = codeFont();
    return h_flex().id(`pics${item.at}`).mt(6).mb(2).gap(10).flex_wrap().items_start()
      .children(pics.flatMap((r) => r.images.map((p, k) => v_flex().id(`pic${r._i}-${k}`).gap(4).max_w(360)
        .child(image(p).id(`pim${r._i}-${k}`).h(200).max_w(360).rounded(4).border_1().border_color(t.input))
        .when(Boolean(r.summary) && !/^\s*\{\s*\}\s*$/.test(r.summary), (el) => el.child(div().max_w(360).truncate().font_family(mono).text_size(ts(12)).text_color(t.dim)
          .child(`${this.label(r)[0]} ${this.short(r.summary)}`))))));
  }

  // The turn used the Browser pane: one line outside the fold, where it went and how many steps, and a way to it.
  browserStrip(item, t) {
    const steps = item.work.filter((r) => r.kind === "tool" && BROWSER_TOOL.test(r.name ?? ""));
    if (!steps.length) return null;
    const url = steps.filter((r) => r.name.endsWith("__navigate")).at(-1)?.summary;
    const where = url ? url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : null;
    const pins = steps.filter((r) => r.name.endsWith("__point") && r.state === "ok" && r.summary && !/^\{|^clear/.test(r.summary)).length;
    const bits = [where, `${steps.length} step${steps.length === 1 ? "" : "s"}`, pins ? `${pins} pinned` : null].filter(Boolean);
    return h_flex().id(`web${item.at}`).mt(6).h(30).px(10).gap(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.chrome)
      .text_size(ts(13)).text_color(t.muted)
      .child(svg(icon("globe")).size(13).flex_none().text_color(t.dim))
      .child(div().flex_none().text_color(t.foreground).child("Browser"))
      .child(div().flex_1().min_w(0).truncate().child(bits.join(" · ")))
      .child(div().id(`webgo${item.at}`).px(8).h(22).flex().items_center().rounded(4).cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => {
          // The Browser pane Claude used: this tab's, or any; none open (closed since) opens one.
          const all = panes().filter((p) => p.mod === "herdr-browser"), here = focused()?.tab;
          const p = all.find((x) => x.tab === here) ?? all[0];
          p ? run("pane.focus", { pane: p.pane }) : run("kodr-pane.browser");
        }).child("Show →"));
  }

  // One turn the way the terminal folds it: "Worked for 1m 32s · 6 tool calls ›", the answer, its files.
  // While Claude works the turn is open, step by step as the terminal shows it, down to the live block; it folds when
  // it ends. A permission or question card never hides in the fold.
  turnView(item, t, live, inset = BODY_X) {
    const key = `wk${item.at}`;
    const open = this.unfolded || (live ? !this.shut.has(key) : this.open.has(key)) || item.work.some((r) => r._i === this.curRow());
    // Folded by hand while it works: what Claude last said about what it's doing, then the live block.
    const said = live && !open ? item.work.filter((r) => r.kind === "text").at(-1) : null;
    // Folded and over: what Claude wrote between its steps stays readable when it's more than a "Let me check…" line
    // (a draft, a poem, findings before a fix). ponytail: length heuristic; a per-turn "show all text" if it misfires.
    const notes = !live && !open ? item.work.filter((r) => r.kind === "text" && (r.text.length >= 160 || r.text.trim().includes("\n"))) : [];
    const started = this.rowsCache?.[item.at - 1]?.kind === "user" ? Date.parse(this.rowsCache[item.at - 1].at ?? "") : NaN;
    const ms = live ? (Number.isFinite(started) ? Date.now() - started : null) : item.end?.ms;
    const busy = item.work.length > 0 || live;
    const inFold = new Set(item.work.map((r) => r._i)), hidden = this.findList.filter((h) => inFold.has(h.i)).length;
    // The rail's first row is the turn's log line ("Worked for 44s · 4 tool calls"); a click folds or opens the steps.
    const header = this.step(key, t, { dot: live ? "live" : item.stats.failed ? "bad" : "hollow", verb: live ? "live" : "log", object: summary(item, ms, live), code: false,
      right: !open && hidden > 0 ? `${hidden} match${hidden === 1 ? "" : "es"}` : item.stats.failed > 0 ? `${item.stats.failed} failed` : null,
      rightColor: !open && hidden > 0 ? t.foreground : t.blocked, open, onClick: (cx) => this.toggle(key, cx, live) });
    const answer = item.answer, pics = this.pictures(item, t), web = this.browserStrip(item, t);
    // Everything after your message sits right of the gutter, under the "›".
    return v_flex().id(`turn${item.at}`).pl(inset)
      .on_hover((h, cx) => { if (h) this.hover = key; else if (this.hover === key) this.hover = null; cx.notify(); })
      .when(busy, (el) => el.child(this.rail(t, header,
        open && item.work.length > 0 ? this.work(item.work, t, live) : null,
        !open && item.asks.length > 0 ? v_flex().children(item.asks.map((r) => this.tool(r, t))) : null,
        live ? this.liveRow(t, item.work.at(-1), open) : null)))
      .when(Boolean(said), (el) => el.child(div().pt(4).max_w(720).text_color(t.muted).child(this.reply(said, said._i, t))))
      .children(notes.map((r) => div().id(`nt${r._i}`).pt(4).max_w(720).child(this.reply(r, r._i, t))))
      .when(Boolean(pics), (el) => el.child(pics))
      .when(Boolean(web), (el) => el.child(web))
      .when(live, (el) => el.child(this.partialView(t) ?? div()))
      .when(Boolean(answer), (el) => el.child(div().pt(6).max_w(720).opacity(answer._i >= this.newFrom ? this.fade() : 1).child(this.reply(answer, answer._i, t))))
      .when(!live && (Boolean(item.end) || item.files.length > 0), (el) => el.child(this.receipt(item, t, ms, answer, this.hover === key)));
  }

  // ── Now ────────────────────────────────────────────────────────────────────────────────────────────────────────
  // The chat answers two questions: what is Claude doing, and what came of it. The latest exchange is one status
  // block (nowView); every exchange before it is one row (earlierRow) that opens into the full log on a click.

  // "Running npm test" for a step under way: [verb, object, code?].
  doing(r) {
    const b = BROWSER_TOOL.exec(r.name ?? "");
    const [, object] = this.label(r);
    const first = (object ?? "").split("\n")[0].trim();
    const obj = first.length > 90 ? first.slice(0, 89) + "…" : first;
    if (b) return [(BROWSER_DOING[b[1]] ?? "Using the browser"), obj, false];
    const verb = DOING[r.name] ?? `Using ${(r.name ?? "a tool").replace(/^mcp__[^_]+__/, "")}`;
    return [verb, CODE_OBJECT.has(r.name) ? this.short(obj) : obj, CODE_OBJECT.has(r.name)];
  }

  // The steps so far, one quiet line: "✓ read login.ts  ✓ edit routes.ts +3 −1", the latest few, then trace ›.
  soFar(item, t, key, open) {
    const done = (item?.work ?? []).filter((r) => r.kind === "tool" && r.state !== "running" && r.ask?.state !== "pending");
    const shown = done.slice(-4), more = done.length - shown.length;
    const base = (s) => { const q = (s ?? "").split("\n")[0].replace(/\\/g, "/"); return q.length > 48 ? (q.includes("/") ? "…/" + q.split("/").slice(-2).join("/") : q.slice(0, 47) + "…") : q; };
    // One line: the latest steps that fit, the oldest cut off rather than wrapping into a block.
    return h_flex().id(`sf${key}`).pt(8).gap(14).overflow_hidden().items_center().font_family(codeFont()).text_size(ts(11.5)).text_color(t.dim)
      .when(more > 0, (el) => el.child(div().child(`${more} earlier`)))
      .children(shown.map((r) => {
        const failed = r.state === "error" && !r.ask?.declined;
        const a = r.diff?.filter((l) => l.startsWith("+")).length ?? 0, d = r.diff?.filter((l) => l.startsWith("-")).length ?? 0;
        return h_flex().gap(5).flex_none()
          .child(svg(icon(failed ? "x" : "check")).size(10).flex_none().text_color(failed ? t.blocked : t.dim))
          .child(div().max_w(ts(220)).truncate().child(`${STEP_VERB[r.name] ?? "tool"} ${base(this.label(r)[1])}`))
          .when(a > 0, (el) => el.child(div().text_color(t.ansi2).child(`+${a}`))).when(d > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${d}`)));
      }))
      .when(done.length > 0 || (item?.work ?? []).length > 0, (el) => el.child(div().id(`trl${key}`).flex_none().text_color(t.muted).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.toggle(key, cx)).child(open ? "hide trace" : "trace ›")));
  }

  // The latest turn: a kicker (state · time · steps), one big line, and what's under it for that state.
  // item null: a message just sent, no turn in the transcript yet.
  nowView(item, t, live, ask = null, fold = null) {
    const work = item?.work ?? [], asks = item?.asks ?? [];
    const key = item ? `tr${item.at}` : "tr-new", trace = this.unfolded || this.open.has(key) || work.some((r) => r._i === this.curRow());
    const started = item && this.rowsCache?.[item.at - 1]?.kind === "user" ? Date.parse(this.rowsCache[item.at - 1].at ?? "") : NaN;
    const ms = live || !item ? (Number.isFinite(started) ? Date.now() - started : null) : item.end?.ms;
    const state = asks.length ? "needs" : live || !item ? "working" : "done";
    const tone = { working: t.working, needs: t.blocked, done: item?.end ? t.done : t.dim }[state];
    const word = { working: "WORKING", needs: "NEEDS YOU", done: item?.end ? "DONE" : "STOPPED" }[state];
    // Working with no new step for a minute: say so, since elapsed time alone can't tell slow from stuck.
    const lastStep = Math.max(...work.map((r) => Date.parse(r.at ?? "")).filter(Number.isFinite), started);
    const quiet = state === "working" && Number.isFinite(lastStep) && Date.now() - lastStep > 60000 ? `no step ${dur(Date.now() - lastStep)}` : null;
    const stamp = [word, ask?.n ? `T${ask.n}` : null, Number.isFinite(started) ? clock(started) : null, dur(ms), quiet];
    const big = (...kids) => h_flex().w_full().gap(10).items_center().flex_wrap().text_size(ts(24)).line_height(`${Math.round(32 * zoom())}px`)
      .font_weight(500).text_color(t.ansi15 ?? t.foreground).children(kids.filter(Boolean));
    const chip = (text, code) => div().min_w(0).max_w_full().truncate().when(code, (el) => el.font_family(codeFont()).text_size(ts(17)).px(8).rounded(4).bg(t.background))
      .child(text);
    const trail = trace && work.length ? this.rail(t, this.work(work, t, live)) : null;
    const body = v_flex().flex_1().min_w(0).px(22).pt(16).pb(18).gap(10).when(Boolean(ask), (el) => el.child(this.askView(ask, t)));
    const box = body;
    // Solid holders only where something is happening or waiting on you; a finished strip's holder is a tint.
    const wrap = (b) => div().id(`now${key}`).pt(6)
      .child(this.strip(`st${key}`, t, state === "done" && !item?.end ? null : tone, stamp, b, state !== "done", state === "working", fold));

    if (state === "needs") {
      const r = asks[0];
      const what = r.name === "AskUserQuestion" ? "Claude has a question" : r.name === "ExitPlanMode" ? "Claude has a plan for you"
        : `Can Claude ${(TOOL_VERB[r.name] ?? "use " + r.name).toLowerCase()} this?`;
      return wrap(box.child(big(div().child(what)))
        .children(asks.map((a) => a.name === "AskUserQuestion" ? div().max_w(760).child(questionCard(this, a, t))
          : a.name === "ExitPlanMode" ? div().max_w(760).child(planCard(this, a, t)) : this.permissionCard(a, t, codeFont(), true)))
        .child(this.soFar(item, t, key, trace)).when(Boolean(trail), (el) => el.child(trail)));
    }

    if (state === "working") {
      const last = work.at(-1), partial = this.view?.sdk?.partial;
      const [verb, obj, code] = last?.kind === "tool" && last.state === "running" ? this.doing(last) : partial ? ["Writing", "the answer", false] : [this.view?.live?.spin?.replace(/[…\s(].*$/, "") || "Thinking", null, false];
      const said = work.filter((r) => r.kind === "text").at(-1);
      return wrap(box.child(big(div().text_color(t.working).child(verb), obj ? chip(obj, code) : null))
        .when(Boolean(said) && !partial, (el) => el.child(div().max_w(680).max_h(ts(78)).overflow_hidden().child(this.reply(said, said._i, t))))
        .when(Boolean(partial), (el) => el.child(this.partialView(t)))
        .when(Boolean(item), (el) => el.child(this.soFar(item, t, key, trace))).when(Boolean(trail), (el) => el.child(trail)));
    }

    // Done: the answer's first sentence as the headline, the rest under it, then what changed and the checks.
    const answer = item.answer, [head, rest] = headline(answer?.text ?? "");
    const notes = work.filter((r) => r.kind === "text" && (r.text.length >= 160 || r.text.trim().includes("\n")));
    const r = item.end ?? {}, checks = { running: ["checks running", t.working, null], pass: ["checks pass", t.done, "check"], fail: ["checks failed", t.blocked, "x"] }[r.checks];
    const st = !item.files.length ? /(\d+) files? changed/.exec(r.stat ?? "") : null;
    const copied = this.copied === `cr${key}`;
    return wrap(box.child(div()).opacity(answer && answer._i >= this.newFrom ? this.fade() : 1)
      .when(Boolean(head), (el) => el.child(div().max_w(720).text_size(ts(24)).line_height(`${Math.round(32 * zoom())}px`).font_weight(500)
        .text_color(t.ansi15 ?? t.foreground).child(TextView.markdown(`hd${key}`, this.marked(escapeTags(head), answer._i)).selectable())))
      .when(Boolean(rest), (el) => el.child(div().max_w(720).child(this.reply({ text: rest }, answer._i, t))))
      .children(notes.map((n) => div().id(`nt${n._i}`).max_w(720).text_color(t.muted).child(this.reply(n, n._i, t))))
      .when(Boolean(this.pictures(item, t)), (el) => el.child(this.pictures(item, t)))
      .when(Boolean(this.browserStrip(item, t)), (el) => el.child(this.browserStrip(item, t)))
      .when(item.files.length > 0, (el) => el.child(this.changed(item, t)))
      .child(h_flex().id(`ft${key}`).pt(4).gap(10).items_center().flex_wrap().font_family(codeFont()).text_size(ts(11.5)).text_color(t.dim)
        .when(Boolean(checks), (el) => el.child(h_flex().gap(5).items_center().text_color(checks[1])
          .when(Boolean(checks?.[2]), (c) => c.child(svg(icon(checks[2])).size(10))).child(checks[0])))
        .when(Boolean(st), (el) => el.child(div().child(`${st[1]} file${st[1] === "1" ? "" : "s"} changed`)))
        .when(Boolean(r.checkpoint), (el) => el.child(div().child(`ckpt ${String(r.checkpoint).slice(0, 7)}`)))
        .when(work.length > 0, (el) => el.child(div().id(`trd${key}`).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.toggle(key, cx)).child(trace ? "hide trace" : "trace ›")))
        .child(div().flex_1())
        .when(Boolean(answer), (el) => el.child(button(`cp${key}`, copied ? "Copied" : "Copy", t, "ghost", (cx) => this.copy(`cr${key}`, answer.text, cx))))
        .when(Boolean(r.checkpoint), (el) => el.child(button(`rv${key}`, "Review →", t, "primary", () => this.openReview()))))
      .when(Boolean(trail), (el) => el.child(trail)));
  }

  // A flight strip: the holder end in the state's colour carries the stamp (state word, T#, time, elapsed), the body
  // sits beside it. The colour is only as tall as the stamp, so a long answer doesn't hang a column of paint; below it
  // the holder's column is the strip's own stock. Solid for working and needs-you, a tint once done; tone null: a quiet
  // holder (a stopped turn). While working, only the dot by the state word breathes.
  strip(id, t, tone, stamp, body, solid = false, breathe = false, fold = null) {
    const [word, ...rest] = stamp;
    const ink = !tone ? t.muted : solid ? t.background : tintInk(t, tone);
    const block = v_flex().w_full().px(12).py(14).gap(3).rounded_br(6).bg(!tone ? t.hover : solid ? tone : tone + "24")
      .font_family(codeFont()).text_size(ts(11.5)).line_height(`${Math.round(16 * zoom())}px`).text_color(ink)
      .child(h_flex().pb(4).gap(6).items_center().font_weight(700)
        .when(breathe, (el) => el.child(div().size(6).flex_none().rounded_full().bg(ink).loop("opacity", { from: 0.25, to: 1, period: 1400 })))
        .child(word))
      .children(rest.filter(Boolean).map((x) => div().child(x)))
      // An opened earlier exchange: the stamp folds it back to its row.
      .when(Boolean(fold), (el) => el.child(h_flex().pt(6).gap(4).items_center().child(svg(icon("chevron-up")).size(10)).child("fold")));
    return h_flex().id(id).w_full().items_stretch().rounded(6).overflow_hidden().bg(t.raised)
      .child(v_flex().id(`${id}h`).w(GUTTER).flex_none().child(block)
        .when(Boolean(fold), (el) => el.cursor_pointer().on_click((_e, cx) => fold(cx))))
      .child(body);
  }

  // Your message at the top of the latest strip: three lines of it, the rest on a click.
  askView(a, t) {
    const r = a.row, key = `ak${a.i}`, text = r.text ?? "";
    const long = text.length > 280 || text.split("\n").length > 3, all = !long || this.open.has(key) || this.findSet?.has(a.i);
    return v_flex().id(key).gap(6).text_size(ts(14.5)).text_color(t.muted)
      .when(Boolean(r.images?.length), (el) => el.child(h_flex().gap(6).children(r.images.map((p, k) =>
        image(p).id(`ui${a.i}-${k}`).h(56).max_w(160).rounded(4).border_1().border_color(t.input)))))
      .when(Boolean(text), (el) => el.child(div().when(!all, (d) => d.max_h(ts(72)).overflow_hidden())
        .child(TextView.markdown(`um${a.i}`, this.marked(keepLines(escapeTags(text)), a.i)).selectable())))
      .when(long, (el) => el.child(div().id(`${key}m`).font_family(codeFont()).text_size(ts(11.5)).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.toggle(key, cx)).child(this.open.has(key) ? "less" : "all of it ›")))
      .when(Boolean(r.out), (el) => el.child(div().text_size(ts(13)).child(TextView.markdown(`uo${a.i}`, "```\n" + r.out + "\n```").selectable())))
      .child(div().h(1).mt(4).bg(t.input));
  }

  // What the turn changed: a row per file, its path, a bar for the size of the change, the counts.
  changed(item, t) {
    const key = `fc${item.at}`, all = this.open.has(key), MAX = 6, shown = all ? item.files : item.files.slice(0, MAX);
    const big = Math.max(...item.files.map((f) => f.add + f.del), 1), W = 70, mono = codeFont();
    return v_flex().id(key).mt(4).pt(8).max_w(640).border_t(1).border_color(t.input).font_family(mono).text_size(ts(12.5))
      .children(shown.map((f, k) => {
        const p = this.short(f.file).replace(/\\/g, "/"), cut = p.lastIndexOf("/") + 1;
        const a = Math.max(f.add ? 2 : 0, Math.round((W * f.add) / big)), d = Math.max(f.del ? 2 : 0, Math.round((W * f.del) / big));
        return h_flex().id(`cf${item.at}-${k}`).h(26).gap(12).items_center()
          .child(h_flex().flex_1().min_w(0).child(div().min_w(0).truncate().text_color(t.dim).child(p.slice(0, cut))).child(div().flex_none().text_color(t.foreground).child(p.slice(cut))))
          .child(h_flex().w(W).h(6).flex_none().rounded(3).overflow_hidden().bg(t.hover)
            .child(div().w(Math.min(a, W)).h_full().bg(t.ansi2)).child(div().w(Math.min(d, W - Math.min(a, W))).h_full().bg(t.ansi1)))
          .child(h_flex().w(90).flex_none().justify_end().gap(6).text_size(ts(11.5))
            .when(f.add > 0, (el) => el.child(div().text_color(t.ansi2).child(`+${f.add}`))).when(f.del > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${f.del}`))));
      }))
      .when(item.files.length > MAX, (el) => el.child(div().id(`cfm${item.at}`).h(24).flex().items_center().cursor_pointer().text_size(ts(11.5)).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.toggle(key, cx)).child(all ? "fewer" : `${item.files.length - MAX} more`)));
  }

  // An exchange before the latest, as one row: T1 · what you asked · what came of it · files. A click opens the full log.
  earlierRow(u, ts_, t, n, open) {
    const turn = ts_.at(-1), out = turn?.answer ? plain(headline(turn.answer.text)[0] || turn.answer.text) : turn?.end ? "Done" : "";
    const files = ts_.reduce((k, x) => k + x.files.length, 0), failed = ts_.some((x) => x.stats.failed > 0);
    const key = `ex${u.i}`, mono = codeFont(), tone = turn?.end || turn?.answer ? t.done : t.dim;
    const nFailed = ts_.reduce((k, x) => k + (x.stats.failed ?? 0), 0);
    return h_flex().id(key).h(36).items_stretch().rounded(5).overflow_hidden().cursor_pointer().bg(open ? t.raised : t.popover)
      .hover((s) => s.bg(t.raised)).on_click((_e, cx) => this.toggle(key, cx))
      .child(h_flex().w(GUTTER).flex_none().px(12).gap(8).items_center().bg(tone + "24").font_family(mono).text_size(ts(11.5)).text_color(tintInk(t, tone))
        .child(div().font_weight(700).child(n ? `T${n}` : "")).child(div().child(clock(u.row.at))))
      .child(h_flex().flex_1().min_w(0).px(16).gap(16).items_center().text_size(ts(13.5))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(plain(u.row.text ?? "")))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).when(open, (el) => el.opacity(0)).child(out))
        .when(nFailed > 0, (el) => el.child(div().flex_none().font_family(mono).text_size(ts(11.5)).text_color(t.muted).child(`${nFailed} failed`)))
        .child(div().flex_none().w(60).font_family(mono).text_size(ts(11.5)).text_color(t.dim).child(files ? `${files} file${files === 1 ? "" : "s"}` : ""))
        .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim)));
  }

  // [key, element, fresh] per item; the key is the item's first row, so it keeps its place as rows arrive,
  // and new items fade in. A user row doesn't: it was on screen already as the pending message.
  rows(rows, t) {
    this.rowsCache = rows;
    this.firstUser = rows.findIndex((r) => r.kind === "user");
    // Entry numbers: T1, T2… in the order you wrote them.
    this.userNo = new Map();
    rows.forEach((r, i) => { if (r.kind === "user") this.userNo.set(i, this.userNo.size + 1); });
    this.userCount = this.userNo.size;
    // A message sent (not queued) and not in the transcript yet: the last turn there is over, its last text an answer.
    const working = this.status() === "working" && !this.pending.some((p) => !p.queued), items = turns(rows, working);
    const lastTurn = items.map((x) => x.kind).lastIndexOf("turn");
    const cur = items.map((x) => x.kind).lastIndexOf("user");
    const rowsOf = (x) => (x.kind === "turn" ? [...x.work.map((r) => r._i), x.answer?._i, x.end?._i] : [x.i]).filter((i) => i != null);
    const aside = (x) => x.row.kind === "yap" ? yapRow(this, x.row, x.i, t) : x.row.kind === "crew" ? crewRow(x.row, x.i, t)
      : h_flex().id(`n${x.i}`).h(24).gap(8).items_center().text_size(ts(12.5)).text_color(t.dim)
        .child(div().h(1).w(16).bg(t.input)).child(x.row.text).child(div().h(1).flex_1().bg(t.input));
    const out = [], covers = [];
    const push = (key, el, fresh, rs) => { out.push([key, el, fresh]); covers.push(rs); };
    // Before the latest message: one row per exchange (your message and its turns), asides as they came.
    const ex = [];
    for (let n = 0; n < Math.max(cur, 0); n++) {
      const x = items[n];
      if (x.kind === "user") ex.push({ u: x, turns: [] });
      else if (x.kind === "turn" && ex.length) ex.at(-1).turns.push(x);
      else if (x.kind === "turn") push(`t${x.at}`, div().pb(8).child(this.strip(`ps${x.at}`, t, null, [""],
        v_flex().flex_1().min_w(0).px(22).py(14).child(this.turnView(x, t, false, 0)))), false, rowsOf(x));
      else ex.length ? ex.at(-1).turns.push(x) : push(`a${x.i}`, aside(x), false, rowsOf(x));
    }
    ex.forEach((e, k) => {
      const rs = [e.u.i, ...e.turns.flatMap(rowsOf)];
      const open = this.unfolded || this.open.has(`ex${e.u.i}`) || rs.some((i) => this.findSet?.has(i));
      const tns = e.turns.filter((x) => x.kind === "turn");
      // Opened, an exchange is the same card the latest turn gets once done (your message, the headline answer, the
      // files, checks, Review); its holder folds it back to the row. A turn before any message keeps no card of its own.
      const first = tns[0], fold = (cx) => this.toggle(`ex${e.u.i}`, cx);
      push(`x${e.u.i}`, v_flex().w_full().pb(4).when(k === ex.length - 1, (el) => el.pb(14))
        .when(!open || !first, (el) => el.child(this.earlierRow(e.u, tns, t, this.userNo.get(e.u.i), open)))
        .when(open && Boolean(first), (el) => el.pb(10).gap(4).children(e.turns.map((x) => x.kind !== "turn" ? aside(x)
          : this.nowView(x, t, false, x === first ? { row: e.u.row, i: e.u.i, n: this.userNo.get(e.u.i) } : null, x === first ? fold : null)))), false, rs);
    });
    // The latest message and what Claude is doing about it: the message rides at the top of the Now strip; its own
    // item stays (empty) as the anchor the view scrolls to.
    // Every turn after it is one strip (mergeTurns): a Stop hook that sends Claude on makes a second turn, which must not
    // fall back to another look or split the Now strip in two. While Claude works the strip is live, even when the last
    // thing in the transcript is the hook's note or the end of the turn before it.
    let ask = null;
    const now = [];
    for (let n = Math.max(cur, 0); n < items.length; n++) {
      const x = items[n];
      if (x.kind === "user") {
        const carried = n === cur && (lastTurn > n || working);
        if (carried) ask = { row: x.row, i: x.i, n: this.userNo.get(x.i) };
        push(`u${x.i}`, carried ? div().h(12) : this.user(x.row, x.i, t), false, rowsOf(x));
      } else if (x.kind === "aside") push(`a${x.i}`, aside(x), x.i >= this.newFrom, rowsOf(x));
      else now.push(x);
    }
    if (now.length) {
      const x = mergeTurns(now);
      push(`t${x.at}`, this.nowView(x, t, working, ask), now.at(-1).at >= this.newFrom && x.at >= this.newFrom, now.flatMap(rowsOf));
    }
    // Which drawn item holds each row, so find can bring a hit into view.
    this.itemOfRow = new Map();
    covers.forEach((rs, k) => rs.forEach((i) => this.itemOfRow.set(i, k)));
    this.liveShown = working && now.length > 0;
    // Just sent, no turn yet: the message rides in the Now strip render() adds (queued ones keep their own row).
    const carry = working && !this.liveShown ? this.pending.findLastIndex((p) => !p.queued) : -1;
    this.pendingAsk = carry >= 0 ? { row: { text: this.pending[carry].text }, i: `p${carry}`, n: (this.userCount ?? 0) + 1 } : working && !this.liveShown ? ask : null;
    this.pending.forEach((p, k) => out.push([`p${k}`, k === carry ? div().h(12) : this.user({ text: p.text }, `p${k}`, t, p), false]));
    return out;
  }

  // A small popover over the prompt, in the log's mono: one 26px line per choice. modeMenu is "modes" (the permission
  // mode token, Ctrl+Shift+M) or "opts" (the ⋯ token: this chat's options).
  popover(id, t, w, right = false) {
    return v_flex().id(id).mb(6).py(4).w(ts(w)).when(right, (el) => el.self_end()).when(!right, (el) => el.ml(GUTTER))
      .rounded(6).border_1().border_color(t.input).bg(t.popover).shadow_md().font_family(codeFont()).text_size(ts(12));
  }

  popHead(t, label) {
    return div().px(10).pt(4).pb(2).text_size(ts(11.5)).text_color(t.dim).child(label);
  }

  modeMenuView(t) {
    if (this.modeMenu === "opts") return this.optsMenuView(t);
    if (this.modeMenu === "model") return this.modelMenuView(t);
    const cur = this.view?.mode;
    return this.popover("mode-menu", t, 380)
      .child(this.popHead(t, "permissions · shift+tab cycles"))
      .children(MODES.map((m) => h_flex().id(`mm-${m.id}`).h(26).px(10).gap(8).items_center().cursor_pointer()
        .when(m.id === cur, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.setMode(m.id, cx))
        .child(div().w(10).flex_none().text_color(t.accent).child(m.id === cur ? "›" : ""))
        .child(div().w(ts(104)).flex_none().whitespace_nowrap().text_color(t.foreground).child(m.label.toLowerCase()))
        .child(div().flex_1().min_w(0).truncate().font_family(chatFont() ?? "sans-serif").text_size(ts(12)).text_color(t.dim).child(m.desc))));
  }

  // This chat's options, each on one line: a name, then its value as small segments.
  optsMenuView(t) {
    const a = agents().find((x) => x.address === this.target);
    const space = a?.space ?? focused()?.space;
    const levels = shared("kodr.notify.spaces") ?? {};
    const level = NOTIFY_LEVELS.some(([k]) => k === levels[space]) ? levels[space] : "all";
    const row = (id, label, segs) => h_flex().id(id).h(28).px(10).gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(label)).child(segs);
    const segs = (id, cur, choices, pick) => h_flex().flex_none().rounded(4).border_1().border_color(t.input).overflow_hidden()
      .children(choices.map(([k, name]) => div().id(`${id}-${k}`).px(6).h(20).flex().items_center().text_size(ts(11.5))
        .when(k === cur, (el) => el.bg(t.selected).text_color(t.foreground))
        .when(k !== cur, (el) => el.text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { pick(k); cx.notify(); }))
        .child(String(name).toLowerCase())));
    const onOff = (id, on, flip) => segs(id, on ? "on" : "off", [["on", "on"], ["off", "off"]], (k) => { if ((k === "on") !== on) flip(); });
    return this.popover("opts-menu", t, 340, true)
      .child(this.popHead(t, "this chat"))
      .child(row("opt-fork", "fork from a message", onOff("of", this.forkOn(), () => setShared("kodr.chat.fork", !this.forkOn()))))
      .child(row("opt-size", "text size", segs("os", shared("kodr.chat.size") ?? "m", SIZES, (k) => setShared("kodr.chat.size", k))))
      .child(row("opt-font", "font", segs("ofn", shared("kodr.chat.font") ?? "zed", FONTS, (k) => setShared("kodr.chat.font", k))))
      .child(div().mt(4).h(1).bg(t.input))
      .child(this.popHead(t, "notifications"))
      .child(row("opt-notify", "desktop, when herdr is behind", onOff("on", this.notifyOn(), () => setShared("kodr.notify.desktop", !this.notifyOn()))))
      .when(Boolean(space), (el) => el.child(row("opt-space-notify", `in ${a?.space_name ?? "this space"}`,
        segs("nl", level, NOTIFY_LEVELS, (k) => setShared("kodr.notify.spaces", { ...(shared("kodr.notify.spaces") ?? {}), [space]: k })))));
  }

  menuView(t) {
    const { kind, items, index } = this.menu;
    if (this.menuSeek) { this.menuScroll.scroll_to_item(index); this.menuSeek = false; }
    // Tags only tell sources apart when the list mixes them (a skill among commands); built-ins go untagged.
    const mixed = new Set(items.map((it) => it.tag)).size > 1;
    return this.popover("menu", t, 620).max_h(26 * 8 + 10).overflow_y_scroll().track_scroll(this.menuScroll)
      .when(!items.length, (el) => el.child(div().h(26).px(10).flex().items_center().text_color(t.dim)
        .child(kind === "@" ? "no files match" : kind === "$" ? "no skills match" : "no commands match")))
      .children(items.map((it, i) => h_flex().id(`mi${i}`).h(26).flex_none().px(10).gap(10).items_center().cursor_pointer()
        .when(i === index, (el) => el.bg(t.selected)).when(i !== index, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { this.menu.index = i; this.accept(cx); })
        .child(div().w(10).flex_none().text_color(t.accent).child(i === index ? "›" : ""))
        .child(div().flex_none().max_w(ts(300)).truncate().text_color(t.foreground).child(kind === "@" ? it.label : `${kind}${it.label}`))
        .child(div().flex_1().min_w(0).truncate().font_family(chatFont() ?? "sans-serif").text_size(ts(12)).text_color(t.dim).child(it.desc))
        .when(mixed && Boolean(it.tag) && it.tag !== "built-in", (el) => el.child(div().flex_none().text_size(ts(11)).text_color(t.dim).child(it.tag)))));
  }

  // What Enter does while Claude works: Queue or Steer (remembered; Ctrl+Enter does the other).
  enterSwitch(t) {
    const steer = this.steersByDefault();
    const seg = (id, label, on, value) => div().id(id).px(7).h(20).flex().items_center().text_size(ts(11.5))
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(!on, (el) => el.text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { setShared("kodr.chat.enter", value); cx.notify(); }))
      .child(label);
    return h_flex().id("enter-mode").mr(4).gap(6).items_center().font_family(codeFont())
      .child(div().text_size(ts(11.5)).text_color(t.dim).child("⏎"))
      .child(h_flex().rounded(4).border_1().border_color(t.input).overflow_hidden()
        .child(seg("em-q", "queue", !steer, "queue"))
        .child(seg("em-s", "steer", steer, "steer")));
  }

  composer(t, status) {
    const busy = status === "working" || status === "blocked";
    const mode = this.modeBusy ?? this.view?.mode, m = modeOf(mode);
    // Menus float over the transcript, pinned to the top of the composer: opening one moves nothing.
    const menu = this.modeMenu ? this.modeMenuView(t) : this.menu ? this.menuView(t) : null;
    return v_flex().w_full().max_w(MAX_W).relative()
      .when(Boolean(menu), (el) => el.child(v_flex().absolute().bottom_full().left_0().right_0().pb(14).child(menu)))
      .when(Boolean(this.yap) && !this.menu && !this.modeMenu, (el) => el.child(yapStrip(this, t)))
      .when(Boolean(this.view?.todos?.length) && !this.menu && !this.modeMenu, (el) => el.child(todosPanel(this, this.view.todos, t)))
      // A panel covers Claude's input in the terminal (/cost, /model, a menu) and waits for keys the chat can't show.
      .when(Boolean(this.view?.panel) && this.status() !== "blocked", (el) => el.child(h_flex().id("panel-note").mb(6).px(10).py(6).gap(8)
        .items_center().rounded(8).border_1().border_color(t.input).bg(t.chrome).text_size(ts(13)).text_color(t.muted)
        .child(div().flex_1().child("The terminal has a panel open that the chat can't show."))
        .child(button("panel-esc", "Close it", t, "ghost", () => { hc(["keys", this.target, "esc"]); this.dirty = true; }))
        .child(button("panel-term", "Show terminal", t, "ghost", () => run("kodr-pane.toggle")))))
      .when(Boolean(this.modeNote), (el) => el.child(h_flex().mb(6).px(10).py(6).gap(8).items_center().rounded(8).border_1().border_color(t.input).bg(t.chrome)
        .text_size(ts(13)).text_color(t.muted).child(div().flex_1().child(this.modeNote))
        .child(div().id("note-x").cursor_pointer().on_click((_e, cx) => { this.modeNote = null; cx.notify(); }).child(svg(icon("x")).size(11)))))
      .child(v_flex().id("composer")
        // Pasted images, before sending: a chip each on one line (a tiny thumbnail, its name, ×), so the prompt keeps its room.
        .when(this.images.length > 0, (el) => el.child(h_flex().pl(GUTTER).pb(6).gap(6).flex_wrap().font_family(codeFont()).text_size(ts(11.5))
          .children(this.images.map((im, k) => h_flex().id(`pw${k}`).h(24).pl(3).pr(2).gap(6).items_center().rounded(4).border_1().border_color(t.input).bg(t.background)
            .child(im.path ? image(im.path).id(`pi${k}`).size(18).rounded(2) : div().id(`pi${k}`).size(18).rounded(2).bg(t.hover).loop("opacity", { from: 0.3, to: 1, period: 900 }))
            .child(div().text_color(t.muted).child(`image ${k + 1}`))
            // ×: out of the chat and out of Claude's input.
            .child(div().id(`px${k}`).size(18).flex().items_center().justify_center().rounded(3).text_color(t.dim).cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.dropImage(k, cx))
              .child(svg(icon("x")).size(10)))))))
        .child(h_flex().items_stretch().rounded(6).overflow_hidden().bg(t.raised).border_1().border_color(this.typing ? t.accent + "80" : t.raised)
          .child(h_flex().w(GUTTER).flex_none().px(12).pt(12).gap(8).items_start().bg(this.typing ? t.accent + "26" : t.hover)
            .font_family(codeFont()).text_size(ts(11.5)).text_color(this.typing ? t.accent : t.dim)
            .child(div().font_weight(700).text_size(ts(14)).line_height(`${Math.round(16 * zoom())}px`).child("›"))
            .child(div().child("T" + ((this.userCount ?? 0) + 1))))
          .child(div().id("editor").flex_1().min_w(0).px(14).py(10).on_key_down((e, cx) => this.onKey(e, cx))
          .when(Boolean(this.menu) && !this.modeMenu, (el) => el.key_context("KodrMenu"))
          .on_action("kodr_menu_up", (_e, cx) => this.menuMove(-1, cx))
          .on_action("kodr_menu_down", (_e, cx) => this.menuMove(1, cx))
          .on_action("kodr_menu_pick", (_e, cx) => { if (this.menu) this.accept(cx); })
          .on_action("kodr_menu_close", (_e, cx) => { this.menu = null; cx.notify(); }).on_modifiers_changed((e) => { this.mods = e.modifiers; })
          // A modifier let go while the window was away (Win+Shift+S for a screenshot, Alt+Tab) never reports its release,
          // and a Shift that looks held turns Enter into a new line: a click here says what is really held.
          .on_mouse_down("left", (e) => { this.mods = e.modifiers ?? {}; })
          .child(Textarea.new(this.input).w_full().text_size(ts(14.5)).text_color(t.foreground))))
        .child(h_flex().mt(8).pl(GUTTER).gap(6).items_center().font_family(codeFont()).text_size(ts(11.5)).text_color(t.muted)
          .child(this.token("at", t, "@", (cx) => this.insert("@", cx)))
          .child(this.token("slash", t, "/", (cx) => this.insert("/", cx)))
          .child(this.token("skill", t, "$", (cx) => this.insert("$", cx)))
          .when(Boolean(mode), (el) => el.child(this.token("mode", t, (this.modeBusy ? `${m?.label ?? mode}…` : m?.label ?? mode).toLowerCase() + " ▾",
            (cx) => { this.modeMenu = this.modeMenu === "modes" ? false : "modes"; this.menu = null; cx.notify(); },
            null, this.modeMenu === "modes")))
          .child(div().flex_1())
          .when(status === "working", (el) => el.child(this.enterSwitch(t)))
          .child(this.token("opts", t, "⋯", (cx) => { this.modeMenu = this.modeMenu === "opts" ? false : "opts"; this.menu = null; cx.notify(); }, null, this.modeMenu === "opts"))
          .child(this.token("model", t, modelName(this.shownModel()).toLowerCase() + " ▾",
            (cx) => { this.modeMenu = this.modeMenu === "model" ? false : "model"; this.menu = null; cx.notify(); }, null, this.modeMenu === "model"))
          .when(busy, (el) => el.child(this.token("stop", t, "■ stop", (cx) => this.interrupt(cx), t.blocked)))
          .when(!busy || Boolean(this.input.value().trim()), (el) => el.child(this.input.value().trim() || this.images.length
            ? div().id("send").h(22).px(9).flex().gap(5).items_center().rounded(4).cursor_pointer()
              .bg(t.accent).text_color(t.accent_foreground).hover((s) => s.opacity(0.9)).on_click((_e, cx) => this.send(cx)).child("send ⏎")
            // Nothing to send yet: the button rests, greyed.
            : div().id("send").h(22).px(9).flex().items_center().rounded(4).border_1().border_color(t.input).text_color(t.dim).child("send ⏎")))));
  }

  // A toolbar token: a small bordered mono word, like a key cap.
  token(id, t, label, onClick, color = null, on = false) {
    return div().id(id).h(22).px(7).flex().items_center().rounded(4).border_1().border_color(color && color !== t.foreground ? color + "59" : t.input)
      .text_color(color ?? t.muted).cursor_pointer().when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => onClick(cx)).child(label);
  }

  render(cx) {
    // Deft's ramp on herdr's theme: hairlines a step lighter than the surface (the theme's border is darker than the
    // page, which reads as a groove), raised surfaces for what holds your words (your message, the composer).
    const base = theme(), v = this.view;
    // One colour per meaning (Flight Strips): needs-you is red, working amber, done blue; dim text is lifted to read (4.5:1).
    const t = { ...base, border: base.selected, surface: base.raised, dim: readable(base.dim, base.foreground, base.background) };
    const status = v ? this.status() : "idle";
    if (!v) {
      return v_flex().id("kodr-chat").size_full().items_center().justify_center().bg(t.background).text_color(t.dim).text_size(ts(13.5))
        .child(this.error ? `Couldn't read this session: ${this.error}` : this.target ? "Loading the conversation…" : "Open a Claude terminal started with Kodr to see its chat.");
    }
    this.hinted = false;
    this.findSync(v.rows);
    this.findSet = new Set(this.findList.map((h) => h.i));
    const items = this.rows(v.rows, t);
    // Empty: one line in the middle of the pane (the box below already lists / $ @).
    const empty = !items.length;
    if (empty) items.push(["empty", v_flex().id("empty").gap(6).items_center().text_color(t.dim).text_size(ts(13.5))
      .child(div().text_size(ts(16)).text_color(t.muted).child("Ask Claude anything"))
      .child("Paste an image or drop a file to show it")]);
    // Deft's block caret, pulsing natively.
    // Just sent, no turn yet: the live block on its own.
    if (status === "working" && !this.liveShown) items.push(["working", this.nowView(null, t, true, this.pendingAsk)]);
    // Room under the last turn, a window tall, so your latest message can sit at the top of the view however short
    // the reply under it is (see the anchor below).
    const vh = this.scroll.viewport_size().height, hasMsg = items.some(([k]) => /^[up][0-9]/.test(k));
    items.push(["bottom", div().id("bottom").h(hasMsg ? Math.max(16, Math.round(vh) - 48) : 16)]);
    if (this.seekRow != null && this.itemOfRow.has(this.seekRow)) { this.scroll.scroll_to_item(this.itemOfRow.get(this.seekRow)); this.seekRow = null; this.stick = false; }
    // The thread anchors on your latest message, not on the bottom: the Now block under it is what you came for. A new
    // message (or a jump) brings it to the top; then the thread holds still as the answer grows below it.
    // scroll_to_item scrolls the least it can, so a message above the view lands at the top only when coming from below:
    // first the bottom, then (a frame later, from the timer) the message.
    const anchor = items.findLastIndex(([k]) => /^[up][0-9]/.test(k)), aKey = anchor >= 0 ? items[anchor][0] : null;
    if (this.anchorFire) { if (anchor >= 0) this.scroll.scroll_to_item(anchor); this.anchorFire = false; }
    else if (this.stick || (aKey && aKey !== this.anchored)) {
      this.scroll.scroll_to_item(items.length - 1);
      if (anchor >= 0) { this.anchorStep = true; this.anchorWait = 0; }
      this.anchored = aKey;
      this.stick = false;
    }
    return v_flex().id("kodr-chat").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(ts(14.5)).line_height(`${Math.round(24 * zoom())}px`).when(Boolean(chatFont()), (el) => el.font_family(chatFont()))
      .on_drop((e, cx) => this.drop(e.paths, cx))
      // Ctrl+F from anywhere in the chat (the message box, the find box) opens find, or goes back to it.
      .track_focus(this.rootKeys)
      .on_key_down((e, cx) => {
        if (!["ctrl-f", "cmd-f"].includes(e.keystroke)) return;
        cx.stop_propagation();
        this.openFind(cx);
      })
      .when(this.findOpen, (el) => el.child(this.findBar(t)))
      .child(v_flex().id("thread").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(28).items_center().when(empty, (el) => el.justify_center())
        .on_scroll_wheel((e, cx) => this.wheel(e, cx))
        .children(items.map(([key, el, fresh]) => div().id(`row-${key}`).w_full().max_w(MAX_W)
          .opacity(fresh ? this.fade() : 1).child(el))))
      .when(this.unseen && !this.follow, (el) => el.child(h_flex().flex_none().justify_center().pt(6)
        .child(div().id("jump").px(10).h(24).flex().gap(6).items_center().rounded(4).border_1().border_color(t.input).bg(t.chrome).shadow_sm()
          .text_size(ts(13)).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.jump(cx))
          .child(svg(icon("chevron-down")).size(12)).child("Jump to latest"))))
      .when(Boolean(this.error), (el) => el.child(div().px(20).py(4).text_size(ts(12.5)).text_color(t.blocked).child(this.error)))
      .child(v_flex().flex_none().px(28).pt(10).pb(14).items_center().bg(t.background).child(this.composer(t, status)));
  }
}
