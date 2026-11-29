// A worker's link that also tells who closed it: this side (the route's heartbeat, a protocol error, the server's
// close) or the worker's (it exits, or it dropped its IPC channel and may live on), whoever listens to it as the
// route's link. The worker process arms its kill on either (`worker-process.ts`); its own exit closes the link without
// telling (`end`), since the exit tells.

import type { Link } from "@earendil-works/p4/v1";

/** Who closed a worker's link. */
export type LinkClosed = { readonly by: "server" } | { readonly by: "worker" };

/** `inner` with `closed` told once, when either side closes it first; the route's own close listener runs too. */
export class TellingLink implements Link {
	readonly #inner: Link;
	readonly #closed: (closed: LinkClosed) => void;
	#listener: (() => void) | undefined;
	#done = false;

	constructor(inner: Link, closed: (closed: LinkClosed) => void) {
		this.#inner = inner;
		this.#closed = closed;
		inner.onClose(() => {
			const here = this.#done;
			this.#done = true;
			this.#listener?.();
			if (!here) closed({ by: "worker" });
		});
	}

	send(message: Uint8Array): void {
		this.#inner.send(message);
	}

	onMessage(listener: (message: Uint8Array) => void): void {
		this.#inner.onMessage(listener);
	}

	close(): void {
		if (this.#done) return;
		this.#done = true;
		this.#closed({ by: "server" });
		this.#inner.close();
	}

	/** Closes the link without telling: its worker exited, which the exit tells. */
	end(): void {
		if (this.#done) return;
		this.#done = true;
		this.#inner.close();
	}

	onClose(listener: () => void): void {
		if (this.#done) listener();
		else this.#listener = listener;
	}
}
