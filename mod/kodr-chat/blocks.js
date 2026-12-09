// A reply's markdown, split at its fenced code blocks so each one can carry a Copy button.
// No gpui imports: blocks.check.mjs runs it under Node.

// A line of nothing but local image links, ![caption](C:/shots/a.png), is drawn as pictures. Web URLs stay markdown.
const IMG = /!\[([^\]]*)\]\(\s*<?((?:file:\/\/\/?)?(?:[A-Za-z]:[\\/]|\/|~[\\/])[^)>]*?\.(?:png|jpe?g|gif|webp|svg))>?\s*\)/gi;
export function imageLine(line) {
  const t = line.trim();
  if (!t || t.replace(IMG, "").trim()) return null;
  return [...t.matchAll(IMG)].map((m) => ({ alt: m[1].trim(), path: decodeURI(m[2].replace(/^file:\/\/\/?/i, "")) }));
}

// → [{ kind: "md", text } | { kind: "code", lang, code, fence } | { kind: "images", items: [{ alt, path }] }]. A fence
// still open (Claude is mid-reply) runs to the end. Fences indented inside a list item are split out too.
export function splitBlocks(md) {
  const out = [], lines = md.split("\n");
  let prose = [], code = null;
  const flush = () => { const text = prose.join("\n"); if (text.trim()) out.push({ kind: "md", text }); prose = []; };
  for (const line of lines) {
    if (!code) {
      const m = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/.exec(line);
      const pics = m ? null : imageLine(line);
      if (m) { flush(); code = { lang: m[3], fence: m[2], indent: m[1].length, body: [] }; }
      // Pictures on consecutive lines (or split only by blank lines) make one row.
      else if (pics && !prose.join("").trim() && out.at(-1)?.kind === "images") { prose = []; out.at(-1).items.push(...pics); }
      else if (pics) { flush(); out.push({ kind: "images", items: pics }); }
      else prose.push(line);
      continue;
    }
    const close = line.trim();
    if (close.startsWith(code.fence[0].repeat(code.fence.length)) && /^(`+|~+)$/.test(close)) {
      out.push({ kind: "code", lang: code.lang, code: code.body.join("\n"), fence: code.fence, indent: code.indent });
      code = null;
    } else code.body.push(code.indent && line.startsWith(" ".repeat(code.indent)) ? line.slice(code.indent) : line);
  }
  if (code) out.push({ kind: "code", lang: code.lang, code: code.body.join("\n"), fence: code.fence, indent: code.indent });
  flush();
  return out;
}

// The block again as markdown for TextView (selection). Without its language: TextView draws that
// in the corner the Copy button sits in, so the view shows it beside the button instead.
export const fenced = (b) => `${b.fence}\n${b.code}\n${b.fence}`;

// Your message as you typed it: each line break kept (markdown would join single lines into one paragraph), except
// inside code fences.
export function keepLines(md) {
  let fence = null;
  return md.split("\n").map((l, i, all) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1];
    if (f && (!fence || f.startsWith(fence))) { fence = fence ? null : f; return l; }
    return fence || !l.trim() || !all[i + 1]?.trim() ? l : l + "  ";
  }).join("\n");
}

// "<div>" in prose shows as typed, as in the terminal: markdown would take it for HTML and drop it. Code spans and
// fences keep theirs (they show it already).
export function escapeTags(md) {
  let fence = null;
  return md.split("\n").map((l) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1];
    if (f && (!fence || f.startsWith(fence))) { fence = fence ? null : f; return l; }
    if (fence) return l;
    return l.split(/(`+[^`]*`+)/).map((s, k) => (k % 2 ? s : s.replace(/<(?=[A-Za-z/!?])/g, "&lt;"))).join("");
  }).join("\n");
}
