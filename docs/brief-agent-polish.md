# Brief: chat from the agent protocol, and a browser Claude visibly drives

Two pieces, done one after the other. The browser goes first, because it needs no product decision.

## What already exists
- T3 Code drives Claude through `@anthropic-ai/claude-agent-sdk`. It spawns the user's own `claude` binary on their own login: `includePartialMessages` for streaming, `canUseTool` for approvals, and `resume`. No API key is needed.
- Live TUI plus SDK on one session at once is not supported. Two resumes write into one transcript and lose messages (code.claude.com/docs/en/sessions). A session can only change hands while it is idle.
- ACP: agentclientprotocol/claude-agent-acp, maintained, wraps the same SDK. Useful as a reference mapping; there is no reason to add a layer.
- herdr.dev mods include 7 Claude chat mods and 8 browser panes. None of them goes past what Kodr already has. Nothing to adopt.
- Policy: spawning the unmodified `claude` binary on the user's own login is the allowed lane. Kodr never touches credentials.

## Piece 1: browser Claude visibly drives
**What it is.** When Claude works on a web UI, it opens the Browser pane itself and you watch it work. A cursor moves and clicks land. The element it acts on lights up, and it can pin a labelled marker on something to point it out.

**Done when:**
- A Kodr Claude given "fix the button on localhost:3000" opens the pane without being told to. Proof: a transcript from a scratch session shows a herdr-browser call.
- Shots of the pane while an agent drives: a border and an "Claude is using this tab" bar with **Take over**; a cursor at the click point; a highlight on the clicked or typed element.
- A new `point` tool (ref + label) draws a marker that stays until the next navigation. Proof: a shot, plus a `tools.check.mjs` case.
- Browser calls show in the chat as one compact strip per turn, with the latest frame, not a row per call. Proof: a shot.
- All checks in AGENTS.md pass.

**Not doing:** recording, multi-agent tab locking.

## Piece 2: chat from the agent protocol
**What it is.** The chat runs Claude through the SDK, so text streams in word by word. Approvals, questions and plans come as events rather than being read off the screen. That removes the whole class of bugs from typing into and scraping the TUI: drafts, pasted text, panels.

**Shape (decided 2026-12-05: chat-only, T3 style).** A Kodr session is a chat that runs Claude through the SDK. There is no live TUI behind it. **Open in terminal** is a one-way exit: it ends the SDK process once Claude is idle and runs `claude --resume <id>` in a new terminal. That session is then a plain terminal, and the chat closes. Hooks, checkpoints and checks still run, because the SDK spawns the real `claude` with Kodr's `--settings`.

**Spike result (2026-12-05, Claude Code 2.1.337, Haiku):** stream-json works. One turn took 7 s. Kodr's hooks ran (9 hook events, so checkpoints and checks keep working). `system/init` lists skills (145), slash commands (183) and plugins, unslop included, so the `/` and `$` menus can come from it instead of `feed/kodr-complete.mjs`. 17 `content_block_delta` events streamed for a short reply.

**Bridge.** A herdr mod only has one-shot `exec` and `watchFolder`; it can't hold a process's stdin. So `feed/kodr-agent.mjs serve <t>` runs detached, holds the SDK `query()` with streaming input, and appends events to `~/.kodr-herdr/t/<t>/events.jsonl`. The chat watches that folder. Input (message, approval, interrupt, mode) goes through `kodr-agent.mjs send <t> <json>` into an inbox the daemon watches. This needs the `@anthropic-ai/claude-agent-sdk` dependency, which is Kodr's first npm dependency.

**Original spike plan (done):** run `claude -p --input-format stream-json --output-format stream-json --include-partial-messages --resume` in a scratch repo. Measure the handoff time and check that skills, plugins and slash commands behave the same.

**Done when:**
- Streaming text in the chat. Proof: three shots taken 300 ms apart, each showing more of the reply.
- A permission card answered in the chat comes from `canUseTool`, not hooks plus keys. Proof: a feed self-check case.
- Open in terminal resumes the same session with every message. Proof: a shot of the terminal showing the last chat turn.
- Draft adoption, pasted-content unwrapping and the panel strip are deleted from the code, not just unused.

**Not doing:** Codex or other agents, a web app.

## Needs you
- Nothing right now. Chat-only was decided on 2026-12-05.
