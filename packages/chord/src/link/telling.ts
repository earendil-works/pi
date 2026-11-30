// A link that tells who closed it: this side (`close`: a heartbeat, a protocol error, a shutdown) or the peer's (the
// inner link's close: the peer exited, or dropped its channel and may live on), and closes without telling (`end`) when
// something else tells already (a child process's exit). The workers component's processes use it, and so does an
// app's own runner (ERNDL-1309).

import type { Link } from "./link.ts";

/** What a telling link tells, once, whichever side closes it first. */
export type TellingLinkEvents = {
	/** This side closed it (`close`) while the peer may live. */
	readonly linkLost: () => void;
	/** The peer's side closed it (it exits, or it closed its channel and may live on). */
	readonly linkClosed: () => void;
};

/**
 * `inner` that tells `events` once who closed it first; the one listener its user sets (`onClose`, a host's) runs
 * either way, also when set after the close. Once closed it keeps neither: a link kept after its close keeps nothing
 * its callbacks reach.
 */
export class TellingLink implements Link {
	readonly #inner: Link;
	#events: TellingLinkEvents | undefined;
	#listener: (() => void) | undefined;
	#closed = false;

	constructor(inner: Link, events: TellingLinkEvents) {
		this.#inner = inner;
		this.#events = events;
		inner.onClose(() => {
			// Taken before anyone is told: a listener that closes or ends this link meets it closed and clear.
			const events = this.#events;
			const listener = this.#listener;
			this.#closed = true;
			this.#events = undefined;
			this.#listener = undefined;
			listener?.();
			events?.linkClosed();
		});
	}

	send(message: Uint8Array): void {
		this.#inner.send(message);
	}

	onMessage(listener: (message: Uint8Array) => void): void {
		this.#inner.onMessage(listener);
	}

	close(): void {
		if (this.#closed) return;
		const events = this.#events;
		this.#closed = true;
		this.#events = undefined;
		events?.linkLost();
		this.#inner.close();
	}

	/** Closes the link without telling: something else tells why it ended (its child process's exit). */
	end(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#events = undefined;
		this.#inner.close();
	}

	onClose(listener: () => void): void {
		if (this.#closed) listener();
		else this.#listener = listener;
	}
}
