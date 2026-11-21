# Brief: Mission as the repo's control pane (2026-11-21)

## Direction (the person, 2026-11-21)
Mission is Kodr's own, and Rinai is one source inside it, not the other way around. Mission works with no Rinai and
no yap: agents add and update their own todos there, and the Rinai board (and yap) plug in when installed. That's also
what makes Kodr publishable for Herdr users who have neither. Design the data so a card can come from an agent, from
Rinai, or later from another tracker.

## What it is
Mission today shows the repo's Rinai issues. It grows into the one place to run a repo from: the issues, plus what
every agent is doing and planning (each session's own task list), plus the yap board (notes, open questions and
blockers addressed to you, claims), with the controls to act on them without hunting for the right tab.

## Already exists: build on it, don't rebuild it
- `mod/kodr-mission` + `feed/kodr-mission.mjs`: Rinai board, Start, worktrees, review, PR, merge (@blocks).
- `feed/kodr-yap.mjs`: talks to the yap daemon (127.0.0.1:4170, token `~/.yap/token`): `peers` (sessions, doing lines,
  claims), `say` (reply, `--re` for a question). Drawing for yap rows: `mod/kodr-chat/yap.js`.
- `yap notes`, `yap inbox` (what sessions said to @user), `yap sessions`: the CLI shapes of the remaining data.
- yap's own ticket board (`yap`, `yap herdr board popup`): Mission links to it rather than redrawing tickets.
- `feed/kodr-feed.mjs` already rebuilds a session's task list (TaskCreate/TaskUpdate, TodoWrite) from its transcript.
  "Agents' own todos" = that list, per live session, read without opening the chat.

## Done when
1. `node feed/kodr-mission.mjs --self-check` covers the new verbs (yap board + inbox, per-session tasks) including
   yap daemon down, and passes.
2. Screenshot: Mission with agents running: each agent row shows its status, its `yap doing` line, and its task list
   progress (e.g. 3/7), expandable to the tasks; Go to focuses it.
3. Screenshot: a question addressed to @user shows in Mission with Reply; replying with `--re` takes it off the list
   (seen in a second screenshot and in `yap inbox`).
4. Screenshot: yap notes and claims for the repo, with take-down for a note.
5. Screenshots of the states: no agents, yap daemon down ("yap isn't running", start command), not a git repo,
   and the existing Issues view unchanged.
6. README and AGENTS.md describe it; `herdr-app check mod/kodr-mission` passes.

## Not doing this round
Agent-to-agent orchestration (spawn/assign from Mission), redrawing yap's tickets, editing tasks from Mission
(tasks belong to the agent), anything web.

## Status (2026-11-21, @tasks)
Built: the stack (Agents → Todos → Issues · Rinai); Kodr's own todo board (`feed/kodr-todo.mjs`), agents told at
SessionStart; Rinai optional (a dim line when it isn't there). Then: Needs you (yap asks with Reply, seen before/after) and Board · yap (notes with Take down, claims).
Not yet seen: the no-agents / no-todos / yap-down / not-a-repo states on screen.

## Decide first (UI checkpoint) — settled: the stack
Layout: tabs inside Mission (Issues | Agents | Board) vs one attention-first stack (Needs you → Agents → Issues).
Recommendation: the stack. Mission is opened to answer "what needs me", and tabs hide that. Make 2 quick variants
with impeccable, screenshot both, let the user pick, then build.

## Where it lives
`mod/kodr-mission/` (main.js, board.js + check), `feed/kodr-mission.mjs` (new verbs, reusing `feed/kodr-yap.mjs`'s
`call`), maybe a shared task-list reader pulled out of `feed/kodr-feed.mjs`. Coordinate with @blocks: Mission is their
area and their queue (HANDOFF.md: images in chat, worktree cleanup, review rounds) comes first unless the user says otherwise.
