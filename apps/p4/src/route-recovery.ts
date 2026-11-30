// Every restart the runner asks for a session (`retry`, `recover`) while the route has not settled that session's
// start, held against that start and run once if it settles without a live link (D196, D198, D219), as Chord's workers
// component holds a rollout's recovery behind a failing start (D164). Without it the intent lands while the route still
// resolves the start or holds a link not past its handshake (a wrap returning its start late, or closing the route's
// end late): the route does nothing then, takes or fails that start afterwards, and the holders stay failed with
// nothing to resolve them.
//
// A start settles once the route handled its resolve's outcome: live when its link completed its handshake and is open
// (a held intent is dropped: the route resolves a greeted link again by itself when it closes), failed when the start
// rejected, the route refused its link, or the link closed, before its handshake or right after it (a held intent runs
// once, as a `recover`: it never lifts a stop asked since). An intent belongs to the start it was asked against: a
// newer start, also one the intent launched, is never charged with it. Two orders are relied on, each pinned by a test:
// the route handles the resolve's promise in its first reaction to it, before the reaction this file registers a
// microtask after the route awaited it; and the route's close listener on the link runs before this file is told
// (`ClosingLink`). What the long-lived link callbacks keep is only the start's record and its own `opened`: a wrap's
// refusal-only resources go with the route's handling.

import type { Address, Link, RouteHandle, Session } from "@earendil-works/p4/v1";
import { ClosingLink } from "./closing-link.ts";

/** What a start gives the route, as far as recovery reads it: the link, and what to tell at its handshake. */
export type RouteStart = { readonly link: Link; readonly opened?: (incarnation: string) => void };

/**
 * One start of `address` the route has not settled: whether an intent is held against it, and what happened to it so
 * far: the route handled its outcome (`handled`), it rejected, its link completed its handshake (`opened`) or closed.
 */
type Unsettled = {
	readonly address: Address<typeof Session>;
	held: boolean;
	handled: boolean;
	rejected: boolean;
	opened: boolean;
	closed: boolean;
};

/** The route's controls for the runner, every restart held while its address's start is unsettled. */
export class RouteRecovery {
	readonly #route: RouteHandle<typeof Session>;
	/** The unsettled start of each address, by key: deleted when it settles. */
	readonly #starts = new Map<string, Unsettled>();
	/** The handle the runner gets (`ServerRuntime.sessions`). */
	readonly handle: RouteHandle<typeof Session>;

	constructor(route: RouteHandle<typeof Session>) {
		this.#route = route;
		this.handle = {
			// Lifts a stop now, as the route's own; held too against the start under way, which may still fail.
			retry: (address) => {
				this.#hold(address);
				route.retry(address);
			},
			recover: (address) => {
				if (!this.#hold(address)) route.recover(address);
			},
			suspend: (address) => route.suspend(address),
		};
	}

	/**
	 * The route's resolve of `address`: `start`'s result, its link wrapped so its close is told after the route's, its
	 * handshake told too. The promise returned is the one the route awaits.
	 */
	resolve<R extends RouteStart>(address: Address<typeof Session>, start: () => Promise<R>): Promise<R> {
		const entry: Unsettled = { address, held: false, handled: false, rejected: false, opened: false, closed: false };
		this.#starts.set(address.key, entry);
		const resolving = this.#started(entry, start);
		this.#afterRoute(entry, resolving);
		return resolving;
	}

	/** `start`'s result for the route, its link and its `opened` telling `entry` (the result itself is not kept). */
	async #started<R extends RouteStart>(entry: Unsettled, start: () => Promise<R>): Promise<R> {
		const started = await start();
		return {
			...started,
			link: new ClosingLink(started.link, () => this.#closed(entry)),
			opened: this.#opening(entry, started.opened),
		};
	}

	/** What the route tells at the link's handshake: the start's own `opened`, then `entry`. */
	#opening(entry: Unsettled, opened: ((incarnation: string) => void) | undefined): (incarnation: string) => void {
		return (incarnation) => {
			opened?.(incarnation);
			entry.opened = true;
			this.#decide(entry);
		};
	}

	/**
	 * Registers `entry`'s settling on `resolving` in a microtask: the route awaits `resolving` as soon as `resolve`
	 * returns, before any microtask, so this reaction runs after the route's and finds the start taken, refused or failed.
	 */
	#afterRoute(entry: Unsettled, resolving: Promise<unknown>): void {
		queueMicrotask(() => {
			resolving.then(
				() => {
					entry.handled = true;
					this.#decide(entry);
				},
				() => {
					entry.handled = true;
					entry.rejected = true;
					this.#decide(entry);
				},
			);
		});
	}

	/** `entry`'s link closed: told after the route's close listener handled it. */
	#closed(entry: Unsettled): void {
		entry.closed = true;
		this.#decide(entry);
	}

	/**
	 * Settles `entry` once the route handled its outcome: failed (rejected, or its link closed) runs its held intent;
	 * live (greeted and open) drops it; a link taken and not yet greeted waits for its handshake or its close.
	 */
	#decide(entry: Unsettled): void {
		if (!entry.handled) return;
		if (entry.rejected || entry.closed) this.#settle(entry, entry.held);
		else if (entry.opened) this.#settle(entry, false);
	}

	/** Holds an intent against `address`'s unsettled start; whether there is one. */
	#hold(address: Address<typeof Session>): boolean {
		const entry = this.#starts.get(address.key);
		if (entry === undefined) return false;
		entry.held = true;
		return true;
	}

	/**
	 * `entry`'s start settled: forgotten, then, when `run`, its held intent asked of the route once, as a `recover`. A
	 * start that settles after a newer one took its address (a refused link whose close comes late) acts on nothing: the
	 * address's record and failure now are the newer start's.
	 */
	#settle(entry: Unsettled, run: boolean): void {
		entry.held = false;
		const { address } = entry;
		if (this.#starts.get(address.key) !== entry) return;
		this.#starts.delete(address.key);
		if (run) this.#route.recover(address);
	}
}
