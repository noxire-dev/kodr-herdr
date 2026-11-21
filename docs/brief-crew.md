# Brief: the crew in the chat (2026-11-21)

## Already built (don't rebuild)
- yap's crew (mirako/kumi, noxire-dev/yap; modelled on niwa.build):
  - A planner turns a goal into tickets with acceptance criteria.
  - Each ticket gets an agent in its own worktree.
  - A fresh reviewer checks each diff, up to 4 rounds, and merges pass the test gate.
  - A reporter writes the goal's `summary`: what the crew did, for the person.
- The daemon serves all of it as JSON: `GET /api/state` returns `{ goals, tickets, activity }`, and
  `POST /api/goals` with `/api/goals/:id/start` creates and starts a goal. The CLI is `yap goal <text>`, `yap go`
  and `yap status`.
- Claude Code has background sessions and Agent Teams. Claude's sub-agents report only into their parent's context;
  yap's agents are full sessions with review, a gate and a merge.

## What it is
The Claude in your chat is the commander. When a task splits into independent pieces, it hands the goal to yap's
crew (`yap goal "…"`, then `yap go`), and the chat shows that goal as one live card:
- the tickets with their round and the line each agent is on;
- what needs you;
- when it's done, the reporter's summary of what happened.

## Done when
1. `node feed/kodr-crew.mjs --self-check` passes. It covers:
   - a `yap goal` call in a transcript linked to its goal id;
   - state mapped to the card's states: planning, drafts waiting, running (round and activity), needs you,
     merged, done with a summary;
   - the daemon being down.
2. Screenshots of the chat's crew card in each state, on a fixture session: planning, drafts (with "yap go starts
   them"), running, needs you, done with summary.
3. A real run on issues-scratch: a Kodr Claude on Haiku runs `yap goal` and `yap go`, the crew merges at least
   one ticket, and the chat shows the summary (screenshot + `yap status` output).
4. Kodr's SessionStart context tells agents when and how to hand work to the crew; `hooks/kodr-hook.check.mjs`
   covers the line.
5. README (a line), docs/reference.md, AGENTS.md checks list and HANDOFF.md say it.

## Not doing this round
- A separate commander agent or a new launcher UI: the chat's Claude decides when to split.
- Changing yap. Proposed on yap's board instead: a goal remembers the session that asked, and its summary goes to
  that session's inbox (so the commander wakes up and continues).
- Drawing the crew in Mission. @tasks owns Mission; the card's data is reusable there.

## Needs you
- A crew run spends real tokens: a planner, an author and a reviewer per ticket, and a reporter. The proof run uses
  Haiku on a two-ticket goal on issues-scratch.

## Where it lives
`feed/kodr-crew.mjs` (+ `--self-check`); the chat rows come from `feed/kodr-feed.mjs` and are drawn by
`mod/kodr-chat/crew.js`; the SessionStart line is in `hooks/kodr-hook.mjs`.
