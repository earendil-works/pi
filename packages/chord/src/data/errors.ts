// ChordError: Chord's one error type, its codes and reasons (link protocol) and its wire form; and PluginError, what a
// plugin throws to give its callers a code of its own.

import type { JsonValue } from "../json.ts";

/**
 * The link protocol's version, announced in `hello`: a peer of another version is refused at its hello. Changing a
 * message, a wire format, what an index means or the error table below (adding or moving a code or reason) bumps it.
 * 6 since the `principal` message (`host.updatePrincipal`), 5 since ERNDL-1477 (`hold.rebind`: a relay's re-hold of a
 * hold that had its first `bound`), 4 since a `bound`'s `granted` indexed a version's ticks and the members they give,
 * 3 since ERNDL-1242 (the `follow` message, `hold.follows`, `state` entries' `fresh`).
 */
export const PROTOCOL_VERSION = 6;

/** Every code with the reasons it may carry. `invalid` requires a reason; every other code may omit it. */
export const CHORD_ERROR_REASONS = {
	invalid: ["args", "params", "member", "host_address", "reentrant", "read_after_bulk", "cycle"],
	contract_mismatch: ["updating"],
	forbidden: ["revoked"],
	gone: [],
	not_ready: [],
	// No reason: released by its holder. `ended`: its object ended; `closed`: its host, store or native closed;
	// `settled`: used after the call or run it belonged to settled; `version`: an old handle after a migration;
	// `discarded`: a transaction cut at the seal.
	released: ["ended", "closed", "settled", "version", "discarded"],
	too_large: ["part"],
	// `undeclared`: a registry no plugin serves on this host; `version`: waiting for a dependency refused for its version
	// (it heals with another host's reload); `reload_cycle`: old work waiting on its own drain during a reload.
	unavailable: ["locked", "park_timeout", "busy", "storage_failed", "undeclared", "version", "reload_cycle"],
	aborted: [],
} as const;

export type ChordErrorCode = keyof typeof CHORD_ERROR_REASONS;

export type ChordErrorReason<C extends ChordErrorCode = ChordErrorCode> = (typeof CHORD_ERROR_REASONS)[C][number];

/** The wire form of a ChordError and its constructor argument: one member per code, so wrong pairings fail to type. */
type ChordErrorJson = { [C in ChordErrorCode]: ErrorFields<C> }[ChordErrorCode];

type ErrorFields<C extends ChordErrorCode> = {
	readonly code: C;
	readonly message: string;
	readonly details?: JsonValue;
} & (C extends "invalid"
	? { readonly reason: ChordErrorReason<C> }
	: [ChordErrorReason<C>] extends [never]
		? { readonly reason?: undefined }
		: { readonly reason?: ChordErrorReason<C> });

class ChordErrorClass extends Error {
	readonly code: ChordErrorCode;
	readonly reason: ChordErrorReason | undefined;
	readonly details: JsonValue | undefined;

	constructor(init: ChordErrorJson, options?: ErrorOptions) {
		super(init.message, options);
		this.name = "ChordError";
		this.code = init.code;
		this.reason = init.reason;
		this.details = init.details;
	}

	/** The wire form; stack and cause never cross a link. */
	toJSON(): ChordErrorJson {
		const { code, reason, message, details } = this;
		// The fields were copied from a ChordErrorJson, so the pairing holds.
		return {
			code,
			...(reason === undefined ? {} : { reason }),
			message,
			...(details === undefined ? {} : { details }),
		} as ChordErrorJson;
	}
}

/** A Chord failure. Narrowing on `code` narrows `reason`. */
export type ChordError = ChordErrorClass & ChordErrorJson;

/**
 * Creates a ChordError: `new ChordError({ code: "invalid", reason: "args", message })`. A class cannot declare its
 * instances as a tagged union; this constructor signature does.
 */
export const ChordError = ChordErrorClass as new (init: ChordErrorJson, options?: ErrorOptions) => ChordError;

/**
 * A ChordError made where something ends (an object, a reference, a hold, a link) to reject whoever still waits on
 * it, often nobody, or that describes a state rather than a throw (a dependency waited for): made without a stack. Its
 * stack would name Chord's code that ended the thing or found the state, never the caller the error reaches, and
 * capturing and formatting it was a quarter of the time an object's rebuild takes.
 */
export function stackless(init: ChordErrorJson, options?: ErrorOptions): ChordError {
	const error = withoutStack(() => new ChordError(init, options));
	// No frames and only its own JSON fields: inert as it is, unless a cause is kept with it (`keptError`).
	if (options?.cause === undefined) markKept(error);
	return error;
}

/** What `make` returns, any error it constructs made without a stack (V8 captures no frame). */
export function withoutStack<T>(make: () => T): T {
	const limit = frames.stackTraceLimit;
	frames.stackTraceLimit = 0;
	try {
		return make();
	} finally {
		frames.stackTraceLimit = limit;
	}
}

/**
 * Marks an inert error (`keptError`'s copies, and a ChordError made without a stack or a cause): kept as it is. A
 * symbol of Chord's own, not enumerable: no wire form or JSON shows it.
 */
const KEPT: unique symbol = Symbol("chord.kept");

/** Marks `error` as inert (`KEPT`). */
export function markKept(error: Error): void {
	Object.defineProperty(error, KEPT, { value: true, writable: true, configurable: true });
}

/** Whether `error` is marked inert (`KEPT`): a copy, or made without a stack or a cause. */
export function isKept(error: Error): boolean {
	return Object.hasOwn(error, KEPT);
}

/** V8's count of frames a new error captures (Node, workerd, Chrome); another engine ignores it and captures as ever. */
const frames: ErrorConstructor & { stackTraceLimit?: number } = Error;

/** Whether `error` is a ChordError, optionally with the given code. */
export function isChordError<C extends ChordErrorCode = ChordErrorCode>(
	error: unknown,
	code?: C,
): error is Extract<ChordError, { readonly code: C }> {
	return error instanceof ChordError && (code === undefined || error.code === code);
}

/**
 * An error a plugin throws for its callers: its own `code`, a message and JSON `details`. Only these cross a link
 * (never a stack or a cause); a consumer rethrows it as a PluginError.
 */
export class PluginError extends Error {
	readonly code: string;
	readonly details: JsonValue | undefined;

	constructor(code: string, message: string, details?: JsonValue) {
		super(message);
		this.name = "PluginError";
		this.code = code;
		this.details = details;
	}
}

/**
 * A thrown value's message, never throwing: an error's `message`, any other value as `String` gives it. A value neither
 * conversion reads (no prototype, a throwing getter or `toString`: what plugin code may throw) is named by its type
 * alone.
 */
export function thrownMessage(error: unknown): string {
	try {
		return error instanceof Error ? String(error.message) : String(error);
	} catch {
		return `[an unprintable ${typeof error}]`;
	}
}

/** An `invalid` error with the given reason: a plugin throws it for arguments or params it refuses. */
export function invalid(
	reason: ChordErrorReason<"invalid">,
	message: string,
	details?: JsonValue,
): Extract<ChordError, { readonly code: "invalid" }> {
	// The constructor's return type cannot narrow on its argument.
	return new ChordError({ code: "invalid", reason, message, details }) as Extract<ChordError, { code: "invalid" }>;
}

/**
 * A `forbidden` error without a reason: what a plugin or an `authorize` throws for a principal it refuses (`revoked` is
 * Chord's own, for a revoked authority).
 */
export function forbidden(message: string, details?: JsonValue): Extract<ChordError, { readonly code: "forbidden" }> {
	// The constructor's return type cannot narrow on its argument.
	return new ChordError({ code: "forbidden", message, details }) as Extract<ChordError, { code: "forbidden" }>;
}

/** `error` itself when it is a ChordError, otherwise an `unavailable` error naming `label`, with `error` as cause. */
export function asChordError(error: unknown, label: string): ChordError {
	if (isChordError(error)) return error;
	const message = thrownMessage(error);
	return new ChordError({ code: "unavailable", message: `${label}: ${message}` }, { cause: error });
}

/**
 * Rebuilds a ChordError from a link. Checks the envelope only: a known code, a reason allowed for it (required for
 * `invalid`), a string message, no other keys. `details` is kept by reference. Made without a stack: its frames would be
 * the link's decoder, never where it was raised (another host), and a failure from the wire is often kept as a state.
 */
export function chordErrorFromJson(raw: unknown): ChordError {
	// Trust boundary: `raw` is fresh JSON from the link decoder.
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw envelopeError("not an object");
	const json = raw as Record<string, unknown>;
	for (const key of Object.keys(json)) if (!ENVELOPE_KEYS.has(key)) throw envelopeError(`unknown key "${key}"`);
	const { code, reason, message } = json;
	if (typeof code !== "string" || !Object.hasOwn(CHORD_ERROR_REASONS, code)) throw envelopeError("unknown code");
	const reasons: readonly string[] = CHORD_ERROR_REASONS[code as ChordErrorCode];
	if (reason === undefined ? code === "invalid" : !reasons.includes(reason as string)) {
		throw envelopeError(`reason not allowed for ${code}`);
	}
	if (typeof message !== "string") throw envelopeError("message is not a string");
	// The checks above establish the pairing.
	return stackless(json as ChordErrorJson);
}

const ENVELOPE_KEYS = new Set(["code", "reason", "message", "details"]);

function envelopeError(problem: string): Error {
	return new Error(`Invalid ChordError JSON: ${problem}`);
}
