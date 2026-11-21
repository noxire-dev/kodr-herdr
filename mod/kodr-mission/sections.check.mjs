// node mod/kodr-mission/sections.check.mjs
import assert from "node:assert/strict";
import { sections } from "./sections.js";
const c = (number, column, extra = {}) => ({ number, column, ...extra });
const board = { columns: { future: [c(9, "future")], todo: [c(4, "todo"), c(5, "todo", { waiting: true })], ongoing: [c(2, "ongoing"), c(3, "ongoing")],
  "in-review": [], blocked: [c(1, "blocked")], done: [c(7, "done", { waiting: true }), c(8, "done")] }, cycle: { open: [3, 1] } };
const s = sections(board);
assert.deepEqual(s.open.map(([l, cards]) => [l, cards.map((x) => x.number)]),
  [["Waiting on you", [5]], ["Cycle", [3, 1]], ["Ongoing", [2]], ["Todo", [4]]]); // each card once; empty sections dropped; done never waits
assert.deepEqual(s.future.map((x) => x.number), [9]);
assert.equal(s.done, 2);
assert.deepEqual(sections({ columns: { todo: [c(1, "todo")] } }).open[0][0], "Todo"); // no cycle key
console.log("sections: ok");
