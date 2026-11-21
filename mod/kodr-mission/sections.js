const LABEL = { blocked: "Blocked", ongoing: "Ongoing", "in-review": "In review", todo: "Todo" };

// The sections, each card once, in the order attention goes.
export function sections(board) {
  const cards = Object.values(board.columns ?? {}).flat();
  const byN = new Map(cards.map((c) => [c.number, c]));
  const used = new Set();
  const take = (list) => list.filter((c) => c && !used.has(c.number) && used.add(c.number));
  const out = [
    ["Waiting on you", take(cards.filter((c) => c.waiting && c.column !== "done"))],
    ["Cycle", take((board.cycle?.open ?? []).map((n) => byN.get(n)))],
    ...["blocked", "ongoing", "in-review", "todo"].map((k) => [LABEL[k], take(board.columns?.[k] ?? [])]),
  ];
  return { open: out.filter(([, l]) => l.length), future: take(board.columns?.future ?? []), done: (board.columns?.done ?? []).length };
}
