// node mod/kodr-mission/board.check.mjs
import assert from "node:assert/strict";
import { lanes, folderOf } from "./board.js";
const c = (number, column, extra = {}) => ({ number, column, title: `Card ${number}`, ...extra });
const board = { viewer: "me", cycle: { open: [3, 2] }, columns: {
  future: [c(9, "future")], todo: [c(4, "todo"), c(5, "todo", { waiting: true })],
  ongoing: [c(1, "ongoing"), c(2, "ongoing", { assignees: ["me"] }), c(3, "ongoing")], "in-review": [], blocked: [],
  done: [c(7, "done", { waiting: true, assignees: ["me"] })] } };
const ns = (r) => Object.fromEntries(r.lanes.map((l) => [l.key, l.cards.map((x) => x.number)]));
assert.deepEqual(ns(lanes(board)), { todo: [5, 4], ongoing: [3, 2, 1], "in-review": [], blocked: [] }); // waiting, then cycle order
assert.deepEqual(lanes(board).counts, { all: 6, cycle: 2, waiting: 1, mine: 1 }); // done never counts
assert.deepEqual(ns(lanes(board, { filter: "cycle" })).ongoing, [3, 2]);
assert.deepEqual(ns(lanes(board, { query: "#4" })).todo, [4]);
assert.deepEqual(ns(lanes(board, { extra: true })).done, [7]);
assert.deepEqual(lanes({ columns: { todo: [c(1, "todo")] } }).counts.cycle, 0); // no cycle key
const sp = { id: "s1", folder: "C:/home", tabs: [{ id: "tb1" }] };
assert.equal(folderOf(sp, [{ tab: "tb9", cwd: "C:/other" }, { tab: "tb1", cwd: null }, { tab: "tb1", cwd: "C:/repo" }]), "C:/repo");
assert.equal(folderOf(sp, []), "C:/home");
assert.equal(folderOf(null, []), null);
console.log("board: ok");
