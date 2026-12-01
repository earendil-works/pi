// Durable's identifiers: numeric record IDs and seqs given their brands at a trusted boundary, and the strings Storage
// indexes as plain text (task kinds, request IDs, document kinds and keys) with what they may hold.

import type { Id, Seq } from "./types.ts";

/** Apply an erased ID brand at a trusted numeric allocation or decoding boundary. */
export function idFromNumber<I extends Id<string>>(value: number): I {
	return value as I;
}

/** Apply the erased commit-sequence brand at a trusted storage boundary. */
export function seqFromNumber(value: number): Seq {
	return value as Seq;
}

/** An identity string, by what it names. */
export type Identity = "Task kind" | "Request ID" | "Document kind" | "Document key";

/**
 * Why `value` cannot be the identity `what`, or `undefined` when it can. Backends keep identities as plain text: a lone
 * surrogate becomes U+FFFD in some SQLite bindings and Chord's store refuses NUL. An empty request ID or document key
 * would match Chord's `""` for an absent one.
 */
export function identityProblem(what: Identity, value: string): string | undefined {
	if (value === "" && (what === "Request ID" || what === "Document key")) return `${what} must not be empty`;
	if (!value.isWellFormed() || value.includes("\0")) {
		return `${what} ${JSON.stringify(value)} contains a lone surrogate or NUL`;
	}
	return undefined;
}

/** Throws a `TypeError` for an identity `identityProblem` refuses, where it enters Durable. */
export function checkIdentity(what: Identity, value: string): void {
	const problem = identityProblem(what, value);
	if (problem !== undefined) throw new TypeError(problem);
}
