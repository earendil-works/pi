// The page's `node:assert/strict` (`src/api/v1/testing/in-page/page-assert.ts`) answers as Node's own: every pair of a
// table is deep-equal to both or to neither, and an expected error is checked as Node checks it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inspect } from "node:util";
import * as inPage from "../src/api/v1/testing/in-page/page-assert.ts";

const circular = (name: string) => {
	const made: { name: string; self?: unknown } = { name };
	made.self = made;
	return made;
};
class Named {
	readonly value: number;
	constructor(value: number) {
		this.value = value;
	}
}
const TAG = Symbol("tag");

/** Each value beside every other, itself among them (made anew each time, so identity decides nothing). */
const VALUES: readonly (() => unknown)[] = [
	() => undefined,
	() => null,
	() => 0,
	() => -0,
	() => Number.NaN,
	() => "0",
	() => "",
	() => false,
	() => 1n,
	() => ({}),
	() => ({ a: 1 }),
	() => ({ a: undefined }),
	() => ({ a: 1, b: [1, { c: 2 }] }),
	() => ({ b: [1, { c: 2 }], a: 1 }),
	() => ({ [TAG]: 1 }),
	() => Object.create(null),
	() => [],
	() => [undefined],
	() => new Array(1),
	() => [1, 2],
	() => [2, 1],
	() => ({ 0: 1, 1: 2, length: 2 }),
	() => new Named(1),
	() => new Named(2),
	() => ({ value: 1 }),
	() => new Error("a"),
	() => new Error("b"),
	() => new TypeError("a"),
	() => new Error("a", { cause: 1 }),
	() => Object.assign(new Error("a"), { code: "x" }),
	() => /a/g,
	() => /a/i,
	() => /b/g,
	() => new Date(1),
	() => new Date(2),
	() => new Date(Number.NaN),
	() => new Set([1, 2]),
	() => new Set([2, 1]),
	() => new Set([{ a: 1 }]),
	() => new Set([{ a: 2 }]),
	() => new Set(),
	() => new Map([["a", { b: 1 }]]),
	() => new Map([["a", { b: 2 }]]),
	() => new Map([[{ k: 1 }, 1]]),
	() => new Map(),
	() => new Uint8Array([1, 2]),
	() => new Uint8Array([1, 3]),
	() => new Uint16Array([1, 2]),
	() => new Uint8Array([1, 2]).buffer,
	() => circular("a"),
	() => circular("b"),
	() => new Number(1),
	() => new String("a"),
	() => new Boolean(true),
];

const passes = (run: () => void): boolean => {
	try {
		run();
		return true;
	} catch {
		return false;
	}
};

describe("the page's assert", () => {
	it("finds deep-equal what Node finds deep-equal, and nothing else", () => {
		const other: string[] = [];
		for (const [i, a] of VALUES.entries())
			for (const [j, b] of VALUES.entries()) {
				const [left, right] = [a(), b()];
				const node = passes(() => assert.deepEqual(left, right));
				if (
					passes(() => inPage.deepEqual(left, right)) !== node ||
					passes(() => inPage.notDeepEqual(left, right)) === node
				)
					other.push(`${i} ${inspect(left)} and ${j} ${inspect(right)}: Node says ${node}`);
			}
		assert.deepEqual(other, []);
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
