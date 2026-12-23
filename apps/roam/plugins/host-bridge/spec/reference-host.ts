// A host's handshake rules in a few lines (`README.md`, "The handshake" and "Signed out"): what it covers, sends and
// takes as signed out for each event. The traces of `conformance.ts` run against it here and in every host.

import { readPageMessage } from "./schemas.ts";

/** What happens to a host: a page message (whatever it is), a commit (the apps only), or its values changed. */
export type HostEvent =
	| { readonly kind: "page"; readonly message: unknown }
	| { readonly kind: "commit" }
	| { readonly kind: "values-changed" };

/** What a host sends the page, by kind and number. */
export type HostSend = { readonly kind: "hello" | "values"; readonly sequence: number };

/** A host's cover and its numbers, by the core's rules. */
export class ReferenceHost {
	/** Whether the page is covered. */
	covered = true;
	/**
	 * Whether the page said it has no sign-in (`signedOut`, capability `signIn`), numbered at or above the latest `hello`:
	 * the page stays covered until the host signs in (no event of the core), and nothing more is asked or sent meanwhile,
	 * as the apps' window keeps `signedOut` until a sign-in.
	 */
	signedOut = false;
	/** The number of the latest `hello` sent, while its `ready` is awaited. */
	#asked: number | undefined;
	/** The number of the latest `hello` sent, until the page leaves (`bye`, a foreign page). */
	#latest: number | undefined;
	/** The number of the latest message sent with values; numbers start at 1. */
	#sequence = 0;

	/** Takes `event`; what the host sends for it. */
	take(event: HostEvent): HostSend[] {
		if (this.signedOut) return [];
		switch (event.kind) {
			case "commit":
				return [this.#hello()];
			case "values-changed":
				this.#sequence++;
				return [{ kind: "values", sequence: this.#sequence }];
			case "page":
				return this.#page(event.message);
		}
	}

	#page(message: unknown): HostSend[] {
		const reading = readPageMessage(message);
		switch (reading.kind) {
			case "foreign":
				// No bridge this host speaks: covered, nothing asked.
				this.#left();
				return [];
			case "ignore":
			case "report":
				return [];
			case "take":
				break;
		}
		switch (reading.message.kind) {
			case "hello":
				return [this.#hello()];
			case "ready":
				if (this.#asked !== undefined && reading.message.sequence >= this.#asked) {
					this.covered = false;
					this.#asked = undefined;
				}
				return [];
			case "signedOut":
				// Told by number, as `ready`: one answering an older `hello` is a document before's.
				if (this.#latest !== undefined && reading.message.sequence >= this.#latest) {
					this.signedOut = true;
					this.covered = true;
				}
				return [];
			case "bye":
				this.#left();
				return [];
			case "appearance":
			case "pointer":
			case "route":
			case "drag":
			case "download":
			case "haptic":
			case "share":
			case "keys":
			case "composed":
				return [];
		}
	}

	/** Covers the page and asks it for `ready` with the next number. */
	#hello(): HostSend {
		this.covered = true;
		this.#asked = ++this.#sequence;
		this.#latest = this.#asked;
		return { kind: "hello", sequence: this.#asked };
	}

	/** The page's bridge left (`bye`) or is none the host speaks: covered, nothing asked, no answer of it counts. */
	#left(): void {
		this.covered = true;
		this.#asked = undefined;
		this.#latest = undefined;
	}
}
