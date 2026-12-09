// The folder a new tab starts in: the focused pane's. A chat pane has no folder of its own: then its terminal's (the
// kodr.chat label kodr-pane's switch puts on it), else a terminal's in the same space, and only then the space's own
// (herdr keeps the folder the space was made in, often ~). Two copies, kodr-new (the + menu) and kodr-pane (Ctrl+Shift+T): keep them the same.
export function hereFolder(space, panes, terminals) {
  if (!space) return null;
  const tabs = new Set((space.tabs ?? []).map((x) => x.id));
  const mine = panes.filter((p) => tabs.has(p.tab));
  const f = mine.find((p) => p.focused);
  const chat = f && !f.cwd ? terminals.find((x) => x.labels?.["kodr.chat"] === f.pane) : null;
  const chatCwd = chat && (mine.find((p) => p.terminal === chat.address)?.cwd || chat.cwd);
  return f?.cwd || chatCwd || mine.find((p) => p.cwd)?.cwd || space.folder || null;
}
