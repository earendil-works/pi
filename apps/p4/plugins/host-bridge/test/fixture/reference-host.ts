// A host of the bridge's core in a few lines (ERNDL-1474, section 4, "The host"), against which the fixture's traces
// (`conformance.ts`) are checked: what a host covers and sends for each event, nothing of a window or a frame. Every
// host implements these rules in its own language and runs the same traces (`conformance.json`); this one is their
// reference, and the page side's test runs it (`../fixture.test.ts`).

import { readPageMessage } from "../../bridge.ts";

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
	/** The number of the latest `hello` sent, while its `ready` is awaited. */
	#asked: number | undefined;
	/** The number of the latest message sent with values; numbers start at 1. */
	#sequence = 0;

	/** Takes `event`; what the host sends for it. */
	take(event: HostEvent): HostSend[] {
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
				// No bridge this host speaks: covered, nothing asked (section 5).
				this.covered = true;
				this.#asked = undefined;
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
			case "bye":
				this.covered = true;
				this.#asked = undefined;
				return [];
			case "appearance":
			case "pointer":
			case "route":
			case "signedOut":
				return [];
		}
	}

	/** Covers the page and asks it for `ready` with the next number. */
	#hello(): HostSend {
		this.covered = true;
		this.#asked = ++this.#sequence;
		return { kind: "hello", sequence: this.#asked };
	}
}
