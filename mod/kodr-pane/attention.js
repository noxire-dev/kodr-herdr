// Which agents just started needing the person: blocked (a permission or a question), or done while
// they weren't looking. `seen` maps address -> last status and is updated in place. An agent seen for
// the first time is only recorded, so opening Herdr doesn't announce every agent already waiting.
export function attention(seen, agents) {
  const out = [];
  const live = new Set();
  for (const a of agents) {
    live.add(a.address);
    const before = seen.get(a.address);
    seen.set(a.address, a.status);
    if (before === undefined || before === a.status) continue;
    if (a.status === "blocked") out.push({ agent: a, kind: "blocked" });
    else if (a.status === "done" && before === "working") out.push({ agent: a, kind: "done" });
  }
  for (const k of [...seen.keys()]) if (!live.has(k)) seen.delete(k);
  return out;
}
