// node mod/kodr-chat/blocks.check.mjs
import assert from "node:assert/strict";
import { splitBlocks, fenced } from "./blocks.js";

const kinds = (md) => splitBlocks(md).map((b) => b.kind).join(",");

assert.deepEqual(splitBlocks("just prose\n\nmore"), [{ kind: "md", text: "just prose\n\nmore" }]);

const r = splitBlocks("Run it:\n\n```\nnode bin/install.mjs --global\n```\n\nThat's all.");
assert.equal(kinds("Run it:\n\n```\nnode x\n```\n\nThat's all."), "md,code,md");
assert.equal(r[1].code, "node bin/install.mjs --global");
assert.equal(r[1].lang, "");

// language tag, tilde fences, a ``` inside a ```` block
assert.equal(splitBlocks("```js\nlet a = 1;\n```")[0].lang, "js");
assert.equal(splitBlocks("~~~\na\n~~~")[0].code, "a");
assert.equal(splitBlocks("````md\n```\ninner\n```\n````")[0].code, "```\ninner\n```");

// a block indented under a list item loses that indent in the copy
const li = splitBlocks("1. Do:\n   ```\n   npm i\n   ```\n2. Then");
assert.equal(kinds("1. Do:\n   ```\n   npm i\n   ```\n2. Then"), "md,code,md");
assert.equal(li[1].code, "npm i");

// mid-reply: an unclosed fence runs to the end
assert.equal(splitBlocks("```\nhalf")[0].code, "half");

// inline code never splits
assert.equal(kinds("use `node x` here, ``a``"), "md");

// round trip for drawing
assert.equal(fenced({ fence: "```", lang: "sh", code: "ls" }), "```\nls\n```");
assert.equal(li[1].indent, 3);

console.log("blocks ok");
