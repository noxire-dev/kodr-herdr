# Kodr

A workbench for Claude Code in Herdr. Every Claude keeps its real terminal, and a **Terminal | Chat** switch in
the pane header flips the same session to a structured chat. The latest turn is one block that says what Claude is doing
right now, or, once it's over, what came of it: a headline, the files it changed, the turn's git checkpoint and check
results. Earlier turns are a row each. A side panel, **Mission**, shows the repo you're in: its agents, a todo board the agents
keep themselves, questions they asked you, and the Rinai issues when Rinai is installed. Dark graphite, laid out like an
air-traffic strip board: every session is a strip whose coloured holder end says its state.

![Kodr](preview.png)

## What you see

Herdr 0.1.19's sheet layout (`main`), with Kodr's parts swapped in. Tab, pane header and program are one rounded
sheet on a darker `#111317` frame; no status row (agent counts sit in the Agents heading).

- **Sidebar, 268px**, folds to a rail: herdr's `sheet-side` search row, Spaces and footer, with **Agents**
  (`kodr-agents`) in between. It is sheet-side's agents list plus chat-only sessions and a second line under each
  agent: the task its Claude has in progress, else its `yap doing` line, with "2/5" for its task list. Each agent is a
  strip: a 24px holder end (solid amber with a breathing dot while working, solid red "!" when it needs you, a blue tint
  once done, grey when idle), then its name, age and stage. A row waiting on you says "Needs you" in red and what it wants instead of
  its stage ("Run npm install", "Edit login.ts", "Answer: Which port?").
- **Tab bar, 46px** (`kodr-tabs`): sheet-tabs (the active tab joins the sheet) plus **Mission** and **Browser**
  buttons before the window buttons.
- **Panes**: a 32px header (`kodr-pane`, always shown) colored like the program when it paints its own background:
  the program's icon and name, a **Terminal | Chat** switch on Kodr terminals (or **Open in terminal** on a chat),
  the folder and branch, then the state as a mono stamp (WORKING on solid amber with a breathing dot, NEEDS YOU on solid red,
  DONE on a blue tint). Split, zoom and close show on hover.
- **Side panel**, 420px, hidden until asked for: shipped `files`, `changes` and **Mission** (`kodr-mission`).
- **The chat** (`kodr-chat`) is a centered column 960px at most, built around **Now**: the latest message and what
  Claude is doing about it.
  - Every turn is a strip: a 92px holder end in the state's colour carrying the stamp in mono (state word, T#, time,
    elapsed, and "no step 2m" when a working turn has gone a minute without a new step); the colour is only as tall
    as the stamp, the strip's words on `#232831` beside it, 6px corners. Solid holders mean something is
    happening or waiting on you; a finished strip's holder is a tint.
  - Earlier exchanges sit at the top as 36px strips: the holder (T1 and its time, a blue tint, red if a step failed),
    what you asked (muted), what came of it (the answer's first sentence), files changed, a chevron. A click opens the
    full flight log below the strip.
  - The Now strip holds your latest message (three lines, the rest on a click) and what Claude is doing about it.
    WORKING: a solid `#e8a33d` holder with a breathing dot, a 24px line with the verb in amber and its object in a mono chip
    ("Running `npm test`"), Claude's latest narration, then the latest steps that fit on one mono line (✓ read login.ts
    ✓ edit routes.ts +3 −1) ending in **trace ›**. NEEDS YOU: a solid `#e5534b` holder, "Can Claude run this?" and the
    card. DONE: a blue-tinted holder, the answer's first sentence as a 24px headline, the rest at 14.5px, the changed
    files (path, a 70px green/red bar, +/−), and a footer: checks, checkpoint, trace ›, Copy, Review →.
  - The flight log, behind **trace ›** and in an opened earlier exchange:
  - Each message you send opens an entry: "T3" and its time in a 68px mono gutter, then a `›` in the accent and
    your text at 15px, weight 500.
  - Claude's steps hang on a rail (a 1px line) under it, one 26px mono row each: a dot for its state (dim done,
    pulsing `#e8a33d` running, `#e5534b` failed or waiting on you, hollow for thinking and the turn's log line),
    the verb (read, edit, run, grep…), the object, and what came of it (+3 −1, failed). An edit shows its diff under
    its row. The first row is the turn's log line ("Worked for 44s · 4 tool calls"); it folds the steps when the turn ends.
  - The answer is prose at 14.5px, 720px wide at most. A line of nothing but local image links
    (`![caption](C:/shots/done.png)`) is drawn as a row of 160px thumbnails with captions; a click opens the image.
    Kodr's SessionStart note tells Claude it can show screenshots of visible work this way. A streaming reply ends on a blinking block caret.
  - Each turn closes on a receipt: one bordered mono strip of segments, time · calls · files +/− (opens the list) ·
    checkpoint · checks · Review →, with copy and quote on hover.
  - The message box is the next strip: a grey holder with `›` and the number your message will get (blue while you
    type), the text beside it, then a row of small bordered mono
    tokens (@ / $, the permission mode, queue|steer while Claude works, ⋯, the model, stop, send). Their menus float
    over the thread, pinned to the top of the box, and move nothing.
- **Mission** (13px type, 42px header "Mission · <repo>" with a refresh icon) runs top to bottom:
  - a filter field;
  - **Needs you** (questions agents asked you, each with Reply);
  - **Agents** (status dot, stage, tasks done/total);
  - **Todos**, grouped Blocked (`#e5534b` label), Ongoing (`#e8a33d`), Todo, then Done folded, each row "T3 · title ·
    age" with its latest note under it;
  - **Issues · Rinai**;
  - **Board · yap** (notes and claims).

  The footer says "5 todos".
- Theme `kodr-zed` (Flight Strips). `#16191e` background, `#232831` strip stock, `#dfe3ea` text, `#a3acba` muted,
  `#8b95a5` dim, `#4f8ff7` accent and done, `#e8a33d` working, `#e5534b` needs you, `#262c35` hover, `#2c3542` selected.

## How it behaves

- **Agent status everywhere** uses one set of colors: working `#e8a33d`, blocked `#e5534b` ("Needs you"), done
  `#4f8ff7`, idle `#6b7482` (a ring). Blocked rises to the top of the Agents list.
- **Terminal | Chat** shows only while a Claude runs in the pane.
  - Chat splits a chat pane beside the terminal, zooms it and focuses it; the terminal keeps its pane, so the agent
    stays in Herdr's Agents list. Terminal (or the chat's ×) closes the chat.
  - `Ctrl+Shift+J` does the same for the focused pane.
- **In the chat**:
  - Enter sends, or steers or queues while Claude works, as the composer's Queue | Steer switch says; Ctrl+Enter
    does the other.
  - Permission asks, questions and plans are cards; answering in the chat or in the terminal both count.
  - Scrolled up, the chat stays put and offers Jump to latest.
  - Ctrl+F finds in the chat ("2 of 5").
  - `Ctrl+Shift+M` opens the permission mode menu; the composer's ⋯ token holds the chat options, including this space's notifications
    (All / Needs me / Off).
  - A goal the chat's Claude hands to yap's crew (`yap goal`) becomes a live card with its tickets and, at the
    end, the crew's report.
- **Mission** opens with the tab bar's Mission button or `Ctrl+Shift+G` (it shows the panel's `mission` child).
  - A todo opens in the panel with Start (a Claude in a new tab, told to work it), Move and Delete.
  - With Rinai, a card can start an agent in its own worktree, run a read-only review, send findings back (review
    rounds), open the PR and squash-merge it.
- **Other keys** (bound under `layout:kodr` only where free):
  - `Ctrl+Shift+R`: the review queue for this session.
  - `Ctrl+Shift+H`: past sessions to resume.
  - `Ctrl+Shift+U`: Preview, the dev servers in your terminals.
  - `Ctrl+Shift+I`: a Browser pane beside the focused pane.
- New chat rows fade in over 220ms. Running items pulse their dot's opacity on a 1.2s loop.

## Built from

- **Layout `kodr`** (cloned from `main` 0.1.19 by swapping in `kodr-agents`, `kodr-tabs`, `kodr-pane` and a `mission`
  child in the panel stack; `link_handlers: ["herdr-browser"]`, theme `kodr-zed`).
- **Kodr's mods**:
  - `kodr-tabs` and `kodr-agents` are copies of the shipped `sheet-tabs` and `sheet-side` (its agents list) with
    small additions (marked "Kodr:").
  - `kodr-pane` is the pane header, with props `{pane, terminal}`.
  - `kodr-chat` is the chat, with props `{terminal}`, opened through `pane.split {mod}`.
  - `kodr-mission` is the side panel.
  - `kodr-review`, `kodr-preview` and `kodr-sessions` are overlays and a tab.
  - `herdr-browser` is a pane (`pane.split {mod}`, props `{url, key}`) and the layout's `link_handlers` entry for
    localhost links. It starts a headless Edge/Chrome on CDP port 9333 and talks to it over `websocket`; each pane
    is one Chromium window, its tabs the window's pages.
- **Shipped mods used**: `sheet-side`, `files`, `changes`, and `agents` for its sort menu.
- **`herdr` functions**: `panes`, `terminals`, `agents`, `spaces`, `props`, `theme`, `exec`, `hc`, `run`,
  `readTextFile`, `notify`, `nextCommand`, `shared` / `setShared`, `image`.
- **Commands it runs**: `pane.split`, `pane.zoom`, `pane.focus`, `pane.close`, `terminal.keep`, `agent.focus`,
  `tab.new`, `space.new`, `space.select`, `layout.select`, `mod.open`.
- **Programs**: every data source is a Node script (`feed/*.mjs`) from github.com/noxire-dev/kodr-herdr, found
  through `~/.kodr-herdr/config.json`. Kodr's Claude Code hooks (`hooks/kodr-hook.mjs`) record each session,
  checkpoint each turn and run the checks. The mods also run `hc`, `git`, `gh` (Mission with Rinai), `claude` and
  `herdr-app`. On Windows they run `powershell` for notifications.
- **Art**: Lucide-style 24px stroke SVGs, 1.5 stroke, in each mod folder.

## Watch out

- **The mods need Kodr's Node side.** Copying this folder gives you the layout and its mods, but the chat,
  Mission, the agents' stage lines and Preview read their data from Kodr's scripts. Clone
  github.com/noxire-dev/kodr-herdr and run `node bin/install.mjs` (it also installs these files). Without it,
  Mission and the Chat switch say "Kodr's tools aren't installed".
- **Hooks.** The switch shows for any running Claude, but permission cards, checkpoints and checks need Kodr's
  hooks. The hooks load only in sessions started as **Claude (Kodr)** or **Claude (Kodr) terminal**, unless you
  install with `--global`.
- **Re-copy on Herdr updates.** `kodr-tabs` and `kodr-agents` are copies of shipped mods: re-copy them when Herdr
  updates `sheet-tabs` or `sheet-side`, then reapply the "Kodr:" parts.
- **Don't name a mod's state field after a method.** The chat view's state shares `this` with its methods, so a field
  named like one (`reply`) breaks render with "not a function".
- **Line height** in GPUI is a multiplier when given a bare number: use px (20px in the thread).
- **Transitions.** Drive row fade-ins from the view, not GPUI's `transition`: with `transition`, a new row stayed at
  opacity 0.
- **Platforms.** Built on Windows; macOS is untested. Desktop notifications are Windows-only. Mission's review,
  PR and merge need `gh` with gh-rinai; the crew needs yap.

## Done when

1. `herdr-app check mods/<name>` passes for each of the eight `kodr-*` mods, and `layout.switch {"name": "kodr"}`
   shows the sidebar, tab bar with Mission, pane headers and status bar as in the preview.
2. **Claude (Kodr)** from `+` opens a chat tab whose reply streams in, listed under Agents. In a pane running
   Claude (Kodr) terminal, the header shows Terminal | Chat. Chat opens the chat zoomed with the session's
   turns. Terminal closes it, and the agent stays in the Agents list throughout.
3. A turn that edits files ends with a changed-files card showing a checkpoint sha. With `.kodr/checks.json` in the
   repo, the card shows "checks pass" or "checks fail".
4. `Ctrl+Shift+G` opens Mission on the space's repo. `node feed/kodr-todo.mjs add "x"` run there shows up under
   Todos within 5s.
5. A pane whose Claude has exited back to the shell no longer offers Terminal | Chat.
