// The page's `node:assert/strict` (`src/api/v1/testing/in-page/page-assert.ts`: Node's own source over what it needs of
// Node) answers as Node's: every pair of a table and of generated values is deep-equal to both or to neither, and every
// other assertion ends alike. In the page itself: `test/component-tests.test.ts`. A Node that doesn't give its source
// fails a run at once.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inspect } from "node:util";
import { nodeAssertSources } from "../src/api/v1/testing/in-page/node-assert.ts";
import { assertOf, type NodeModule } from "../src/api/v1/testing/in-page/page-assert.ts";
import { others, pairs, verdicts } from "./component-tests/values.ts";

const inPage = assertOf(
	Object.fromEntries(
		[...nodeAssertSources()].map(([name, source]) => [
			name,
			new Function(
				"exports",
				"require",
				"module",
				"process",
				"internalBinding",
				"primordials",
				source,
			) as NodeModule,
		]),
	),
).strict;

describe("the page's assert", () => {
	it("finds deep-equal what Node finds deep-equal, and nothing else, over a table and 20,000 generated pairs", () => {
		const [mine, node] = [verdicts(inPage, pairs(20_000)), verdicts(assert, pairs(20_000))];
		const differing = [...pairs(20_000)].flatMap(([a, b], at) => {
			if (mine[at] === node[at]) return [];
			const [one, other] = [a, b].map((value) => inspect(value, { depth: 5 }));
			return [`${one} and ${other}: Node says ${node[at]}, the page ${mine[at]}`];
		});
		assert.deepEqual(differing.slice(0, 20), []);
		assert.ok(node.includes("1") && node.includes("0") && !node.includes("?"), "both verdicts among them");
		assert.ok((node.slice(-20_000).match(/1/g)?.length ?? 0) > 2_000, "many of the generated equal");
	});

	it("ends every other assertion as Node does: thrown and rejected errors against what a test may expect", async () => {
		assert.deepEqual(await others(inPage), await others(assert));
	});

	it("has every name Node's has", () => {
		assert.deepEqual(Object.keys(inPage).sort(), Object.keys(assert).sort());
	});

	it("needs Node's source, and says so where Node doesn't give it", () => {
		assert.throws(() => nodeAssertSources({}), /Node v[\d.]+ doesn't give the source of its internal\/per_context/);
		assert.throws(() => nodeAssertSources({ ...process.versions }), /run them with a Node that does/);
	});
});
