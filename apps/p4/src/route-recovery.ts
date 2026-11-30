// A recover the runner asks for a session while the route has not settled that session's start (D196, D198): held,
// and run once the start settled, after the route handled its outcome, as Chord's workers component holds a rollout's
// recovery behind a failing start (D164). Without it a recover lands while the route still resolves or holds a link
// that never completes its handshake (a wrap returning its start late, or closing the route's end late): the route
// does nothing then, takes or fails that start afterwards, and the holders stay failed with nothing to resolve them.
//
// A start settles at its link's handshake (the worker is live: a held recover is dropped, nothing is left to recover),
// or when it fails: its start rejected, the route refused its link, or the link closed before its handshake (a held
// recover runs right after the route handled that). Two orders are relied on, each pinned by a test: the route reacts
// to the resolve's promise in its first reaction to it, before the reaction this file registers once the route awaits
// it; and the route's close listener on the link runs before this file is told (`ClosingLink`).

import type { Address, Link, RouteHandle, Session } from "@earendil-works/p4/v1";
import { ClosingLink } from "./closing-link.ts";

/** What a start gives the route, as far as recovery reads it: the link, and the route's callbacks. */
export type RouteStart = {
	readonly link: Link;
	readonly opened?: (incarnation: string) => void;
	readonly refused?: () => void;
};

/**
 * One start of `address`: whether a recover is held for it, whether its link completed its handshake or closed, and
 * whether the route handled the resolve's outcome (`handled`).
 */
type Unsettled = {
	readonly address: Address<typeof Session>;
	held: boolean;
	opened: boolean;
	closed: boolean;
	handled: boolean;
};

/** The route's controls for the runner, with `recover` held while its address's start is unsettled. */
export class RouteRecovery {
	readonly #route: RouteHandle<typeof Session>;
	/** The unsettled start of each address, by key: deleted when it settles. */
	readonly #starts = new Map<string, Unsettled>();
	/** The handle the runner gets (`ServerRuntime.sessions`). */
	readonly handle: RouteHandle<typeof Session>;

	constructor(route: RouteHandle<typeof Session>) {
		this.#route = route;
		this.handle = {
			retry: (address) => route.retry(address),
			suspend: (address) => route.suspend(address),
			recover: (address) => this.#recover(address),
		};
	}

	/**
	 * The route's resolve of `address`: `start`'s result, its link wrapped so its close is told after the route's, its
	 * handshake told too. The promise returned is the one the route awaits.
	 */
	resolve<R extends RouteStart>(address: Address<typeof Session>, start: () => Promise<R>): Promise<R> {
		const entry: Unsettled = { address, held: false, opened: false, closed: false, handled: false };
		this.#starts.set(address.key, entry);
		const resolving = (async (): Promise<R> => {
			const started = await start();
			const link = new ClosingLink(started.link, () => {
				entry.closed = true;
				if (entry.handled) this.#settle(entry);
			});
			return {
				...started,
				link,
				opened: (incarnation: string) => {
					started.opened?.(incarnation);
					entry.opened = true;
					if (entry.handled) this.#settle(entry);
				},
			};
		})();
		// The route awaits `resolving` as soon as this returns, before any microtask: a reaction registered in one runs
		// after the route's, so the route has taken, refused or failed the start when it runs.
		queueMicrotask(() => {
			const handled = (): void => {
				entry.handled = true;
				// Taken and not yet past its handshake or closed: its link settles it.
				if (entry.opened || entry.closed) this.#settle(entry);
			};
			resolving.then(handled, () => {
				entry.handled = true;
				this.#settle(entry);
			});
		});
		return resolving;
	}

	/** A recover for `address`: held while its start is unsettled (one per address), else asked of the route now. */
	#recover(address: Address<typeof Session>): void {
		const entry = this.#starts.get(address.key);
		if (entry === undefined) this.#route.recover(address);
		else entry.held = true;
	}

	/**
	 * `entry`'s start settled: forgotten (a newer start of its address keeps its own), then its held recover asked of
	 * the route, unless its link completed its handshake (a live link satisfies it, also once it closes later).
	 */
	#settle(entry: Unsettled): void {
		const { address } = entry;
		if (this.#starts.get(address.key) === entry) this.#starts.delete(address.key);
		if (entry.held && !entry.opened) this.#route.recover(address);
		entry.held = false;
	}
}
