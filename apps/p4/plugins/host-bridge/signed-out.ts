// The host bridge on a page with no sign-in (ERNDL-1474, section 6, `signIn`): p4 starts plugins only in a signed-in
// page, so the page's bridge (`page-bridge.ts`) never runs there, and the host would cover it for good. This script
// runs there instead, as plain script in the page's HTML: p4's base runs it, in the page's head, only when the page
// holds no sign-in. It speaks the core over the same transports (`transport.ts`): `hello` at once and when restored
// from the back-forward cache; after each host `hello`, `signedOut` numbered as it to a host that names `signIn`, then
// `ready` once the visit's frame with content is on screen (`frames.ts`), with the latest number the host gave; `bye`
// when the document is hidden, after which it takes nothing until restored. It applies no values and answers no other
// capability: the signed-out view is a centered message the host covers or shows as it is.
//
// It reads only what it uses of the host's messages: a host `hello` with a valid number and capabilities (its values
// unread, so one the page's bridge would report for its values is still answered), and the number of a `values`.
// Everything else is ignored quietly. It carries no schema code, so every page's HTML stays small.

import type { Capability, PageMessage } from "./bridge.ts";
import { afterFrames, whenShown } from "./frames.ts";
import { hostTransport, type Taken, type Transport } from "./transport.ts";
import { CAPABILITIES_MAX, CAPABILITY_NAME_MAX, inThisVersion, VERSION } from "./wire.ts";

/** Starts the signed-out page's bridge to its host; nothing without a host (a browser tab, a same-origin frame). */
export function signedOutBridge(): void {
	const transport = hostTransport();
	if (transport !== undefined) new SignedOutBridge(transport);
}

/** The signed-out page's bridge to its host over `transport`. */
class SignedOutBridge {
	readonly #transport: Transport;
	/** Whether the document is on screen for a visit: from its start or restore until it is hidden. */
	#visiting = true;
	/** Whether this visit's handshake is answered: from a host `hello` until the document is hidden. */
	#answered = false;
	/** Whether the page owes the host `ready`: after each host `hello` until it answered. */
	#owed = false;
	/** Whether this visit's frame with content is on screen. */
	#shown = false;
	/** Whether the document's first frame with content was ever on screen, in any visit. */
	#rendered = false;
	/** Cancels the wait for this visit's frame. */
	#cancelShown: () => void;
	/** The latest number the host gave; 0 before any (the host's numbers start at 1). */
	#sequence = 0;

	constructor(transport: Transport) {
		this.#transport = transport;
		transport.listen((message) => this.#received(message));
		addEventListener("pagehide", () => this.#hidden());
		addEventListener("pageshow", (event) => {
			if (event.persisted) this.#restored();
		});
		this.#greet();
		this.#cancelShown = whenShown(() => this.#onScreen());
	}

	/** The document is hidden: the visit ends (ERNDL-1474, section 4), and its `bye` goes. */
	#hidden(): void {
		this.#visiting = false;
		this.#answered = false;
		this.#owed = false;
		this.#cancelShown();
		this.#transport.depart();
	}

	/**
	 * The document is restored from the back-forward cache: a new visit, which says `hello` at once and answers only
	 * once a frame of it is on screen: fresh frames when the document had rendered (its first paint was an earlier
	 * visit's), else its first frame with content, as at the start.
	 */
	#restored(): void {
		this.#visiting = true;
		this.#shown = false;
		this.#cancelShown();
		this.#greet();
		const onScreen = () => this.#onScreen();
		this.#cancelShown = this.#rendered ? afterFrames(2, onScreen) : whenShown(onScreen);
	}

	#onScreen(): void {
		this.#rendered = true;
		this.#shown = true;
		this.#answer();
	}

	#greet(): void {
		this.#send({ kind: "hello", version: VERSION, appearance: "system" });
	}

	#send(message: PageMessage): void {
		this.#transport.send(message);
	}

	/** Takes a host's message (a trust boundary); its kind when the page took it, which fixes a framed host's origin. */
	#received(message: unknown): Taken | undefined {
		if (!this.#visiting) return undefined;
		const hello = helloOf(message);
		if (hello !== undefined) {
			this.#answered = true;
			this.#owed = true;
			this.#sequence = Math.max(this.#sequence, hello.sequence);
			// Numbered as this `hello`: a host takes it only at or above its latest one, as a `ready` (section 6).
			if (hello.signIn) this.#send({ kind: "signedOut", version: VERSION, sequence: hello.sequence });
			this.#answer();
			return { kind: "hello" };
		}
		const values = valuesNumberOf(message);
		// Before the visit's host `hello` a change is not this visit's (ERNDL-1474, section 4).
		if (values === undefined || !this.#answered) return undefined;
		this.#sequence = Math.max(this.#sequence, values);
		return { kind: "values" };
	}

	/** Answers the host's latest `hello` with `ready` once the visit's frame with content is on screen. */
	#answer(): void {
		if (!this.#owed || !this.#shown) return;
		this.#owed = false;
		this.#send({ kind: "ready", version: VERSION, sequence: this.#sequence });
	}
}

/** A host `hello` as far as this script reads it: its number, and whether it names `signIn`. */
type Hello = { readonly sequence: number; readonly signIn: boolean };

/** The capability this script answers. */
const SIGN_IN: Capability = "signIn";

/**
 * `value`'s number and whether it names `signIn`, when it is a host `hello` in this version with a valid number and
 * capabilities; else `undefined` (a trust boundary: whatever the host sent). The capabilities are read by index in
 * one bounded loop that calls none of the array's methods (a host's may be replaced): a hole or a name of no
 * capability's length is refused, without throwing.
 */
function helloOf(value: unknown): Hello | undefined {
	if (!ofKind(value, "hello")) return undefined;
	// In this version, of this kind: an object, its fields checked below.
	const { sequence, capabilities } = value as { readonly sequence?: unknown; readonly capabilities?: unknown };
	if (!isSequence(sequence) || !Array.isArray(capabilities) || capabilities.length > CAPABILITIES_MAX)
		return undefined;
	let signIn = false;
	for (let index = 0; index < capabilities.length; index++) {
		const name: unknown = capabilities[index];
		if (typeof name !== "string" || !isCapabilityName(name)) return undefined;
		if (name === SIGN_IN) signIn = true;
	}
	return { sequence, signIn };
}

/** `value`'s number when it is a host `values` in this version, else `undefined`. */
function valuesNumberOf(value: unknown): number | undefined {
	if (!ofKind(value, "values")) return undefined;
	// In this version, of this kind: an object, its number checked below (a trust boundary).
	const { sequence } = value as { readonly sequence?: unknown };
	return isSequence(sequence) ? sequence : undefined;
}

/** Whether `value` is a message of `kind` in this bridge's version (a trust boundary: whatever the host sent). */
function ofKind(value: unknown, kind: string): boolean {
	return inThisVersion(value) && "kind" in value && value.kind === kind;
}

/** Whether `value` is a number a host gives: an integer from 0 to 2^53 - 1 (`bridge.ts`, `Sequence`). */
function isSequence(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Whether `name` has a capability's length: 1 to `CAPABILITY_NAME_MAX` code points, a lone surrogate one, as the
 * schema counts (`bridge.ts`). At most twice that many UTF-16 units are read.
 */
function isCapabilityName(name: string): boolean {
	if (name.length === 0 || name.length > 2 * CAPABILITY_NAME_MAX) return false;
	let points = 0;
	for (let index = 0; index < name.length; index++) {
		const unit = name.charCodeAt(index);
		const next = name.charCodeAt(index + 1);
		// A high surrogate followed by a low one is one code point; any other unit is one too.
		if (unit >= 0xd800 && unit <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) index++;
		points++;
	}
	return points <= CAPABILITY_NAME_MAX;
}
