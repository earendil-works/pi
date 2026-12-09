// A link that tells its owner of its close after its user's close listener ran: the base gives the route this link
// around a started worker's (`route-recovery.ts`), so a recover held for the address runs once the route has handled
// that close (a link closed before its handshake fails the route's holders; the recover then resolves the address
// again). Once closed it keeps neither its user's listener nor its owner's callback.

import type { Link } from "@earendil-works/p4/v1";

/** `inner`, with `closed` told once, after its user's close listener, whichever side closed it. */
export class ClosingLink implements Link {
	readonly #inner: Link;
	#closed: (() => void) | undefined;
	#listener: (() => void) | undefined;
	#done = false;

	constructor(inner: Link, closed: () => void) {
		this.#inner = inner;
		this.#closed = closed;
		inner.onClose(() => {
			// Taken before anyone is told: whoever is told meets this link closed and clear.
			const listener = this.#listener;
			const told = this.#closed;
			this.#done = true;
			this.#listener = undefined;
			this.#closed = undefined;
			listener?.();
			told?.();
		});
	}

	send(message: Uint8Array): void {
		this.#inner.send(message);
	}

	onMessage(listener: (message: Uint8Array) => void): void {
		this.#inner.onMessage(listener);
	}

	close(): void {
		this.#inner.close();
	}

	onClose(listener: () => void): void {
		if (this.#done) listener();
		else this.#listener = listener;
	}
}
