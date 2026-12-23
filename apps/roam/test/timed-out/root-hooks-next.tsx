// One of two files of a group with hooks at their top level (`test/timed-out.test.ts`): each hook counts the cases it
// ran for, and finds only its own file's.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";

let started = 0;
let begun = 0;
let ended = 0;

before(() => {
	started++;
});
beforeEach(() => {
	begun++;
});
afterEach(() => {
	ended++;
});
after(() => {
	assert.deepEqual({ started, begun, ended }, { started: 1, begun: 2, ended: 2 });
});

it("next: the hooks ran once, not for the first file's cases", () => {
	assert.deepEqual({ started, begun, ended }, { started: 1, begun: 1, ended: 0 });
});

it("next: and again for its second case", () => {
	assert.deepEqual({ started, begun, ended }, { started: 1, begun: 2, ended: 1 });
});
