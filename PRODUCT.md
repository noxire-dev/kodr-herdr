# Product

<!-- impeccable:product-schema 1 -->

## Platform

desktop: mods for herdr-app, a GPUI (Rust) terminal workbench on Windows and macOS. The UI is written in herdr's
JavaScript mod API (`gpui-kit`, `gpui-base`), not HTML: no CSS, no browser. Text renders through GPUI with installed
system fonts.

## Users
Primary: the author, who runs several Claude Code sessions at once all day, across a handful of repos, and checks in on
each between other work. Secondary: developers who install Kodr from the public repo (noxire-dev/kodr-herdr); the UI
must make sense to them without the author's habits.

## Product Purpose
Kodr makes Claude Code sessions in herdr legible at a glance: what each Claude is doing right now, what it needs from
you, and what came of a finished turn (the answer, the files it changed, a git checkpoint, checks run from the base
commit). Success is the person knowing the state of every session without reading transcripts.

## Positioning
Claude Code's own engine and login, driven through the Agent SDK (chat-only sessions) or its real terminal, inside a
terminal workbench the person already lives in. Kodr adds what plain Claude Code and T3 Code don't: a git checkpoint
per turn, checks the agent can't edit, a review queue, Mission (a repo's agents, todos, questions) and a Browser pane
Claude drives.

## Operating Context
Long sessions, hours a day, often several chats visible across tabs and spaces. The person glances, answers a
permission or question card, steers, and moves on. Sessions run for minutes; the person is usually elsewhere while
they work and comes back to a finished turn.

## Capabilities and Constraints
- Surfaces: the chat (`mod/kodr-chat`), pane header (`kodr-pane`), sidebar Agents list (`kodr-agents`), tab bar
  (`kodr-tabs`), Mission panel (`kodr-mission`), review tab (`kodr-review`), Browser pane (`browser/`, its own repo),
  and the theme + layout in `herdr/`.
- The chat's information model (chosen by the person): the latest turn is one block in three states (working, needs
  you, done); earlier exchanges are a row each; every step and diff is behind "trace".
- herdr owns the window frame, spaces list and search; Kodr re-copies herdr's shipped sheet mods when herdr updates.
- GPUI limits: no web views, no CSS; shadows, rounded corners, opacity loops, absolute positioning, flex layout and
  SVG icons are available. Fonts must be installed on the machine.
- Dark only today; herdr themes carry the palette.

## Brand Commitments
- Fonts: IBM Plex Sans for UI and prose, JetBrains Mono (or Lilex) for code and data. The person made these binding.
- herdr's own line: no two setups look the same. Kodr is free to look like itself rather than like Zed or VS Code.

## Evidence on Hand
Real sessions on the author's machine; README screenshots in docs/screenshots/ use demo data only. No testimonials or
usage numbers exist; none may be invented.

## Product Principles
- State first: what is going on and what happened outrank how it happened.
- Readable for hours: generous size and spacing over density; nothing tiny.
- The person's attention is the scarce thing: "needs you" must be unmissable, everything else calm.
- Truthful status: no label or spinner outlives what it names.

## Accessibility & Inclusion
Long reading sessions: body text no smaller than 13px, data text no smaller than 11.5px, 4.5:1 contrast for text.
