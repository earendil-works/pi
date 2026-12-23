// Pairs of values for the page's assert beside Node's (`test/page-assert.test.ts`, and in the page itself
// `assert-in-page.tsx`): a table of the edges, each beside every other, and generated values, each beside a copy with
// nothing or one thing changed. The same pairs in the same order wherever they are made.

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
];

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
