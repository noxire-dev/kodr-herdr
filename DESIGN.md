---
name: Kodr
description: Claude Code sessions in herdr, laid out as an air-traffic strip board.
colors:
  graphite-ground: "#16191e"
  frame-black: "#111317"
  strip-stock: "#232831"
  popover-slate: "#1c2027"
  hover-slate: "#262c35"
  selected-slate: "#2c3542"
  hairline-slate: "#303744"
  groove: "#0c0e11"
  ink: "#dfe3ea"
  ink-bright: "#f2f4f7"
  muted-ink: "#a3acba"
  dim-ink: "#8b95a5"
  idle-grey: "#6b7482"
  working-amber: "#e8a33d"
  needs-you-red: "#e5534b"
  done-blue: "#4f8ff7"
  accent-ink: "#0d1117"
  diff-green: "#7cc47f"
  done-tint: "#29374d"
  working-tint: "#3f3933"
  needs-you-tint: "#3e2e35"
  done-tint-ink: "#6ca0f4"
  needs-you-tint-ink: "#e37e7b"
typography:
  now-line:
    fontFamily: "IBM Plex Sans, sans-serif"
    fontSize: "24px"
    fontWeight: 500
    lineHeight: "32px"
  body:
    fontFamily: "IBM Plex Sans, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
    lineHeight: "24px"
  row:
    fontFamily: "IBM Plex Sans, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
  ui:
    fontFamily: "IBM Plex Sans, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
  code:
    fontFamily: "Lilex, JetBrains Mono, monospace"
    fontSize: "12.5px"
    fontWeight: 400
  stamp:
    fontFamily: "Lilex, JetBrains Mono, monospace"
    fontSize: "11.5px"
    fontWeight: 700
    lineHeight: "16px"
  data:
    fontFamily: "Lilex, JetBrains Mono, monospace"
    fontSize: "11.5px"
    fontWeight: 400
rounded:
  stamp: "3px"
  token: "4px"
  row: "5px"
  strip: "6px"
  segmented: "7px"
spacing:
  holder: "92px"
  body-inset: "22px"
  thread-gutter: "28px"
  column-max: "960px"
  prose-max: "720px"
  sidebar-holder: "24px"
  row-h: "36px"
  step-h: "26px"
components:
  strip-holder-working:
    backgroundColor: "{colors.working-amber}"
    textColor: "{colors.graphite-ground}"
    typography: "{typography.stamp}"
    width: "{spacing.holder}"
    padding: "16px 12px"
  strip-holder-needs-you:
    backgroundColor: "{colors.needs-you-red}"
    textColor: "{colors.graphite-ground}"
    typography: "{typography.stamp}"
    width: "{spacing.holder}"
    padding: "16px 12px"
  strip-holder-done:
    backgroundColor: "{colors.done-tint}"
    textColor: "{colors.done-tint-ink}"
    typography: "{typography.stamp}"
    width: "{spacing.holder}"
    padding: "16px 12px"
  strip-holder-stopped:
    backgroundColor: "{colors.hover-slate}"
    textColor: "{colors.muted-ink}"
    typography: "{typography.stamp}"
    width: "{spacing.holder}"
    padding: "16px 12px"
  strip-body:
    backgroundColor: "{colors.strip-stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.strip}"
    padding: "16px 22px 18px"
  earlier-row:
    backgroundColor: "{colors.popover-slate}"
    textColor: "{colors.muted-ink}"
    typography: "{typography.row}"
    rounded: "{rounded.row}"
    height: "{spacing.row-h}"
  earlier-row-hover:
    backgroundColor: "{colors.strip-stock}"
  pane-stamp-working:
    backgroundColor: "{colors.working-amber}"
    textColor: "{colors.graphite-ground}"
    typography: "{typography.stamp}"
    rounded: "{rounded.stamp}"
    height: "20px"
    padding: "0 7px"
  pane-stamp-done:
    backgroundColor: "{colors.done-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.stamp}"
    rounded: "{rounded.stamp}"
    height: "20px"
    padding: "0 7px"
  composer-token:
    textColor: "{colors.muted-ink}"
    typography: "{typography.data}"
    rounded: "{rounded.token}"
    height: "22px"
    padding: "0 7px"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.graphite-ground}"
    rounded: "{rounded.token}"
    height: "24px"
    padding: "0 10px"
  button-ghost:
    textColor: "{colors.muted-ink}"
    rounded: "{rounded.token}"
    height: "24px"
    padding: "0 10px"
  button-ghost-hover:
    backgroundColor: "{colors.hover-slate}"
    textColor: "{colors.ink}"
  button-send:
    backgroundColor: "{colors.done-blue}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.data}"
    rounded: "{rounded.token}"
    height: "22px"
    padding: "0 9px"
---

# Design System: Kodr

## Overview

**Creative North Star: "The Strip Board"**

Every Claude session is a flight strip in a coloured holder. The sidebar is the strip board; the chat is the current strip pulled into the bay. A controller reads a board by colour first and words second, so Kodr does the same: the holder end at the left of every strip says the session's state, and nothing else on the screen is allowed to shout. The chat refuses the transcript default (a scroll of bubbles and tool cards): the latest turn is one wide strip with one big line, earlier turns are thin strip rows, and every step and diff waits behind trace.

The ground is graphite, the strips are a lighter slate stock, the ink is cool near-white. Prose is IBM Plex Sans; anything stamped, counted or typed at a machine (state words, T numbers, times, paths, diff counts, toolbar tokens) is Lilex mono. Density is a workbench's: hours a day, several sessions visible, read at a glance. Strips are flat; depth comes from tonal steps of slate, not shadows.

**Key Characteristics:**
- A holder end per strip, in the state's colour, carrying a mono stamp.
- Solid holder = something is happening or waiting on you; tint = finished; slate = quiet.
- One big line per Now strip (24px), everything else small and secondary.
- Flat slate tonal ladder, no shadows on strips.
- Only live things move, and only by opacity.

## Colors

A cool graphite ladder with four state colours that mean exactly one thing each.

### Primary
- **Working Amber** (working-amber): the working holder, the pane's WORKING stamp, the tab's working dot, the verb in the Now line ("Running"), running step dots and the streaming caret.
- **Needs-You Red** (needs-you-red): the needs-you holder and stamp, a permission card's border, a failed step's dot and ×, checks failed, the stop token's border. Red means "you" or "failed", never decoration.
- **Done Blue** (done-blue): the done holder (as a tint), checks pass, the earlier rows' holders. It doubles as the accent: send, the typing composer's holder and border, the selection caret in menus.

### Secondary
- **Diff Green** (diff-green) with Needs-You Red: insertion and deletion counts and the 70px change bar, the terminal's own convention.

### Neutral
- **Graphite Ground** (graphite-ground): the chat and pane background; the ink on every solid holder.
- **Frame Black** (frame-black): the window frame around the sheet, card headers, notes under the composer.
- **Strip Stock** (strip-stock): every strip body and the composer; an opened earlier row.
- **Popover Slate** (popover-slate): closed earlier rows, floating menus.
- **Hover Slate** (hover-slate): hover fills and the quiet holder of an idle or stopped strip.
- **Selected Slate** (selected-slate): the selected segment, menu pick, focused sidebar row.
- **Hairline Slate** (hairline-slate): every 1px border and divider inside the chat (the theme's darker `groove` is herdr's, and reads as a groove, so the chat doesn't use it).
- **Ink / Muted Ink / Dim Ink** (ink, muted-ink, dim-ink): primary text; your own words and secondary text; mono data lines. Dim Ink holds 5.8:1 on the ground and 4.9:1 on strip stock.
- **Idle Grey** (idle-grey): the hollow ring in an idle sidebar holder.

### Named Rules
**The Holder Carries State Rule.** State colour lives in the holder end (and its stamp twins in the pane header and tab dot). The strip body stays strip stock whatever the state.

**The Solid Means Now Rule.** Working and needs-you holders are solid with graphite ink; done is a tint (state colour at 0x24 alpha over strip stock) with lifted ink; idle and stopped are hover slate. A finished thing never gets a solid block.

**The Lifted Ink Rule.** Text on a tint is the state colour lifted toward ink until it reads at 4.5:1 (done-tint-ink, needs-you-tint-ink); the chat also lifts the theme's dim the same way if a theme drops it below 4.5:1.

## Typography

**Body Font:** IBM Plex Sans (the chat's "Zed" font; the person can switch to herdr's, the system's or mono)
**Label/Mono Font:** Lilex in the chat (falls back to the terminal's font); the pane stamp uses the terminal's font

**Character:** A plain humanist sans for what people and Claude said, a squared mono for what a machine stamped. The split is semantic: if it's counted, timed, a path or a command, it's mono.

### Hierarchy
- **Now line** (500, 24px, 32px): the one big line of the Now strip: "Running `npm test`", "Can Claude run this?", or a done answer's first sentence. The object sits in a 17px mono chip on graphite.
- **Body** (400, 14.5px, 24px): answers, your latest message (muted), the composer. Prose max 720px.
- **Row** (400, 13.5px): earlier-exchange rows, cards' headers, empty states.
- **UI** (400, 12.5px): pane header, tabs, sidebar names.
- **Code** (400, 12.5px mono): changed-files rows, trace steps; 13px in card bodies.
- **Stamp** (700 word, 400 rest, 11.5px, 16px): state word, T#, time, elapsed, steps inside the holder.
- **Data** (400, 11.5px mono): the steps-so-far line, receipt segments, toolbar tokens, the footer under a done strip.

All chat sizes multiply by the person's text size (0.9 / 1 / 1.12), rounded to 0.5px.

### Named Rules
**The Floor Rule.** Data text is never under 11.5px and body prose never under 13px at the default size.

**The One Big Line Rule.** A Now strip has exactly one 24px line. Nothing else in the chat is larger.

## Layout

The chat is a centred column, 960px at most, 28px from the pane's sides. Every strip is a row: a 92px holder, then the body inset 22px from it, so stamps, earlier-row holders, the composer's holder and its token row all line up on one vertical (popovers open at that same 92px edge). The trace hangs its steps on a 1px rail with 26px rows.

Earlier exchanges stack at the top as 36px rows, 4px apart. The Now strip follows; the thread anchors your latest message at the top of the view and leaves a window of room below so a short reply doesn't drag it down. The composer docks at the bottom as the next strip.

The sidebar is 268px; each agent is a strip with a 24px holder. The pane header is 32px with the state stamp at its right. Mission is a 420px side panel.

## Elevation & Depth

Flat. Depth is a tonal ladder: frame black → graphite ground → popover slate → strip stock → hover slate → selected slate. A strip is lighter stock on darker ground; an opened row steps up one rung.

### Shadow Vocabulary
- **Float** (GPUI `shadow_md`): floating menus over the thread (slash, mode, options), which cover the strips and move nothing.
- **Lift** (GPUI `shadow_sm`): the permission card and the Jump to latest pill, the two things that sit over or interrupt the flow.

### Named Rules
**The Flat Strip Rule.** Strips, rows and holders never take a shadow. A shadow means "floating over the board".

## Shapes

Strips have softly squared corners (6px) with the holder clipped into the left end; earlier rows and sidebar strips 5px; buttons, tokens and chips 4px; the pane stamp 3px, a printed label. Segmented switches (Terminal | Chat, queue | steer) sit in 7px trays. Dots are 6–7px circles; an idle holder's dot is a hollow 1.5px ring. Marks in holders are drawn (a 2×7 bar and a 2px dot for "!", a 6px dot for working), not typed.

## Components

### Flight Strip (signature)
- **Structure:** holder (92px, state colour) + body (strip stock), 6px corners, clipped.
- **Holder:** stamp in mono 11.5px: the state word bold (WORKING, NEEDS YOU, DONE, STOPPED), then T#, clock time, elapsed, steps.
- **Working:** solid amber holder breathing (opacity 0.7 → 1, 1600ms loop); body is your message (three lines, "all of it ›"), the Now line with the verb in amber, Claude's latest narration, then the steps-so-far line ending in "trace ›".
- **Needs you:** solid red holder; "Can Claude run this?" and the card.
- **Done:** blue-tint holder; headline, rest of the answer, changed files, a mono footer (checks, checkpoint, trace ›) with Copy and Review →.

### Earlier Row
- 36px, popover slate (strip stock on hover or open), 5px corners; a 92px blue-tint holder with T# and time, what you asked (muted), what came of it (ink), failures, files, chevron. A click opens the strip's full log below it.

### Sidebar Agent Strip
- 24px holder: solid amber with a breathing dot, solid red with a drawn "!", blue tint once done, slate with a hollow ring when idle; then name, age and stage line. Sections ordered Needs you first.

### Pane Stamp
- A 20px mono label at the header's right: WORKING on solid amber (breathing), NEEDS YOU on solid red, DONE on blue tint. Idle shows nothing.

### Composer
- The next strip: a 92px holder in hover slate with `›` and the next T number, blue tint and a blue 50% border while you type. Under it, aligned to the holder edge, a row of tokens.

### Tokens and Buttons
- **Token:** 22px, 4px corners, 1px hairline border, mono 11.5px muted; hover fills hover slate and inks the label. A coloured token (stop) borders in its colour at 35%.
- **Send:** solid blue with dark ink; rests as a bordered dim token when there's nothing to send.
- **Primary button:** solid ink with graphite text (Allow, Review →). **Ghost:** hairline border, muted text.

### Changed Files
- Mono 12.5px rows, 26px: directory dim, file name ink, a 70×6px bar split green/red by size, counts right-aligned.

## Do's and Don'ts

### Do:
- **Do** put state in the holder end only, solid for working and needs-you, a 0x24 tint for done, slate for idle and stopped.
- **Do** keep every strip's words on the 92px holder edge so the column reads as a board.
- **Do** set anything counted, timed, stamped or typed at a machine in mono at 11.5px or larger.
- **Do** lift text on a tint to 4.5:1 rather than picking a new colour.
- **Do** draw icons and holder marks as SVG or shapes (24px stroke icons at 1.5 stroke).
- **Do** move only live things, and only by opacity: the working holder breathes (0.7 → 1, 1600ms); running dots pulse (0.25 → 1, 1200ms); new rows fade in over 220ms.

### Don't:
- **Don't** use red for anything but needs-you and failure.
- **Don't** give a finished strip a solid holder, or colour a strip's body by state.
- **Don't** add a second 24px line to a strip, or put steps and diffs in front of trace.
- **Don't** shadow a strip or a row; shadows are for floating menus and interrupting cards.
- **Don't** spin, slide or scale anything to show work in the chat.
- **Don't** render chat as bubbles or a scroll of tool cards.
