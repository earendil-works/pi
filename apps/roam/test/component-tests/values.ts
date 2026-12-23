// Pairs of values for the page's assert beside Node's (`test/page-assert.test.ts`, and in the page itself
// `assert-in-page.tsx`): a table of the edges, each beside every other, and generated values, each beside a copy with
// nothing or one thing changed. The same pairs in the same order wherever they are made.

import type strict from "node:assert/strict";

const TAG = Symbol("tag");

const circular = (name: string) => {
	const made: { name: string; self?: unknown } = { name };
	made.self = made;
	return made;
};

/** Each made anew at every use, so identity decides nothing. */
const TABLE: readonly (() => unknown)[] = [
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
	() => ({ [TAG]: 2 }),
	() => Object.create(null),
	() => Object.assign(Object.create(null), { a: 1 }),
	() => [],
	() => [undefined],
	() => new Array(1),
	() => [1, 2],
	() => [2, 1],
	() => Object.assign([1, 2], { extra: true }),
	() => ({ 0: 1, 1: 2, length: 2 }),
	() => new Error("a"),
	() => new Error("b"),
	() => new TypeError("a"),
	() => new Error("a", { cause: 1 }),
	() => new Error("a", { cause: undefined }),
	() => Object.assign(new Error("a"), { code: "x" }),
	() => Object.assign(new Error("a"), { name: "Other" }),
	() => /a/g,
	() => /a/i,
	() => /b/g,
	() => Object.assign(/a/g, { lastIndex: 1 }),
	() => new Date(1),
	() => new Date(2),
	() => new Date(Number.NaN),
	() => Object.assign(new Date(1), { extra: true }),
	() => new Set([1, 2]),
	() => new Set([2, 1]),
	() => new Set([{ a: 1 }]),
	() => new Set([{ a: 2 }]),
	() => new Set([{ a: 1 }, { a: 2 }]),
	() => new Set([{ a: 2 }, { a: 1 }]),
	() => new Set(),
	() => new Set([Number.NaN, -0]),
	() => new Map([["a", { b: 1 }]]),
	() => new Map([["a", { b: 2 }]]),
	() => new Map([[{ k: 1 }, 1]]),
	() => new Map([[{ k: 1 }, 2]]),
	() => new Map([["a", undefined]]),
	() => new Map([["b", undefined]]),
	() => new Map(),
	() => new Uint8Array([1, 2]),
	() => new Uint8Array([1, 3]),
	() => new Uint8Array([1, 2, 3]).subarray(0, 2),
	() => new Uint16Array([1, 2]),
	() => new Float64Array([0]),
	() => new Float64Array([-0]),
	() => new Float64Array([Number.NaN]),
	() => circular("a"),
	() => circular("b"),
	// Cycles of one and of two, through objects and sets.
	() => {
		const outer: { self: object } = { self: {} };
		Object.assign(outer.self, { self: outer });
		return outer;
	},
	() => {
		const outer: { self?: object } = {};
		outer.self = outer;
		return outer;
	},
	() => {
		const outer = new Set<unknown>();
		return outer.add(outer);
	},
	() => {
		const outer = new Set<unknown>();
		return outer.add(new Set([outer]));
	},
	// Properties no listing shows.
	...["errors", "cause", "message", "name", "code", "stack"].flatMap((key) =>
		[1, 2, undefined].flatMap((value) => [
			() => Object.defineProperty(new Error("x"), key, { value }),
			() => Object.defineProperty(new Error("x"), key, { value, enumerable: true }),
		]),
	),
	() => Object.defineProperty([1], 0, { value: 3, enumerable: false }),
	() => Object.defineProperty([1], 0, { value: 4, enumerable: false }),
	() => Object.assign(new Uint8Array(), { extra: 1 }),
	() => Object.assign(new Uint8Array(), { extra: 2 }),
	// Two NaNs of other bytes.
	() => new Float32Array(new Uint32Array([0x7fc00000]).buffer),
	() => new Float32Array(new Uint32Array([0x7fc00001]).buffer),
	() => new ArrayBuffer(1),
	() => new ArrayBuffer(2),
	() => new DataView(new ArrayBuffer(1)),
	() => new DataView(new ArrayBuffer(2)),
	() => new AggregateError([1]),
	() => new AggregateError([2]),
	() => new Number(1),
	() => new Number(2),
	() => new String("a"),
	() => new Boolean(false),
	() => Object(1n),
	() => Object(TAG),
	() => new URL("http://one.test"),
	() => new URL("http://two.test"),
	() => new Secret(1),
	() => new Secret(2),
	() => Promise.resolve(1),
	() => new WeakMap(),
	() => new WeakSet(),
	() => () => 1,
];

/** Something of its own no comparison reaches. */
class Secret {
	readonly #value: number;
	constructor(value: number) {
		this.#value = value;
	}
	get value(): number {
		return this.#value;
	}
}

/** Pairs of `count` generated values with their copies, and of the table's. */
export function* pairs(count: number): Generator<readonly [unknown, unknown]> {
	for (const a of TABLE) for (const b of TABLE) yield [a(), b()];
	for (let seed = 1; seed <= count; seed++) {
		// The same draws twice, one of them changed in the copy (or none): alike but for one place.
		const changed = draws(seed * 7)(60);
		yield [value(draws(seed), 3), value(altered(draws(seed), changed), 3)];
	}
}

type Draw = (below: number) => number;

/** Numbers from `seed` on (mulberry32), each below what is asked. */
function draws(seed: number): Draw {
	let state = seed;
	return (below) => {
		state = (state + 0x6d2b79f5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
	};
}

/** `draw` with its draw number `at` another. */
function altered(draw: Draw, at: number): Draw {
	let count = 0;
	return (below) => {
		const drawn = draw(below);
		return count++ === at ? (drawn + 1) % below : drawn;
	};
}

const LEAVES = [undefined, null, 0, -0, 1, Number.NaN, "", "a", "b", true, false, 2n] as const;

function value(draw: Draw, depth: number): unknown {
	const kind = depth === 0 ? 0 : draw(10);
	const some = <T>(make: () => T): T[] => Array.from({ length: draw(4) }, make);
	const inner = () => value(draw, depth - 1);
	switch (kind) {
		case 1:
			return some(inner);
		case 2:
			return Object.fromEntries(some(() => ["abc"[draw(3)]!, inner()] as const));
		case 3:
			return new Set(some(inner));
		case 4:
			return new Map(some(() => [inner(), inner()] as const));
		case 5:
			return new Date(draw(3));
		case 6:
			return new RegExp("ab"[draw(2)]!, ["", "g", "i"][draw(3)]);
		case 7:
			return Object.assign(new [Error, TypeError][draw(2)]!("ab"[draw(2)]), draw(2) === 0 ? {} : { code: inner() });
		case 8:
			return new Uint8Array(some(() => draw(3)));
		case 9: {
			const holes = new Array(draw(4));
			if (holes.length > 0) holes[draw(holes.length)] = inner();
			return holes;
		}
		default:
			return LEAVES[draw(LEAVES.length)];
	}
}

/** An assert's `deepEqual` and `notDeepEqual` on each of `on`: `1` equal, `0` not, `?` neither (refused, or both). */
export function verdicts(
	assert: { deepEqual(a: unknown, b: unknown): void; notDeepEqual(a: unknown, b: unknown): void },
	on: Iterable<readonly [unknown, unknown]>,
): string {
	const passes = (run: () => void) => {
		try {
			run();
			return true;
		} catch {
			return false;
		}
	};
	let said = "";
	for (const [a, b] of on) {
		const equal = passes(() => assert.deepEqual(a, b));
		const different = passes(() => assert.notDeepEqual(a, b));
		said += equal === different ? "?" : equal ? "1" : "0";
	}
	return said;
}

type Assert = typeof strict;

const THROWN: readonly unknown[] = [
	new Error("one"),
	new TypeError("one"),
	"one",
	new Error("x", { cause: 1 }),
	Object.assign(new Error("x"), { code: "E" }),
	undefined,
	{ message: "one" },
	new Error(""),
];

/** What a test may expect of an error, the wrong ways too. */
const EXPECTED: readonly unknown[] = [
	undefined,
	"one",
	"other",
	/one/,
	/x/,
	Error,
	TypeError,
	RangeError,
	{},
	{ message: "one" },
	{ message: /on/ },
	{ code: "E" },
	{ code: "E", message: "x" },
	{ message: "one", name: "Error" },
	{ cause: 1 },
	new Error("one"),
	new Error("x", { cause: 1 }),
	new Error("x", { cause: 2 }),
	() => true,
	() => false,
	() => 1,
	(error: unknown) => error instanceof TypeError,
	Secret,
	5,
	null,
];

/** What every other assertion of `assert` says of a table of values: a line each, with how it ended. */
export async function others(assert: Assert): Promise<readonly string[]> {
	const lines: string[] = [];
	const ended = async (name: string, run: () => unknown) => {
		try {
			await run();
			lines.push(`${name}: passes`);
		} catch (error) {
			const { code, name: kind } = (error ?? {}) as { readonly code?: string; readonly name?: string };
			lines.push(`${name}: ${code ?? kind ?? String(error)}`);
		}
	};
	const untyped = assert as unknown as Record<string, (...args: unknown[]) => unknown>;
	for (const [at, thrown] of THROWN.entries())
		for (const [to, expected] of EXPECTED.entries()) {
			const failing = () => {
				throw thrown;
			};
			await ended(`throws ${at} ${to}`, () => untyped.throws!(failing, expected));
			await ended(`doesNotThrow ${at} ${to}`, () => untyped.doesNotThrow!(() => {}, expected));
			await ended(`rejects ${at} ${to}`, () => untyped.rejects!(async () => failing(), expected));
			await ended(`rejects, thrown ${at} ${to}`, () => untyped.rejects!(failing, expected));
			await ended(`rejects, a promise ${at} ${to}`, () => untyped.rejects!(Promise.reject(thrown), expected));
		}
	await ended("throws nothing", () => assert.throws(() => {}));
	await ended("rejects nothing", () => assert.rejects(async () => {}));
	await ended("rejects no promise", () => untyped.rejects!(() => 5));
	for (const value of [0, "", null, Number.NaN, 1, "a", {}, new Error("a")])
		for (const message of [undefined, "said", new Error("mine")]) {
			const name = `${String(value)} ${String(message)}`;
			await ended(`assert ${name}`, () => assert(value, message));
			await ended(`ok ${name}`, () => assert.ok(value, message));
			await ended(`equal ${name}`, () => assert.equal(value, Number.NaN, message));
			await ended(`notEqual ${name}`, () => assert.notEqual(value, 1, message));
			await ended(`match ${name}`, () => untyped.match!(value, /a/, message));
			await ended(`doesNotMatch ${name}`, () => untyped.doesNotMatch!(value, /a/, message));
			await ended(`ifError ${name}`, () => assert.ifError(value));
			await ended(`fail ${name}`, () => assert.fail(message));
		}
	return lines;
}
