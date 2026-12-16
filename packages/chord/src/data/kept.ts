// How Chord keeps an error past the call that raised it (design §5, "A kept error keeps no code"). An error handed on
// at the moment to the one who meets it (a call's rejection, a context's abort reason, the report to `onError`, the
// read whose compute threw) is the original, its stack and its causes' made text (`handedOut`): until then V8 keeps
// every frame's function and receiver. An error Chord stores, or tells later (a failed state, a parked cause, a watch's
// failure call, a returned report), is an inert copy (`keptError`): a stack as text, an error class of the platform's,
// data fields as JSON data, causes copied alike; nothing of the code that raised it (its frames, a plugin's error class
// and its methods, a cause that is a closure). Neither ever throws: an error is a plugin's value, read at a trust
// boundary (its name, message and stack read once, guarded; every other field, a cause and an aggregate's errors
// included, as an own data field without running an accessor), and a failure to read it fails no store or call.

import { ChordError, isChordError, isKept, markKept, PluginError, withoutStack } from "./errors.ts";

/**
 * `error` itself, its stack and its causes' (`cause`, an `AggregateError`'s `errors`) made text: for an error handed
 * to app code now, which an app may keep. Each error once; a looping or deep chain is walked without recursion.
 */
export function handedOut<E>(error: E): E {
	try {
		if (error instanceof Error) formatChain(error);
	} catch {
		// Formatting never stands between the error and whoever it is handed to (a proxy's trap that throws).
	}
	return error;
}

/** Makes the stacks of `error` and of its causes text, each error once, without recursion. */
function formatChain(error: Error): void {
	stackOf(error);
	const causes = causesOf(error);
	if (causes.length === 0) return;
	const pending = [...causes];
	const seen = new Set<Error>([error]);
	while (pending.length > 0) {
		const each = pending.pop();
		if (!(each instanceof Error) || seen.has(each)) continue;
		seen.add(each);
		stackOf(each);
		for (const cause of causesOf(each)) pending.push(cause);
	}
}

/**
 * An inert copy of `error`, for a store that keeps it or a watch told later: an error of the platform's class
 * (ChordError, PluginError, or the built-in error class `error` derives from), its name, message and stack as text, a
 * ChordError's or PluginError's code, reason and details, its other own enumerable data fields as JSON data (an
 * accessor or what is not JSON is left out), and its causes copied alike (read once each, by the walk: shared and
 * looping ones once, no recursion). A value that is no error: itself when primitive, else its JSON data (without a
 * prototype where it had none). A copy, or an error Chord made inert (`stackless` without a cause), is kept as it is.
 */
export function keptError<E extends ChordError | PluginError>(error: E): E;
export function keptError(error: Error): Error;
export function keptError(error: unknown): unknown;
export function keptError(error: unknown): unknown {
	try {
		return copiedTree(error);
	} catch {
		// A copy never fails the store that keeps it (a proxy's trap that throws): it says it could not be read.
		return unreadable();
	}
}

/** `keptError`'s copy of `error` and of its causes. */
function copiedTree(error: unknown): unknown {
	if (!(error instanceof Error)) return keptValue(error);
	if (isKept(error)) return error;
	const copy = shell(error);
	if (causesOf(error).length === 0) return copy;
	const copies = new Map<Error, Error>([[error, copy]]);
	const pending: Error[] = [error];
	const linked = (value: unknown): unknown => {
		if (!(value instanceof Error)) return keptValue(value);
		if (isKept(value)) return value;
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
		const cause = ownData(original, "cause");
		if (cause !== undefined) define(kept, "cause", linked(cause));
		const errors = errorsOf(original);
		if (errors !== undefined) define(kept, "errors", errors.map(linked));
	}
	return copy;
}

/** No causes: the shared empty list. */
const NO_CAUSES: readonly unknown[] = [];

/**
 * What an error was caused by: its own `cause` and an `AggregateError`'s own `errors`, data only (most errors have
 * none: no list made).
 */
function causesOf(error: Error): readonly unknown[] {
	const cause = ownData(error, "cause");
	const errors = errorsOf(error) ?? NO_CAUSES;
	return cause === undefined ? errors : [cause, ...errors];
}

/**
 * An `AggregateError`'s own `errors`, when they are a list: its entries read as own data fields into a list of
 * Chord's own (no iteration, spread or `map` of the plugin's array, no element getter run; an accessor's entry is
 * left `undefined`).
 */
function errorsOf(error: Error): readonly unknown[] | undefined {
	if (!(error instanceof AggregateError)) return undefined;
	const errors = ownData(error, "errors");
	if (!Array.isArray(errors)) return undefined;
	const length = ownData(errors, "length");
	if (typeof length !== "number") return undefined;
	const entries: unknown[] = [];
	for (let index = 0; index < length; index++) entries.push(ownData(errors, String(index)));
	return entries;
}

/**
 * `value`'s own data field `key`: what its maker set, never an accessor run (a plugin's getter may throw or close
 * over its code).
 */
function ownData(value: object, key: string): unknown {
	const descriptor = Object.getOwnPropertyDescriptor(value, key);
	return descriptor !== undefined && Object.hasOwn(descriptor, "value") ? descriptor.value : undefined;
}

/** `error`'s stack made text, or `undefined` when there is none or reading it threw (a `prepareStackTrace` of an app's). */
function stackOf(error: Error): string | undefined {
	try {
		const { stack } = error;
		return stack === undefined ? undefined : String(stack);
	} catch {
		return undefined;
	}
}

/** `error` copied without its causes; never throws: an error it cannot read becomes one that says so. */
function shell(error: Error): Error {
	try {
		return copyOf(error);
	} catch {
		// A copy never fails the store that keeps it (a message getter of a plugin's class that throws).
		return unreadable();
	}
}

/** An inert error saying that an error could not be read. */
function unreadable(): Error {
	const copy = withoutStack(() => new Error("an error that could not be read"));
	markKept(copy);
	return copy;
}

/** `error` copied without its causes: its class the platform's, its stack text, its own data fields JSON data. */
function copyOf(error: Error): Error {
	const copy = bare(error);
	const stack = stackOf(error);
	if (stack !== undefined) define(copy, "stack", stack);
	const name = textOf(error.name);
	if (copy.name !== name) define(copy, "name", name);
	const target = copy as unknown as Record<string, unknown>;
	for (const key of Object.keys(error)) {
		// Causes only through the walk (`keptError`): read here too, a chain's every suffix would be copied as data. An
		// aggregate's errors too; another error's `errors` field is data (a validator's list of failures).
		if (key === "cause" || (key === "errors" && error instanceof AggregateError) || Object.hasOwn(copy, key))
			continue;
		const value = keptValue(ownData(error, key));
		if (value !== undefined) target[key] = value;
	}
	markKept(copy);
	return copy;
}

/** A new error of `error`'s platform class with its message (and a ChordError's or PluginError's fields), no stack. */
function bare(error: Error): Error {
	const message = textOf(error.message);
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

/** `value` as text: an error's message or name is a plugin's value. */
function textOf(value: unknown): string {
	return typeof value === "string" ? value : String(value);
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

/**
 * `value` as kept data: a primitive as it is, an object as its JSON data, with no prototype where it had none (what it
 * is shows in the copy: `String` reads no such object, `thrownMessage` names it by its type); `undefined` for what has
 * none.
 */
function keptValue(value: unknown): unknown {
	if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")
		return value;
	if (typeof value !== "object") return undefined;
	try {
		const text = JSON.stringify(value);
		if (text === undefined) return undefined;
		const copy: unknown = JSON.parse(text);
		// A plugin's value (a trust boundary): a proxy's trap that throws here is the catch's, as its JSON's is.
		return Object.getPrototypeOf(value) === null && copy !== null && typeof copy === "object" && !Array.isArray(copy)
			? Object.assign(Object.create(null), copy)
			: copy;
	} catch {
		// Not JSON (a loop, a BigInt, a throwing toJSON): nothing of it is kept.
		return undefined;
	}
}

/** Sets `key` on a copy as an error's own fields are set: not enumerable, writable. */
function define(copy: Error, key: PropertyKey, value: unknown): void {
	Object.defineProperty(copy, key, { value, writable: true, configurable: true });
}
