// The handshake both pages' bridges speak (`spec/README.md`, "The handshake"): one visit per document shown, the host's
// numbers, the `ready` owed after each host `hello`, and one paint rule for when it goes. A bridge adds what its page
// does with the host's messages through `HandshakeHooks`.

import { afterFrames, whenShown } from "./frames.ts";
import type { Appearance, PageMessage } from "./spec/schemas.ts";
import { VERSION } from "./spec/wire.ts";
import type { Reader, Transport } from "./transport.ts";

/** A host `hello` as far as the handshake reads it: its number. */
export type NumberedHello = { readonly kind: "hello"; readonly sequence: number };

/** A host `values` as far as the handshake reads it: its number. */
export type NumberedValues = { readonly kind: "values"; readonly sequence: number };

/** A capability's message from the host. */
export type CapabilityMessage = { readonly kind: "pointer" | "navigate" | "download" | "over" | "drop" };

/**
 * What a bridge does with the host's messages the handshake took; values come with the `origin` they came from
 * (`undefined`: an app's).
 */
export type HandshakeHooks<H extends NumberedHello, V extends NumberedValues, C extends CapabilityMessage> = {
	/**
	 * Values newer than the page's, from a host `hello` (before `hello`) or a `values` of an answered visit. A bridge
	 * that takes them applies them, so an owed `ready` waits for their frames; one without it applies none.
	 */
	values?(message: H | V, origin: string | undefined): void;
	/** A host `hello` answered the visit: its capabilities, also when its values are stale. */
	hello(message: H): void;
	/** A capability's message, during an answered visit. */
	capability?(message: C): void;
	/** The visit ended: the document was hidden, or the bridge stopped. */
	ended?(): void;
};

/**
 * The visit of the document shown now: `waiting` for the host's `hello` (from the start, a restore, or the end of the
 * visit before); answered, it owes `ready` (`owed`, `settled` once two frames began since the latest `hello` or values
 * applied), or said it (`ready`).
 */
type Visit =
	| { readonly kind: "waiting" }
	| { readonly kind: "owed"; readonly settled: boolean }
	| { readonly kind: "ready" };

/** The page's side of the handshake over `transport`, reading the host's messages with `read`. */
export class Handshake<H extends NumberedHello, V extends NumberedValues, C extends CapabilityMessage> {
	readonly #transport: Transport;
	readonly #hooks: HandshakeHooks<H, V, C>;
	readonly #stopListening: () => void;
	#visit: Visit = { kind: "waiting" };
	#appearance: Appearance;
	#toldAppearance: Appearance;
	/** The highest number the host gave; 0 before any (the host's numbers start at 1). It survives the visits. */
	#sequence = 0;
	/** Whether the document's first content was ever on screen. */
	#rendered = false;
	readonly #cancelRendered: () => void;
	#cancelSettle = (): void => {};
	readonly #hidden = (): void => {
		this.#endVisit();
		this.#transport.depart();
	};
	readonly #restored = (event: PageTransitionEvent): void => {
		if (!event.persisted) return;
		this.#transport.arrive();
		this.#greet();
	};

	constructor(
		transport: Transport,
		read: Reader<H | V | C>,
		hooks: HandshakeHooks<H, V, C>,
		appearance: Appearance = "system",
	) {
		this.#appearance = appearance;
		this.#toldAppearance = appearance;
		this.#transport = transport;
		this.#hooks = hooks;
		this.#stopListening = transport.listen(read, (message, origin) => this.#received(message, origin));
		addEventListener("pagehide", this.#hidden);
		addEventListener("pageshow", this.#restored);
		this.#greet();
		this.#cancelRendered = whenShown(() => {
			this.#rendered = true;
			this.#answer();
		});
	}

	/** The highest number the host gave, which `ready` and a capability's answers say. */
	get sequence(): number {
		return this.#sequence;
	}

	/** Remembers the raw preference and reports changes only in an answered visit. */
	setAppearance(preference: Appearance): void {
		this.#appearance = preference;
		if (this.#visit.kind !== "waiting") this.#tellAppearance();
	}

	/** Sends `message` to the host. */
	send(message: PageMessage): void {
		this.#transport.send(message);
	}

	/** Ends the visit and the handshake, and tells the host: the page's answers stand no more. */
	stop(): void {
		this.send({ kind: "bye", version: VERSION });
		this.#stopListening();
		removeEventListener("pagehide", this.#hidden);
		removeEventListener("pageshow", this.#restored);
		this.#cancelRendered();
		this.#endVisit();
	}

	#greet(): void {
		this.#toldAppearance = this.#appearance;
		this.send({ kind: "hello", version: VERSION, appearance: this.#appearance });
	}

	#tellAppearance(): void {
		if (this.#appearance === this.#toldAppearance) return;
		this.#toldAppearance = this.#appearance;
		this.send({ kind: "appearance", version: VERSION, preference: this.#appearance });
	}

	#endVisit(): void {
		this.#visit = { kind: "waiting" };
		this.#cancelSettle();
		this.#hooks.ended?.();
	}

	#received(message: H | V | C, origin: string | undefined): void {
		switch (message.kind) {
			case "hello":
				this.#take(message, origin);
				this.#settle();
				this.#hooks.hello(message);
				this.#tellAppearance();
				return;
			case "values":
				// Values before the visit's `hello` are not this visit's: that `hello` brings them.
				if (this.#visit.kind === "waiting" || !this.#take(message, origin)) return;
				if (this.#visit.kind === "owed" && this.#hooks.values !== undefined) this.#settle();
				return;
			default:
				if (this.#visit.kind !== "waiting") this.#hooks.capability?.(message);
		}
	}

	/** Takes `message`'s number when it is newer than the page's, its values to the bridge; whether it was. */
	#take(message: H | V, origin: string | undefined): boolean {
		if (message.sequence <= this.#sequence) return false;
		this.#sequence = message.sequence;
		this.#hooks.values?.(message, origin);
		return true;
	}

	/** Owes `ready` once two frames began from now: the first paints what changed, the second begins after it. */
	#settle(): void {
		this.#cancelSettle();
		this.#visit = { kind: "owed", settled: false };
		this.#cancelSettle = afterFrames(2, () => {
			this.#visit = { kind: "owed", settled: true };
			this.#answer();
		});
	}

	#answer(): void {
		if (this.#visit.kind !== "owed" || !this.#visit.settled || !this.#rendered) return;
		this.#visit = { kind: "ready" };
		this.send({ kind: "ready", version: VERSION, sequence: this.#sequence });
	}
}
