// `node:assert/strict` in the page: the assertions the component tests use, for the operands it answers exactly as Node
// does (`deepEqual`'s: `LOOKS_INTO`), and an error for any other, never a verdict. `test/page-assert.test.ts` holds it to
// Node's own over a table and generated values, in the page itself too. A failure carries its operands as data, so
// the test process prints Node's own difference (`run-in-page.ts`).

export class AssertionError extends Error {
	readonly actual: unknown;
	readonly expected: unknown;
	readonly operator: string;
	readonly code = "ERR_ASSERTION";
	constructor(message: string, actual: unknown, expected: unknown, operator: string) {
		super(message);
		this.name = "AssertionError";
		this.actual = actual;
		this.expected = expected;
		this.operator = operator;
	}
}

function fails(
	message: string | Error | undefined,
	words: string,
	actual: unknown,
	expected: unknown,
	operator: string,
): never {
	if (message instanceof Error) throw message;
	throw new AssertionError(message ?? words, actual, expected, operator);
}

type Message = string | Error;

export function ok(value: unknown, message?: Message): asserts value {
	if (!value) fails(message, "The expression evaluated to a falsy value", value, true, "==");
}
export function equal<T>(actual: unknown, expected: T, message?: Message): asserts actual is T {
	if (!Object.is(actual, expected))
		fails(message, "Expected values to be strictly equal", actual, expected, "strictEqual");
}
export function notEqual(actual: unknown, expected: unknown, message?: Message): void {
	if (Object.is(actual, expected))
		fails(message, "Expected a value strictly unequal", actual, expected, "notStrictEqual");
}
export function deepEqual<T>(actual: unknown, expected: T, message?: Message): asserts actual is T {
	if (!same(actual, expected))
		fails(message, "Expected values to be strictly deep-equal", actual, expected, "deepStrictEqual");
}
export function notDeepEqual(actual: unknown, expected: unknown, message?: Message): void {
	if (same(actual, expected))
		fails(message, "Expected a value not deep-equal", actual, expected, "notDeepStrictEqual");
}
export function match(text: string, pattern: RegExp, message?: Message): void {
	if (typeof text !== "string" || !pattern.test(text))
		fails(message, `The input did not match ${pattern}: ${text}`, text, String(pattern), "match");
}
export function doesNotMatch(text: string, pattern: RegExp, message?: Message): void {
	if (typeof text !== "string" || pattern.test(text))
		fails(message, `The input matched ${pattern}: ${text}`, text, String(pattern), "doesNotMatch");
}
export function fail(message?: Message): never {
	fails(message, "Failed", undefined, undefined, "fail");
}

type Expected = RegExp | ((error: never) => unknown) | (new (...args: never[]) => unknown) | object;

function expects(error: unknown, expected: Expected | undefined): void {
	if (expected === undefined) return;
	if (expected instanceof RegExp) {
		match(String(error), expected);
		return;
	}
	if (typeof expected === "function") {
		// A class, or a check of the error: an arrow function has no `prototype`.
		if (expected.prototype !== undefined && error instanceof (expected as new () => unknown)) return;
		if (expected === Error || expected.prototype instanceof Error) throw error;
		equal((expected as (error: unknown) => unknown)(error), true, "The error's check did not answer true");
		return;
	}
	// An error stands for its name and message too, which are no properties of its own to list.
	const keys = new Set([...Object.keys(expected), ...(expected instanceof Error ? ["name", "message"] : [])]);
	if (keys.size === 0) fail("The expected error's object says nothing to check");
	for (const key of keys) {
		const value: unknown = (expected as Record<string, unknown>)[key];
		if (typeof error !== "object" || error === null || !(key in error))
			fails(undefined, `The error has no ${key}`, error, expected, "throws");
		const its = (error as Record<string, unknown>)[key];
		if (value instanceof RegExp && typeof its === "string") match(its, value);
		else deepEqual(its, value);
	}
}
export async function rejects(
	what: Promise<unknown> | (() => Promise<unknown>),
	expected?: Expected | string,
): Promise<void> {
	// A function that throws before it answers a promise rejects nothing: its error is the test's.
	const promise = typeof what === "function" ? what() : what;
	if (typeof (promise as { readonly then?: unknown } | undefined)?.then !== "function") fail("Expected a promise");
	try {
		await promise;
	} catch (error) {
		expects(error, typeof expected === "string" ? undefined : expected);
		return;
	}
	fail("Missing expected rejection");
}
export function throws(what: () => unknown, expected?: Expected | string): void {
	try {
		what();
	} catch (error) {
		expects(error, typeof expected === "string" ? undefined : expected);
		return;
	}
	fail("Missing expected exception");
}

/**
 * Whether `a` and `b` are strictly deep-equal, as Node's `deepStrictEqual` says: of one prototype, with the same own
 * enumerable properties (symbols too) and holes, and holding the same (`held`); circular ones alike. Two of one kind it
 * doesn't look into (an element, a class's object, a URL, a promise) are refused: neither answer would be known.
 */
export function same(a: unknown, b: unknown, seen: Map<object, object> = new Map()): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
		if (typeof a === "function" && typeof b === "function") throw unsupported(a);
		return false;
	}
	if (!looksInto(a)) throw unsupported(a);
	if (!looksInto(b)) throw unsupported(b);
	if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
	if (seen.get(a) === b) return true;
	seen.set(a, b);
	try {
		return held(a, b, seen) && properties(a, b, seen);
	} finally {
		seen.delete(a);
	}
}

/** The prototypes of what `same` looks into: plain data and what holds it. An error's class counts by `Error`. */
const LOOKS_INTO: ReadonlySet<object | null> = new Set([
	null,
	...[Object, Array, Map, Set, Date, RegExp].map((made) => made.prototype as object),
	...[Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array].map(
		(made) => made.prototype as object,
	),
	...[Float32Array, Float64Array, BigInt64Array, BigUint64Array].map((made) => made.prototype as object),
]);

function looksInto(value: object): boolean {
	return (
		LOOKS_INTO.has(Object.getPrototypeOf(value) as object | null) ||
		(value instanceof Error && !(value instanceof AggregateError))
	);
}

function unsupported(value: object): TypeError {
	const name = (value as { readonly constructor?: { readonly name?: string } }).constructor?.name ?? typeof value;
	return new TypeError(
		`deepEqual: a ${name} is not supported in the page: compare what you mean of it (its text, its value)`,
	);
}

/** What `a` and `b`, of one prototype, hold beside their enumerable properties. */
function held(a: object, b: object, seen: Map<object, object>): boolean {
	if (Array.isArray(a)) return a.length === (b as unknown[]).length;
	if (a instanceof Date) return Object.is(a.getTime(), (b as Date).getTime());
	if (a instanceof RegExp) return String(a) === String(b) && a.lastIndex === (b as RegExp).lastIndex;
	if (a instanceof Error) {
		const other = b as Error;
		// `cause` counts by whether it is there too: an error caused by `undefined` has one.
		return (
			a.name === other.name &&
			a.message === other.message &&
			"cause" in a === "cause" in other &&
			same(a.cause, other.cause, seen)
		);
	}
	// A typed array's elements are its properties.
	if (ArrayBuffer.isView(a)) return a.byteLength === (b as ArrayBufferView).byteLength;
	if (a instanceof Set) {
		const left = [...(b as Set<unknown>)];
		return a.size === left.length && [...a].every((value) => taken(left, (other) => same(value, other, seen)));
	}
	if (a instanceof Map) {
		const left = [...(b as Map<unknown, unknown>)];
		return (
			a.size === left.length &&
			[...a].every(([key, value]) => taken(left, ([other, its]) => same(key, other, seen) && same(value, its, seen)))
		);
	}
	return true;
}

/** Takes the first of `left` that `fits` out of it; whether there was one. */
function taken<T>(left: T[], fits: (each: T) => boolean): boolean {
	const at = left.findIndex(fits);
	if (at !== -1) left.splice(at, 1);
	return at !== -1;
}

function properties(a: object, b: object, seen: Map<object, object>): boolean {
	const keysOf = (value: object) =>
		Reflect.ownKeys(value).filter((key) => Object.prototype.propertyIsEnumerable.call(value, key));
	const keys = keysOf(a);
	return (
		keys.length === keysOf(b).length &&
		keys.every(
			(key) =>
				Object.prototype.propertyIsEnumerable.call(b, key) && same(Reflect.get(a, key), Reflect.get(b, key), seen),
		)
	);
}

export {
	equal as strictEqual,
	notEqual as notStrictEqual,
	deepEqual as deepStrictEqual,
	notDeepEqual as notDeepStrictEqual,
};
const assert = Object.assign((value: unknown, message?: Message): asserts value => ok(value, message), {
	ok,
	equal,
	notEqual,
	deepEqual,
	notDeepEqual,
	strictEqual: equal,
	notStrictEqual: notEqual,
	deepStrictEqual: deepEqual,
	match,
	doesNotMatch,
	fail,
	rejects,
	throws,
	AssertionError,
});
export default assert;
