// node mod/kodr-pane/attention.check.mjs
import assert from "node:assert/strict";
import { attention } from "./attention.js";
const seen = new Map();
const a = (address, status) => ({ address, status });
assert.deepEqual(attention(seen, [a("t1", "blocked"), a("t2", "working")]), []); // first sight: quiet
assert.deepEqual(attention(seen, [a("t1", "blocked"), a("t2", "done")]).map((x) => [x.agent.address, x.kind]), [["t2", "done"]]);
assert.deepEqual(attention(seen, [a("t1", "working"), a("t2", "idle")]), []);
assert.deepEqual(attention(seen, [a("t1", "blocked"), a("t2", "done")]).map((x) => x.kind), ["blocked"]); // idle -> done isn't new work
assert.deepEqual(attention(seen, [a("t2", "done")]), []);
assert.equal(seen.has("t1"), false); // gone agents are forgotten
console.log("attention: ok");
