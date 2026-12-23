// The page's `node:assert/strict` (`src/api/v1/testing/in-page/page-assert.ts`) answers as Node's own: every pair of a
// table and of generated values is deep-equal to both or to neither, and an expected error is checked as Node checks it.
// In the page itself: `test/component-tests.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inspect } from "node:util";
import * as inPage from "../src/api/v1/testing/in-page/page-assert.ts";
import { pairs, verdicts } from "./component-tests/values.ts";

describe("the page's assert", () => {
	it("finds deep-equal what Node finds deep-equal, and nothing else, over a table and 20,000 generated pairs", () => {
		const [mine, node] = [verdicts(inPage, pairs(20_000)), verdicts(assert, pairs(20_000))];
		const differing = [...pairs(20_000)].flatMap(([a, b], at) =>
			mine[at] === node[at]
				? []
				: [
						`${inspect(a, { depth: 5 })} and ${inspect(b, { depth: 5 })}: Node says ${node[at]}, the page ${mine[at]}`,
					],
		);
		assert.deepEqual(differing.slice(0, 20), []);
		assert.ok(node.includes("1") && node.includes("0") && !node.includes("?"), "both verdicts among them");
		assert.ok((node.slice(-20_000).match(/1/g)?.length ?? 0) > 2_000, "many of the generated equal");
	});

	it("checks an expected error as Node does: a class, a pattern, a check, its properties", async () => {
		const fails = async () => {
			throw Object.assign(new TypeError("no such row"), { code: "gone" });
		};
		for (const [expected, right] of [
			[TypeError, true],
			[RangeError, false],
			[/no such/, true],
			[/other/, false],
			[(error: Error) => error.message === "no such row", true],
			[() => false, false],
			[{ code: "gone" }, true],
			[{ code: "here" }, false],
			[{ message: "no such row", name: "TypeError" }, true],
			[{ message: /such/ }, true],
		] as const) {
			const node = await assert.rejects(fails, expected as RegExp).then(
				() => true,
				() => false,
			);
			assert.equal(node, right, inspect(expected));
			assert.equal(
				await inPage.rejects(fails, expected as RegExp).then(
					() => true,
					() => false,
				),
				node,
				inspect(expected),
			);
		}
		assert.equal(
			await inPage
				.rejects(async () => {})
				.then(
					() => true,
					() => false,
				),
			false,
			"no rejection fails",
		);
	});
});
