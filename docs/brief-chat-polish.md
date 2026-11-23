# Chat polish: review findings (2026-11-22)

An independent reviewer read screenshots of every chat fixture: tempty, tdemo, tgallery, tgallery2, timg, tfork, tyap,
tcrewa, tcrewd, the / $ @ menus, hovers and find. Take them with `herdr-app do pane.split '{"direction":"right","mod":"kodr-chat","props":{"terminal":"<fixture>"}}'`
in a scratch tab, plus `kodr-chat.compose:<t>:<text>`, `kodr-chat.hovers` and `kodr-chat.find:<t>:<q>`.

Done when each item below is fixed, or rejected with a reason, and each fixed view is seen in a screenshot.

Status (2026-11-23, commits 723bb6f and the one after): fixed and seen in screenshots: 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14,
15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25. 8: tfork's image renders in today's shots (no fix needed). 6: rejected for now,
the gap before punctuation after a code span is herdr's TextView (gpui-base), not Kodr's markdown: an upstream report.

Worst first. [state] = wrong or misleading state, [layout] = layout bug, [polish] = visual.

1. [state] The last reply is hidden inside "Worked" when the turn has no end row (tcrewa, tcrewd).
   - Cause: turns.js:20 promotes the last text to `answer` only when `t.end` exists.
   - Fix: also promote it when the turn isn't the live one; pass `live` from `rows()` (main.js ~928).
2. [polish] Dim text is about 2.7:1 (#61657f on #222431). That covers "Worked for…", footers, crew notes, "Told @…",
   "or answer in the terminal" and the empty hint.
   - Fix: a text-dim at 4.5:1; keep the current value for icons and hairlines.
3. [state] Find counts rows, not matches. "6 of 6" with about 4 visible marks, all three in the answer drawn as
   current, and hits inside the folded "Worked" line not shown.
   - Cause: find.js hits() returns row indexes; markIn() (main.js ~584) colours the whole row.
   - Fix: count matches, mark one as current, tint a fold that holds hits.
4. [state] "Needs you" in three colours.
   - Red tool line and permission card; blue question and plan borders.
   - The yap "Crew needs you" card is blue (yap.js, urgent → t.accent), the crew chip red.
   - Fix: one attention colour everywhere.
5. [polish] Blue means four things: done ("checks pass", "merged" are t.done = blue), draft (accent), send, and card
   borders.
   - Fix: done green or neutral with a check. crew.js COLOR, main.js ~801.
6. [layout] Inline code leaves a space before punctuation: "Bash ( sed , python)", "07b68d4 , and".
   - This is the code-span margin in herdr's TextView (gpui-base), so it may be upstream.
7. [state] tfork: "Interrupted" sits after the steer message, so it reads as if the steer was interrupted.
   - Fix: place it directly after the turn it ended (turns.js aside ordering).
8. [layout] tfork: the image attached to the user bubble renders as an empty 96px slot.
   - main.js ~666 sets `h(96).max_w(240)`, with no width and no fallback.
   - Fix: an explicit size, and an "image unavailable" chip when the file is missing. The cause is a guess.
9. [polish] Ask cards repeat their header:
   - "Edit src/math.js" → "Allow Edit?" → "src/math.js"
   - "Question <question in mono>" → the same question
   - "Plan ready for review" → "Claude's plan"

   main.js ~749 renders the object mono for every tool.
   - Fix: hide the object while a card is open; mono only for paths and commands.
10. [polish] Footers read like debug output: "44.0s" repeats "Worked for 44s", plus a raw sha "3f2a9c1". timg puts
    "1.5s · Copy · Quote" under every one-line reply.
    - Fix (main.js ~802): drop the time when the header shows it, hide the sha, make Copy and Quote hover-only.
11. [layout] "yap · alone in this repo ›" pops in after load and says nothing.
    - Fix: yapStrip renders nothing when there are no peers, claims or questions.
12. [state] "Worked ›" with no time or count (tcrewa, tcrewd, tfork); "Worked for 4s ›" holding only thinking.
    - Fix: in summary() (turns.js), say "Thought for 4s"; no chevron on an empty fold.
13. [polish] "+3 −0". Fix: omit a zero side (filesCard nums, main.js ~857).
14. [state] tgallery2: one turn has a files card, the next only a footer "1 file +2 … Review →" because Bash made the
    change.
    - Fix: build the card from the checkpoint stat.
15. [polish] Radii are 3, 4, 5, 6, 8 and 10. Pick two: small controls and containers.
16. [polish] The tasks panel says "Plan 0/3" under the ExitPlanMode "Plan" card, and its in-progress marker is a
    filled square among circles.
    - Fix: call it "Tasks", rounded(4) (cards.js todosPanel).
17. [polish] tempty: "Ask Claude anything" is pinned 80px from the top, repeats the placeholder, and the model label is
    missing (also in tcrewd).
    - Fix: centre it, drop the hint, show the model or a fallback.
18. [polish] Send looks enabled with an empty box. Dim it until there's text or an image (main.js ~1058).
19. [state] `@src` with no match shows nothing. Show one dim "No files match" row (same for / and $).
20. [polish] The / menu has a "/" icon and a "/clear" label, and every row is tagged "built-in". Drop one of the two;
    show tags only when sources are mixed.
21. [polish] Every yap card says "via yap".
    - "Told @…" rows are a dim hanging indent unlike the incoming cards, and come after the turn's footer.
    - Fix: drop "via yap", raise the contrast, match the card layout.
22. [polish] The crew card has its own chip style.
    - Planning and Running share one yellow.
    - "working" and "in review" have the same hollow dot.
    - The notes say "run yap go" in prose.
23. [polish] The question card's "Something else…" doesn't look like a field, and the disabled Answer looks like Skip.
24. [polish] "or answer in the terminal" repeats on every pending card; show it once.
25. [state] hovers.png showed no hover controls: tdemo has one user message, and Fork is hidden on the first. Use a
    fixture with two or more messages.

Not reviewable from these shots:
- timg was scrolled to the bottom, so no tool images were visible.
- tgallery2 ends on an unanswered user message.
