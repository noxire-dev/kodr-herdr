// Text the person typed in Claude's terminal and didn't send. hc send waits for it (up to a minute after their last
// key) and then pastes the chat's message after it, so the chat moves it into its own box first. Read from `hc read`:
// the input box is the lines between the last two rules, the first one after "❯".
export function draftOf(screen) {
  const lines = screen.replace(/\r/g, "").split("\n");
  const rules = lines.map((l, i) => (/^─{10,}/.test(l.trim()) ? i : -1)).filter((i) => i >= 0);
  const none = { text: "", lines: 0 };
  if (rules.length < 2) return none;
  const [a, b] = rules.slice(-2), box = lines.slice(a + 1, b);
  if (!box.length || !/^❯/.test(box[0])) return none;
  const width = lines[a].trimEnd().length;
  let text = "";
  box.forEach((l, i) => {
    const s = i === 0 ? l.replace(/^❯[\s ]?/, "") : l.replace(/^ {2}/, "");
    // A line that fills the box wrapped (Claude ate the space at the break); a shorter one ended with a newline.
    text = i === 0 ? s : text + (box[i - 1].trimEnd().length >= width - 3 ? " " : "\n") + s;
  });
  text = text.replace(/[\s ]+$/, "");
  if (!text || /^Try "[^"]*"$/.test(text)) return none; // empty, or Claude's placeholder in a fresh session
  // A pasted image or long paste ([Image #1], [Pasted text #1 +40 lines]) is held by the terminal; its text alone loses
  // it. The chat's own image paste lands here too. Such a draft stays, and the chat's message goes after it.
  if (/\[(Image|Pasted text) #\d+/.test(text)) return none;
  return { text, lines: box.length };
}

// Keys that empty the box from its end: each line's text, then the line break before it (Ctrl+Y in the terminal undoes it).
export const clearKeys = (lines) => ["ctrl+e", "ctrl+u", ...Array.from({ length: Math.max(0, lines - 1) }, () => ["backspace", "ctrl+u"]).flat()];

// Keys that take the i-th of n pasted images out of Claude's input, which holds just them as "[Image #a] [Image #b] ":
// from the end, past each later one and its space (a placeholder moves and deletes as one), then it and its space.
export const dropImageKeys = (n, i) => ["ctrl+e", ...Array(Math.max(0, 2 * (n - 1 - i))).fill("left"), "backspace", "backspace"];

// Claude's input box is on screen ("❯" between two rules). Without it a panel covers it (/cost, /model, a menu) and
// waits for keys the chat can't show.
export function inputShown(screen) {
  const lines = screen.replace(/\r/g, "").split("\n");
  const rules = lines.map((l, i) => (/^─{10,}/.test(l.trim()) ? i : -1)).filter((i) => i >= 0);
  return rules.length >= 2 && /^❯/.test(lines[rules.at(-2) + 1] ?? "");
}
