// The page's assert in the page itself, beside Node's in the test process (`test/component-tests.test.ts` runs this).
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { nodeOthers, nodeVerdicts } from "./node-verdicts.node.ts";
import { others, pairs, verdicts } from "./values.ts";

/** A class of the test's own on one of the browser's. */
class Heard extends EventTarget {}

it("green finds deep-equal what Node finds deep-equal, and nothing else", async () => {
	assert.equal(verdicts(assert, pairs(3000)), await nodeVerdicts(3000));
});

it("green ends every other assertion as Node does", async () => {
	assert.deepEqual(await others(assert), await nodeOthers());
});

it("green refuses two of the browser's own objects, and finds one equal to itself", () => {
	for (const make of [
		() => document.createElement("p"),
		() => document.createElement("p").childNodes,
		() => new Event("a"),
		() => new URLSearchParams("a"),
		() => new DOMRect(1),
		() => new Blob(["a"]),
		() => new Heard(),
	])
		for (const compare of [assert.deepEqual, assert.notDeepEqual]) {
			assert.throws(() => compare(make(), make()), /not supported in the page/);
			assert.throws(() => compare({ in: [make()] }, { in: [make()] }), /not supported in the page/);
			assert.throws(() => compare(new Set([make()]), new Set([make()])), /not supported in the page/);
		}
	const element = document.createElement("p");
	assert.deepEqual({ in: [element] }, { in: [element] });
});

it("red says what it compared", () => {
	assert.deepEqual(new Map([["a", undefined]]), new Map([["a", -0]]));
});
