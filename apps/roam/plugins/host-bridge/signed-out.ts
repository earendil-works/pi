// The signed-out page's bridge (`spec/README.md`, "Signed out"): Pi Roam starts no plugin without a sign-in, so the
// base runs this as plain script in every page's HTML. It speaks the handshake and says `signedOut` to a host naming
// `signIn`; it reads only what it uses of the host's messages and carries no schema code, so the HTML stays small.

import { Handshake, type NumberedHello, type NumberedValues } from "./handshake.ts";
import type { Capability } from "./spec/schemas.ts";
import { CAPABILITIES_MAX, CAPABILITY_NAME_MAX, codePointsEnd, inThisVersion, VERSION } from "./spec/wire.ts";
import { hostTransport } from "./transport.ts";

/** Starts the signed-out page's bridge to its host; nothing without a host (a browser tab, a same-origin frame). */
export function signedOutBridge(): void {
	const transport = hostTransport();
	if (transport === undefined) return;
	const handshake = new Handshake<Hello, NumberedValues, never>(transport, read, {
		hello: (hello) => {
			// Numbered as this `hello`: a host takes it only at or above its latest one, as a `ready`.
			if (hello.signIn) handshake.send({ kind: "signedOut", version: VERSION, sequence: hello.sequence });
		},
	});
}

/** A host `hello` as far as this script reads it: its number and whether it names `signIn`. */
type Hello = NumberedHello & { readonly signIn: boolean };

/** `value` as this script reads it (a trust boundary: whatever the host sent); everything else is ignored quietly. */
function read(value: unknown): Hello | NumberedValues | undefined {
	return helloOf(value) ?? valuesOf(value);
}

/** The capability this script answers. */
const SIGN_IN: Capability = "signIn";

/**
 * `value`'s number and whether it names `signIn`, when it is a host `hello` in this version with a valid number and
 * capabilities (a string of 1 to `CAPABILITY_NAME_MAX` code points each, at most `CAPABILITIES_MAX`); else
 * `undefined`. A hole in the list reads as `undefined`, so a sparse list is refused too.
 */
function helloOf(value: unknown): Hello | undefined {
	if (!ofKind(value, "hello")) return undefined;
	// In this version, of this kind: an object, its fields checked below.
	const { sequence, capabilities } = value as { readonly sequence?: unknown; readonly capabilities?: unknown };
	if (!isSequence(sequence) || !Array.isArray(capabilities) || capabilities.length > CAPABILITIES_MAX)
		return undefined;
	const names: readonly unknown[] = capabilities;
	for (const name of names)
		if (typeof name !== "string" || name === "" || codePointsEnd(name, CAPABILITY_NAME_MAX) < name.length)
			return undefined;
	return { kind: "hello", sequence, signIn: names.includes(SIGN_IN) };
}

/** `value` with its number when it is a host `values` in this version, else `undefined`. */
function valuesOf(value: unknown): NumberedValues | undefined {
	if (!ofKind(value, "values")) return undefined;
	// In this version, of this kind: an object, its number checked below (a trust boundary).
	const { sequence } = value as { readonly sequence?: unknown };
	return isSequence(sequence) ? { kind: "values", sequence } : undefined;
}

/** Whether `value` is a message of `kind` in this bridge's version (a trust boundary: whatever the host sent). */
function ofKind(value: unknown, kind: string): boolean {
	return inThisVersion(value) && "kind" in value && value.kind === kind;
}

/** Whether `value` is a number a host gives: an integer from 1 to 2^53 - 1 (`spec/schemas.ts`, `Sequence`). */
function isSequence(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}
