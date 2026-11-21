# Handoff (2026-11-21)

Kodr = Windows-first shepherdr-style chat + review on herdr-app. Local repo only (no remote yet).

## Done
- YAP plug (`e1e36dd`): `feed/kodr-feed.mjs` turns YAP hook context into `kind:"yap"` rows (say / question / blocker / board note),
  Claude's `yap say` calls into "Told @x" rows, wake prompts into "Woken by @x" notes. `feed/kodr-yap.mjs` talks to the daemon
  (127.0.0.1:4170, token `~/.yap/token`): `peers` for the strip, `say` for Reply. Drawing in `mod/kodr-chat/yap.js`.
  Seen working on a real kumi session (scratch `t/tyap`); Send itself not exercised against a live peer.
- `bin/install.mjs --global | --local` (`758529d`): moves Kodr's hooks into/out of `~/.claude/settings.json` (backup first).
  Run by the user (2026-11-21): the hooks are global now.

- Fork from a message: hover a user message, "Fork from here" -> `feed/kodr-fork.mjs` copies the transcript up to it under a new id, `claude --resume` in a new tab, the message waits in that chat's box. Toggle in the Ctrl+Shift+M menu (`kodr.chat.fork`, command `kodr-chat.fork-toggle`).

- Desktop notifications: `mod/kodr-pane/attention.js` (check: `node mod/kodr-pane/attention.check.mjs`) spots agents turning
  blocked, or working -> done; kodr-pane runs `feed/kodr-notify.ps1`, a Windows toast under Herdr's app id, skipped when Herdr
  is the front window. Needed because Herdr's own toast skips the focused tab even with its window behind another app.
  Toggle: Ctrl+Shift+M menu "Desktop notifications" (`kodr.notify.desktop`, command `kodr-chat.notify-toggle`). Windows only.
  Seen live for done and blocked; a click relaunching herdr-app.exe hands off to the running one (exits), focus-on-click unproven.

- Past sessions (Ctrl+Shift+H, `mod.open:kodr-sessions`): `feed/kodr-sessions.mjs` (+ `--self-check`) lists every
  `~/.claude/projects/*/<id>.jsonl` from its head and tail only (files reach 270 MB); `mod/kodr-sessions` is the popup: shown
  space's folder first, filter, Enter resumes with config.launch + `--resume` in the folder's space (or a new space), an open one
  goes to its tab, a gone folder can't be picked, one written in the last 2 minutes warns it may be open elsewhere.

- Mission control: a panel in the kodr layout's side stack (`panel-body` > `mission`), Shepherdr-style, opened by the Mission
  button in `mod/kodr-tabs` (herdr's `tabs` copied + that button; re-copy when herdr updates `tabs`) or Ctrl+Shift+G
  (`kodr-pane.mission`). `mod/kodr-mission`: the Rinai board of the shown space's repo, grouped Blocked/Ongoing/In review/Todo
  (Future, Done folded), filter + chips (All, Cycle, Waiting on you, Mine); a card opens in the panel with Start / Go to, Move,
  the brief. Repo folder = first pane's live cwd in the space (`board.js` folderOf; space.folder and terminal cwd are where
  things started). Check: `node mod/kodr-mission/board.check.mjs`. Data `feed/kodr-mission.mjs` (`gh rinai api GET /board`).
  Start = claim, then the card's worktree (`rinai/<N>-<title>` off origin/HEAD, at `<worktrees.directory>/<repo>/<slug>` like
  Herdr's New worktree; reused if it exists), then `space.new` there (unnamed, so it nests under the repo's space) with a Claude
  told to run `gh rinai brief N`, labelled `rinai.issue=owner/repo#N` for the card's live status. The card shows its worktree
  with Open / Remove (`git worktree remove`, refuses uncommitted changes, keeps the branch; disabled while its Claude runs or
  you're in it). A new folder makes Claude ask to trust it: the agent shows blocked until answered (deliberately not pre-trusted).
  Not exercised: Start's claim and Move against the real board (they write to GitHub). Worktree make/reuse/remove, Open, and
  space.new + label + task were run (scratch repo, and #246 locally with no claim).

- Chat polish from Deft (zen-agent/DESIGN.md): Copy on code blocks (`mod/kodr-chat/blocks.js` splits a reply at its fences,
  check `blocks.check.mjs`), Copy beside Quote, Copy on an open tool's command, a soft shadow on user message/composer/permission
  card, composer border in the accent while typing, Deft's block caret on Working, multi-line commands cut to their first line.
  Seen in screenshots; the Copy click itself (clipboard write) not exercised: no way to click from the agent.
- Calmer arrival: Copy/Quote moved from a hover overlay (it covered the text) to the turn's end line (seen live). New rows
  fade in over 220ms, driven by the view (`fade()`), not GPUI's `transition`: with `transition` an arrived reply stayed at
  opacity 0. Scrolled up (wheel `away` > 0) the chat stops following and shows Jump to latest; sending follows again.
  NOT SEEN: the self-driven fade and Jump to latest (the person was using the window; no wheel from the agent).

- Review before merge (Shepherdr's reviewer, templates/reviewer.md, adapted): a mission card with a worktree has Review.
  `feed/kodr-mission.mjs review <wt> N` spawns itself detached (`review-run`), which runs `claude -p --json-schema` read-only
  (dontAsk + Read/Grep/Glob/git diff|log|show|status/gh rinai brief; HC_TERMINAL_ID dropped so Kodr's hooks skip it) and writes
  `<worktree git dir>/kodr-review.json`; `worktrees` reports it per checkout (running / done / error, stale when HEAD moved,
  a dead pid = stopped). Card: Review, Reviewing… (pulse, elapsed), N to fix / Clean (· M minor), findings with level, file:line,
  what, fix; Send to its Claude (hc send the blockers+majors); Review again. Board row: "review: N to fix" etc.
  Seen: planted off-by-one → blocker on the right line (Haiku, 16s); clean branch → only a minor (data, not screenshotted);
  #246 in mirako/issues with a demo commit → Running, 3 to fix, stale screenshots (demo worktree and branch deleted after).
  Not exercised: Send to its Claude (no live card agent), the Clean card on screen, the board row while running.
  `kodr-mission.open-<N>` / `kodr-mission.board` commands added (scripts and agents can open a card).

- Chat missed updates the terminal showed: Claude's thinking blocks (the terminal shows them; progress notes often land
  there, not as text) were dropped by the feed. Now `kind:"thinking"` rows, drawn inside tool groups as one muted line
  (click: full text); the latest stays out of a fold while Claude works. Seen live on the cv chat.
- Chat lost history after screenshots: a tool's image is MBs of base64 and the 4 MB tail held ~16 rows. Tail now 32 MB, and
  long `"data"` strings in big tool_result lines are blanked before parsing (`blankData`, a scan; a regex overflowed).
  This session: 366 rows in 0.13s. Both have self-check cases.

- Merge (user chose push + PR, 2026-11-21): `mergeStep(review, pr, head)` in mod/kodr-mission/board.js (shared by card and
  feed) gates it: review → empty → open → push → merge → merged. Feed: `pr <wt> N TITLE` (git push -u, reuse an open PR for
  the branch or `gh pr create` with "Closes #N" + the review summary; <git dir>/kodr-pr.json) and `merge <wt>`
  (`gh pr merge --squash --match-head-commit HEAD`). Card: Open PR / Push to PR / Squash and merge / Merged + Move to Done.
  Seen: gate refusals, push to a bare origin, the non-GitHub error, "empty" on a branch with no commits, board row
  "reviewed clean". Run for real on noxire-dev/issues-scratch (the person's test repo): issue #42, Haiku review clean
  against its brief, `pr` opened PR #43 (Closes #42 + review summary), `merge` refused after a new local commit, then
  squash-merged #43 and GitHub closed #42. Test branch deleted. The merge box's four states were shot later (#49 / PR #50,
  5699a4c fixed its overflowing buttons and Start on a merged card).

- Terminal and chat showed different sessions: a Claude a tool starts inside a Kodr terminal (`claude -p`, an agent's
  "scratch run on Haiku", our own reviewer before HC_TERMINAL_ID was dropped) inherits HC_TERMINAL_ID, and its SessionStart
  hook took the terminal over. The hook now exits for CLAUDE_CODE_ENTRYPOINT=sdk* (interactive is `cli`); check
  `hooks/kodr-hook.check.mjs`. t1s and t1t were repointed by hand. The feed also reads the terminal screen now
  (`readScreen`: mode + `live` {spin, now}) for the chat's coming live line.

- Chat as turns (user picked "Turn summary", T3-style): `mod/kodr-chat/turns.js` groups rows (check `turns.check.mjs`);
  main.js `turnView` / `work` / `liveBlock` / `filesCard`; user message is a right-hand bubble. Live block = feed's
  `live` (terminal spinner + current block). Seen live on the cv session (working and done turns).
  Deft pass done: render() overrides the theme's border with `selected` (the theme's border is darker than the page)
  and adds `surface` = raised for your message and the composer; composer grows 2→10 lines, accent Send, mono model;
  thread line height 20px (a bare number is a multiplier: line_height(21) blew the view up); code blocks get my(6);
  paths outside the repo show under ~. Not done: inset button edges (GPUI has preset shadows only).
  Don't open temp tabs on the person's screen to screenshot: they typed into one that was then closed.

- Mission control, data side (brief docs/brief-mission-control.md, done-when 1): `node feed/kodr-yap.mjs control <cwd>` gives
  agents (doing line, terminal, task list + done count from `lib/tasks.mjs`), asks waiting on @user (live sessions'
  unanswered questions/blockers; answer with the existing `say <cwd> @x <text> --re <id>`), notes, claims;
  `unnote <cwd> <id>` takes a note down; `{down:true}` when yap isn't running. Self-checks: `node lib/tasks.mjs`,
  `node feed/kodr-yap.mjs --self-check` (fake daemon + none). Seen live on this repo. Also fixed: kodr-yap sent `.` as cwd
  (the daemon resolved it in its own folder) and `process.exit` after fetch crashed on Windows (libuv UV_HANDLE_CLOSING).
  Not done: the UI (stack vs tabs is the user's call; mod/kodr-mission is @1b712ced's claim), and kodr-feed.mjs still has its
  own copy of the task rules (switch it to lib/tasks.mjs when its claim ends). yap replies from Kodr read "the user, through
  Kodr (unverified)" (via:'Kodr', todo T4): yap only trusts relay-paired devices as @user.

- Images in chat (bc252a0): a tool result's images (Read of a PNG, Deft screenshots) are kept in herdr's
  `data/kodr-chat/img/` (megabyte ones via `blankData`'s keep(), sniffed by magic bytes) and drawn under the turn line
  with the call that made them. Fixture `~/.kodr-herdr/t/timg` (Reads g-helper's screenshot). Self-check case in the feed.
- Find in chat (60b59bc): Ctrl+F (root `track_focus`; reaches it from the message box or the find box), `mod/kodr-chat/find.js`
  (hits per row, markMarkdown after Herdr Zoo; cases in `blocks.check.mjs`). Scripts: `kodr-chat.find:<terminal>:<query>`.
  Seen: 6 of 6, 2 of 6 scrolled up to the hit, a tool-row hit opening its turn, No matches. Ctrl+F itself not pressed (no
  keys from the agent); clicking the thread does not focus the chat, so Ctrl+F needs the message box focused first.
- Ctrl+Shift+M menu: "Notifications in <space>" All / Needs me / Off (a9d259d), `kodr.notify.spaces`; kodr-pane filters
  its toasts by it (`allowed` in attention.js, cases in attention.check.mjs).
- Shepherdr gaps 3-9 (feed/kodr-mission.mjs, mod/kodr-mission/main.js, Stop hook + lib/store `roundDue`): repo settings in
  `~/.kodr-herdr/repos.json` (gear / `kodr-mission.settings`): setup, accept, rounds (3), autoMerge (off by default).
  Run on issues-scratch: #47 auto-merged as PR #48, worktree + branch removed (local and origin), accept pulled main.
  #44's first try (PR #46) left the folder behind: the detached reviewer's cwd was the worktree (Windows lock). Fixed:
  it spawns from home, and a worktree git already unregistered counts as removed. #45 planted off-by-one: round 1
  blocker, Send, Haiku fixed + committed, the Stop hook started round 2 by itself, clean; auto-merge off, so no PR.
  Card states shot: setup running/failed, rounds 1 / sent / 2, progress 3/5 tasks (fixture transcript: Haiku had no
  TaskCreate), accept done/failed, settings on/off. Not seen: accept running (it took 1s), Start → setup → Claude in one
  click. The "Kept" line was seen (#49 merged with an untracked file in its worktree).

- Agents list with stages (user's idea, 2026-11-21, d4c4635): `mod/kodr-agents` = herdr's `agents` mod copied, plus a
  second line per agent: in-progress task (activeForm) else `yap doing`, and done/total tasks. Feed `feed/kodr-stages.mjs`
  (polled every 4s, one run for all agents, ~0.1s). The kodr layout's agents block points at it. Seen live: working rows
  with yap doing lines; 2/5 with a task in progress (fixture on t1t, restored). Not seen: a blocked or done row with a
  stage. Re-copy herdr's `agents` when herdr updates it (Kodr parts marked "Kodr:").

- Mission as Kodr's own (user, 2026-11-21): one stack, Agents (status, stage, n/m; click goes) -> Todos -> Issues · Rinai.
  Todos = `feed/kodr-todo.mjs` (+ `--self-check`, incl. 4 parallel writers): a per-repo board in ~/.kodr-herdr/boards/,
  keyed by main checkout, no git/GitHub needed; agents learn the commands from the SessionStart hook's context. A todo is
  tied to the agent that `start`ed it (not the one that added it). Mod: + add box, todo card (Go to it / Start a Claude on
  it, Move, Delete asks once, notes), `kodr-mission.todo-<N>` / `add-todo`. Rinai failing is a dim line, not the panel.
  Seen: stack with real todos (2 blocked, 1 ongoing, 2 todo), Rinai "not connected", a todo card. NOT exercised: Start a
  Claude on it (opens a real agent), the add box on screen, Delete's confirm (no clicks from the agent), empty states.
  Then (same day): Needs you (yap questions/blockers to @user, Reply = say --re; seen before/after with a real test
  question, the answer reached the asker) and Board · yap (notes with Take down asking once, claims; "yap isn't
  running" when down). Done todos fold by default. Not seen on screen: yap down, no agents, empty todos.

- The crew in the chat (ca26371, brief docs/brief-crew.md): when the chat's Claude runs `yap goal`, the goal is a live card
  after that turn (feed/kodr-crew.mjs reads yap's /api/state; mod/kodr-chat/crew.js draws it). Agents hear about the
  crew at SessionStart when yap is installed. Fixture states shot: planning, drafts, running, needs you, done, failed,
  yap down (tcrewa/b/c, crew-state.json stands in for the daemon). Real run: a Haiku Kodr Claude in the issues-scratch
  clone handed "docs/crew.md" to the crew; goal 6 planned, t10 worked, reviewed, merged in round 1 (26343a3, local only),
  report shown in the chat. It also ran `yap go --help`, which started an old draft t11 (goal 7, escalated, harmless):
  filed on yap's board (#53). Proposed to yap (#52): the goal's report goes to the session that asked, so it wakes.

- Published (3978bec): github.com/noxire-dev/kodr-herdr, public, one squashed commit from `bin/publish.mjs`
  (working notes left out, noreply author). README has demo screenshots (docs/screenshots/, sidebar cropped).
  To publish again: `node bin/publish.mjs "<message>" --push` (a new commit on the public history).

## Next
Gaps against shepherdr 1-9 are done (2026-11-21). Agreed order (the person, 2026-11-21):
1. ~~Fix: a plain shell pane offers Terminal | Chat and opens an empty chat~~ done: Kodr's SessionEnd hook marks session.json
   ended, and kodr-pane offers the switch only while herdr has a live status and the session isn't ended (`canChat`).
2. ~~Publish pass~~ done up to the person's part (12eeadb): README for Herdr users, docs/reference.md, MIT LICENSE,
   `install --uninstall`, Preview without Deft. Left for the person (NEEDS-YOU.md): the repo, what history goes public,
   the license, a Mac run. Was:
   Mission working without Rinai, macOS tried or the README says Windows-first. Then a GitHub repo (the person creates it).
3. Mission control, with Rinai as one source inside Mission (agents add their own todos): see the brief's Direction.
Then: Mission as the repo's control pane (yap board, agents' task lists, questions to @user with Reply), brief in
`docs/brief-mission-control.md` from @kodr-chat-main; starts with the user picking stack vs tabs.
Out of scope by AGENTS.md: assistant/tasks-from-chat, autopilot, automations, voice, web/phone app, secrets, artifacts.
Open work lives on Kodr's own todo board: `node feed/kodr-todo.mjs list` (Mission shows it).
2. Parked from Herdr Zoo: live sub-agent cards, queued rows (Send now / Cancel), in-chat search.
Parked from Herdr Zoo: live sub-agent cards, queued rows (Send now / Cancel), in-chat search.
Skipped on purpose: usage meter, Herdr Zoo.

## Files that matter
`feed/kodr-feed.mjs` (+ `--self-check`), `feed/kodr-yap.mjs`, `mod/kodr-chat/{main,cards,yap}.js`, `mod/kodr-pane/main.js`,
`mod/kodr-review/main.js`, `hooks/kodr-hook.mjs`, `bin/install.mjs`. Install: `node bin/install.mjs`; check a mod with
`herdr-app check mod/<name>`; screenshot with `herdr-app shot x.png`.

## Gotcha
The chat view's methods share `this` with its state: a state field named like a method (`reply`) breaks render with "not a function".

## Leftovers
Test dirs `~/.kodr-herdr/t/{tgallery,tgallery2,tempty,t1f,tyap,tfork}`, tabs "yap demo", "fork test", "fork Z", and the forked `77c71621-…jsonl` in pg-a's project folder can go.

## Worth borrowing from Herdr Zoo (github.com/mysteriousHerb/herdr-zoo, mods/claude-chat/main.js)
- Fork from any message: `fork`/`cutCopy` truncate the jsonl under a new session id; whole-session fork via `--resume --fork-session`.
- Live sub-agent cards per Task call (`readSubs`, reads `subagents/*.jsonl`).
- Queued rows with Send now / Cancel, reconciled from the transcript's `queue-operation` lines (`queueOp`, `requeue`).
- In-chat search (`findBar`, `markMarkdown`). Context fill from usage incl. `compactMetadata.postTokens` (`ingest`).
