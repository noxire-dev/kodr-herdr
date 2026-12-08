---
version: 1
slug: "mod-kodr-chat-main-js"
primary_target: "mod/kodr-chat/main.js"
related_targets: ["mod/kodr-agents/main.js","mod/kodr-tabs/main.js","mod/kodr-pane/main.js","mod/kodr-mission/main.js","herdr/themes/kodr-zed.json"]
---

# Kodr workbench (chat, sidebar agents, tabs, pane header, Mission, theme)

Mode: Operate. Audience: the author running several Claude sessions all day; public installers second.
Job: know each session's state at a glance; answer what needs you; read what a turn produced.

## Direction contract

THESIS: Every Claude session is a flight strip in a coloured holder. The sidebar is the strip board; the chat is the
current strip pulled into the bay. Refuses the chat-transcript default (a scroll of bubbles and tool cards).

OWN-WORLD: Graphite ground #16191e, strip stock #232831, ink #dfe3ea. Holder ends carry state and nothing else
decorates: amber #e8a33d working, red #e5534b needs you, blue #4f8ff7 done, grey idle. A holder end is a solid
block (not a hairline) holding the strip's stamp: T#, time, elapsed in mono. Strips have 4px corners, no shadows.

STORY: The person sees which strip is lit, reads its one big line (what Claude is doing, or what came of it),
answers if red, and moves on. Steps and diffs stay behind trace.

FIRST VIEWPORT: Chat pane: earlier exchanges as thin strip rows at top; the current turn as one wide strip with
a thick holder end, the state word and stamp inside the holder, the 24px line, reason, then a steps line ending
in trace ›. Prompt docked below. Sidebar: agents as strips grouped by state, red first.

FORM: Flight Strips, the pick (option 2 of 3 on the ordered list). seed:9990212b489f8b24

Signature interaction: a strip's holder changes colour in place when state changes (working → needs you → done);
the live holder's stamp ticks elapsed time. Motion: the working holder breathes (opacity loop), nothing else moves.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
