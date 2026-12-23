// `node:assert/strict` in the page: the assertions the component tests use, each failing with its operands as data, so
// the test process prints Node's own difference (`run-files.ts`).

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
	if (!pattern.test(text))
		fails(message, `The input did not match ${pattern}: ${text}`, text, String(pattern), "match");
}
export function doesNotMatch(text: string, pattern: RegExp, message?: Message): void {
	if (pattern.test(text))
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
		ok((expected as (error: unknown) => unknown)(error), "The error's check failed");
		return;
	}
	for (const [key, value] of Object.entries(expected)) {
		const its = (error as Record<string, unknown>)[key];
		if (value instanceof RegExp && typeof its === "string") match(its, value);
		else deepEqual(its, value);
	}
}
export async function rejects(
	what: Promise<unknown> | (() => Promise<unknown>),
	expected?: Expected | string,
): Promise<void> {
	try {
		await (typeof what === "function" ? what() : what);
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
 * Whether `a` and `b` are strictly deep-equal, as Node's `deepStrictEqual` says (`test/page-assert.test.ts` holds the
 * two side by side): the same prototype, own enumerable properties (symbols too) and holes; errors by name and message,
 * patterns, dates, boxed values, binary data, maps and sets by what they hold; circular ones alike. A page's node equals
 * itself alone.
 */
export function same(a: unknown, b: unknown, seen: Map<object, object> = new Map()): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
	if (Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return false;
	if (typeof Node !== "undefined" && a instanceof Node) return false;
	if (a instanceof WeakMap || a instanceof WeakSet || a instanceof Promise) return false;
	if (seen.get(a) === b) return true;
	seen.set(a, b);
	try {
		return held(a, b, seen) && properties(a, b, seen);
	} finally {
		seen.delete(a);
	}
}

/** What `a` and `b`, of one prototype, hold beside their properties. */
function held(a: object, b: object, seen: Map<object, object>): boolean {
	if (Array.isArray(a)) return a.length === (b as unknown[]).length;
	if (a instanceof Date) return Object.is(a.getTime(), (b as Date).getTime());
	if (a instanceof RegExp) return String(a) === String(b) && a.lastIndex === (b as RegExp).lastIndex;
	if (a instanceof Error) {
		const other = b as Error;
		return a.name === other.name && a.message === other.message && same(a.cause, other.cause, seen);
	}
	if (a instanceof Number || a instanceof String || a instanceof Boolean) return Object.is(a.valueOf(), b.valueOf());
	if (a instanceof ArrayBuffer) return bytes(new Uint8Array(a), new Uint8Array(b as ArrayBuffer));
	if (ArrayBuffer.isView(a)) return (a as Uint8Array).length === (b as Uint8Array).length;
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

function bytes(a: Uint8Array, b: Uint8Array): boolean {
	return a.length === b.length && a.every((byte, at) => byte === b[at]);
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
