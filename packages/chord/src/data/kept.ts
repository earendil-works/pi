// How Chord keeps an error past the call that raised it (design §5, "A kept error keeps no code"). An error handed on
// at the moment (a call's rejection, a report to `onError`) is the original, its stack and its causes' made text
// (`handedOut`): until then V8 keeps every frame's function and receiver. An error Chord stores (a failed state, a
// parked cause, a returned report) is an inert copy (`keptError`): a stack as text, an error class of the platform's,
// data fields as JSON data, causes copied alike; nothing of the code that raised it (its frames, a plugin's error class
// and its methods, a cause that is a closure).

import { ChordError, isChordError, PluginError, withoutStack } from "./errors.ts";

/**
 * `error` itself, its stack and its causes' (`cause`, an `AggregateError`'s `errors`) made text: for an error handed
 * to app code now, which an app may keep. Each error once; a looping or deep chain is walked without recursion.
 */
export function handedOut<E>(error: E): E {
	if (!(error instanceof Error)) return error;
	void error.stack;
	const causes = causesOf(error);
	if (causes.length === 0) return error;
	const pending = [...causes];
	const seen = new Set<Error>([error]);
	while (pending.length > 0) {
		const each = pending.pop();
		if (!(each instanceof Error) || seen.has(each)) continue;
		seen.add(each);
		void each.stack;
		for (const cause of causesOf(each)) pending.push(cause);
	}
	return error;
}

/**
 * An inert copy of `error`, for a store that keeps it (a failure state, a parked cause, a returned report): an error of
 * the platform's class (ChordError, PluginError, or the built-in error class `error` derives from), its name, message
 * and stack as text, a ChordError's or PluginError's code, reason and details, its other own enumerable fields as JSON
 * data (what is not JSON is left out), and its causes copied alike (shared and looping ones once, no recursion). A
 * value that is no error: itself when primitive, else its JSON data. A copy is kept as it is.
 */
export function keptError<E extends ChordError | PluginError>(error: E): E;
export function keptError(error: Error): Error;
export function keptError(error: unknown): unknown;
export function keptError(error: unknown): unknown {
	if (!(error instanceof Error)) return keptValue(error);
	if (Object.hasOwn(error, KEPT)) return error;
	const copy = shell(error);
	if (error.cause === undefined && !(error instanceof AggregateError)) return copy;
	const copies = new Map<Error, Error>([[error, copy]]);
	const pending: Error[] = [error];
	const linked = (value: unknown): unknown => {
		if (!(value instanceof Error)) return keptValue(value);
		if (Object.hasOwn(value, KEPT)) return value;
		let kept = copies.get(value);
		if (kept === undefined) {
			kept = shell(value);
			copies.set(value, kept);
			pending.push(value);
		}
		return kept;
	};
	for (let original = pending.pop(); original !== undefined; original = pending.pop()) {
		const kept = copies.get(original)!;
		if (original.cause !== undefined) define(kept, "cause", linked(original.cause));
		if (original instanceof AggregateError) define(kept, "errors", original.errors.map(linked));
	}
	return copy;
}

/** No causes: the shared empty list. */
const NO_CAUSES: readonly unknown[] = [];

/** What an error was caused by: its `cause` and an `AggregateError`'s `errors` (most errors have none: no list made). */
function causesOf(error: Error): readonly unknown[] {
	const errors: readonly unknown[] = error instanceof AggregateError ? error.errors : NO_CAUSES;
	return error.cause === undefined ? errors : [error.cause, ...errors];
}

/** Marks an inert copy (`keptError`), so it is kept as it is. */
const KEPT: unique symbol = Symbol("chord.kept");

/** `error` copied without its causes: its class the platform's, its stack text, its data fields JSON data. */
function shell(error: Error): Error {
	const stack = String(error.stack);
	const copy = bare(error);
	define(copy, "stack", stack);
	if (copy.name !== error.name) define(copy, "name", String(error.name));
	// Trust boundary: an error's own fields are whatever its maker set (a plugin's class).
	const fields = error as unknown as Record<string, unknown>;
	const target = copy as unknown as Record<string, unknown>;
	for (const key of Object.keys(error)) {
		if (Object.hasOwn(copy, key)) continue;
		const value = keptValue(fields[key]);
		if (value !== undefined) target[key] = value;
	}
	define(copy, KEPT, true);
	return copy;
}

/** A new error of `error`'s platform class with its message (and a ChordError's or PluginError's fields), no stack. */
function bare(error: Error): Error {
	const message = String(error.message);
	if (isChordError(error)) {
		const { code, reason, details } = error;
		// The fields were read from a ChordError, so the pairing holds.
		const init = { code, reason, message, details } as ConstructorParameters<typeof ChordError>[0];
		return withoutStack(() => new ChordError(init));
	}
	if (error instanceof PluginError) return withoutStack(() => new PluginError(error.code, message, error.details));
	if (error instanceof AggregateError) return withoutStack(() => new AggregateError([], message));
	const Builtin = builtinOf(error);
	return withoutStack(() => new Builtin(message));
}

/** The built-in error classes a copy keeps (realm code, never a plugin's), `AggregateError` aside. */
const BUILTINS: readonly (new (message: string) => Error)[] = [
	EvalError,
	RangeError,
	ReferenceError,
	SyntaxError,
	TypeError,
	URIError,
];

/** The nearest built-in error class `error` derives from; `Error` for any other. */
function builtinOf(error: Error): new (message: string) => Error {
	for (const Builtin of BUILTINS) if (error instanceof Builtin) return Builtin;
	return Error;
}

/** `value` as kept data: a primitive as it is, an object as its JSON data; `undefined` for what has none. */
function keptValue(value: unknown): unknown {
	if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")
		return value;
	if (typeof value !== "object") return undefined;
	try {
		const text = JSON.stringify(value);
		return text === undefined ? undefined : JSON.parse(text);
	} catch {
		// Not JSON (a loop, a BigInt, a throwing toJSON): nothing of it is kept.
		return undefined;
	}
}

/** Sets `key` on a copy as an error's own fields are set: not enumerable, writable. */
function define(copy: Error, key: PropertyKey, value: unknown): void {
	Object.defineProperty(copy, key, { value, writable: true, configurable: true });
}
