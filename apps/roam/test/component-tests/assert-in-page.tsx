// The page's assert in the page itself, beside Node's in the test process (`test/component-tests.test.ts` runs this).
import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { nodeVerdicts } from "./node-verdicts.node.ts";
import { pairs, verdicts } from "./values.ts";

it("finds deep-equal what Node finds deep-equal, and nothing else", async () => {
	assert.equal(verdicts(assert, pairs(3000)), await nodeVerdicts(3000));
});

it("refuses what it does not look into", () => {
	class Made {
		readonly value = 1;
	}
	for (const make of [
		() => document.createElement("p"),
		() => new URL("http://a.test"),
		() => new Made(),
		() => new DataView(new ArrayBuffer(1)),
		() => () => 1,
	])
		for (const compare of [assert.deepEqual, assert.notDeepEqual]) {
			assert.throws(() => compare(make(), make()), /not supported in the page/);
			assert.throws(() => compare({ in: [make()] }, { in: [make()] }), /not supported in the page/);
		}
});
