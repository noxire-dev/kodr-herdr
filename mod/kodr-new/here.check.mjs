import assert from "node:assert/strict";
import { hereFolder } from "./here.js";

const space = { folder: "C:/Users/me", tabs: [{ id: "a" }, { id: "b" }] };
const term = { pane: "p1", terminal: "t1", tab: "a", cwd: "C:/repo", focused: false };
const chat = { pane: "pc", terminal: null, mod: "kodr-chat", tab: "a", cwd: null, focused: true };
// A focused terminal: its folder.
assert.equal(hereFolder(space, [{ ...term, focused: true }], []), "C:/repo");
// A focused chat pane: its terminal's folder, even when that terminal reports another one than a neighbour.
assert.equal(hereFolder(space, [{ ...term, cwd: "C:/other" }, chat, { ...term, pane: "p2", terminal: "t2", cwd: "C:/chat-repo" }],
  [{ address: "t2", labels: { "kodr.chat": "pc" } }]), "C:/chat-repo");
// Its terminal hidden (not a pane): the terminal's own cwd.
assert.equal(hereFolder(space, [chat], [{ address: "t9", cwd: "C:/hidden", labels: { "kodr.chat": "pc" } }]), "C:/hidden");
// A chat-only pane: a terminal's in the space; none at all: the space's folder.
assert.equal(hereFolder(space, [term, chat], []), "C:/repo");
assert.equal(hereFolder(space, [chat, { ...term, tab: "elsewhere" }], []), "C:/Users/me");
assert.equal(hereFolder(null, [], []), null);
console.log("here: ok");
