// The page's held objects (target §18): one reference per contract and params for the whole page, shared by every
// component of every plugin that asks for it with `useHeld`. A reference no component uses any more lingers
// `HELD_LINGER_MS`, so Back, Forward and a switch between tabs or screens within that time reopen what was shown with
// no new snapshot; at most `HELD_LINGER_CAP` references linger at once, the oldest released first, so a person paging
// through many screens leaves a bounded number of objects followed. References in use never count toward the cap and
// are never released. Browser only: `/v1/web` re-exports it; Chord's `useHold` stays for a reference a component must
// own alone.

import { useHost } from "@earendil-works/chord/react";
import { useEffect, useState } from "react";
import { BACKGROUND_CONTEXT, type Contract, type Host, type ParamsOf, type Reference } from "./index.ts";

/** How long a reference no component uses stays held. */
export const HELD_LINGER_MS = 30_000;

/** At most this many references no component uses linger at once; past it the oldest is released at once. */
export const HELD_LINGER_CAP = 32;

/** The page's one reference to `Type(params)`, shared by every component of every plugin; none while `params` is none. */
export function useHeld<C extends Contract>(Type: C, params: ParamsOf<C> | undefined): Reference<C> | undefined {
	const store = heldStoreOf(useHost());
	const key = params === undefined ? undefined : paramsKey(params);
	const [lease, setLease] = useState<Lease<C> | undefined>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` is `params` by value: an inline object must not re-hold.
	useEffect(() => {
		if (params === undefined || key === undefined) return;
		const taken = store.take(Type, params, key);
		setLease({ Type, key, ref: taken.ref });
		return taken.give;
	}, [store, Type, key]);
	if (key === undefined) return undefined;
	if (lease !== undefined && lease.Type === Type && lease.key === key) return lease.ref;
	// Before this component's own take (its first render, or new params): what the page holds already, so a screen
	// reopened within the linger renders at once.
	return store.peek(Type, key);
}

/** What a component took: the reference, and the call that gives it back. */
export type Taken<C extends Contract> = { readonly ref: Reference<C>; readonly give: () => void };

/** How long references linger and how many at most. */
export type HeldOptions = { readonly lingerMs: number; readonly cap: number };

/**
 * One page host's held references: an entry per contract and params key, its users counted; one Map of lingering
 * entries in the order they started lingering, so the oldest is the first.
 */
export class HeldStore {
	readonly #host: HoldingHost;
	readonly #options: HeldOptions;
	readonly #entries = new Map<Contract, Map<string, Entry>>();
	readonly #lingering = new Set<Entry>();

	constructor(host: HoldingHost, options: HeldOptions) {
		this.#host = host;
		this.#options = options;
	}

	/** The reference held for `Type` and `key`, if any, without taking it. */
	peek<C extends Contract>(Type: C, key: string): Reference<C> | undefined {
		// Entries are filed under their own contract.
		return this.#entries.get(Type)?.get(key)?.ref as Reference<C> | undefined;
	}

	/**
	 * Takes `Type(params)`: the held reference (held now if there is none, or the one held ended) with one more user;
	 * `give` takes the user back, once.
	 */
	take<C extends Contract>(Type: C, params: ParamsOf<C>, key: string): Taken<C> {
		let entry = this.#entries.get(Type)?.get(key);
		if (entry !== undefined && entry.ref.state.value.kind === "ended") {
			// Revoked or closed: it stays with the components using it (they show why); the next use holds anew.
			this.#forget(entry);
			entry = undefined;
		}
		if (entry === undefined) {
			entry = { Type, key, ref: this.#host.hold(Type, params, BACKGROUND_CONTEXT), users: 0, timer: undefined };
			const byKey = this.#entries.get(Type) ?? new Map<string, Entry>();
			byKey.set(key, entry);
			this.#entries.set(Type, byKey);
		}
		this.#use(entry);
		const used = entry;
		let given = false;
		return {
			// The entry was made for `Type`.
			ref: used.ref as Reference<C>,
			give: () => {
				if (given) return;
				given = true;
				this.#unuse(used);
			},
		};
	}

	/** How many references linger now (no component uses them). */
	get lingering(): number {
		return this.#lingering.size;
	}

	/** `entry` gains a user: it lingers no more. */
	#use(entry: Entry): void {
		entry.users += 1;
		if (entry.timer === undefined) return;
		clearTimeout(entry.timer);
		entry.timer = undefined;
		this.#lingering.delete(entry);
	}

	/** `entry` loses a user; with none left it lingers, or goes at once when it ended or the cap is passed. */
	#unuse(entry: Entry): void {
		entry.users -= 1;
		if (entry.users > 0) return;
		if (entry.ref.state.value.kind === "ended" || this.#current(entry) !== entry) {
			this.#release(entry);
			return;
		}
		entry.timer = setTimeout(() => this.#release(entry), this.#options.lingerMs);
		this.#lingering.add(entry);
		if (this.#lingering.size <= this.#options.cap) return;
		const [oldest] = this.#lingering;
		if (oldest !== undefined) this.#release(oldest);
	}

	/** The entry filed under `entry`'s contract and key now (another one once `entry` ended and was replaced). */
	#current(entry: Entry): Entry | undefined {
		return this.#entries.get(entry.Type)?.get(entry.key);
	}

	/** Releases `entry`'s reference and files it no more. */
	#release(entry: Entry): void {
		this.#forget(entry);
		entry.ref.release();
	}

	/** Files `entry` no more (its reference is left to its users). */
	#forget(entry: Entry): void {
		if (entry.timer !== undefined) clearTimeout(entry.timer);
		entry.timer = undefined;
		this.#lingering.delete(entry);
		const byKey = this.#entries.get(entry.Type);
		if (byKey?.get(entry.key) !== entry) return;
		byKey.delete(entry.key);
		if (byKey.size === 0) this.#entries.delete(entry.Type);
	}
}

/** What the store needs of a host: holding a reference. */
export type HoldingHost = Pick<Host, "hold">;

/** One held reference: what it holds, how many components use it, and the linger's timer while none does. */
type Entry = {
	readonly Type: Contract;
	readonly key: string;
	readonly ref: Held;
	users: number;
	timer: ReturnType<typeof setTimeout> | undefined;
};

/** What the store uses of a reference of any contract: its state, and its release. */
type Held = { readonly state: { readonly value: { readonly kind: string } }; release(): void };

/** A component's taken reference, with what it was taken for. */
type Lease<C extends Contract> = { readonly Type: C; readonly key: string; readonly ref: Reference<C> };

/** Each page host's store, gone with its host. */
const stores = new WeakMap<HoldingHost, HeldStore>();

/** `host`'s store, made at its first use. */
export function heldStoreOf(host: HoldingHost): HeldStore {
	let store = stores.get(host);
	if (store === undefined) {
		store = new HeldStore(host, { lingerMs: HELD_LINGER_MS, cap: HELD_LINGER_CAP });
		stores.set(host, store);
	}
	return store;
}

/**
 * A Map key for flat params (Chord's params are flat values): their entries sorted by name, as JSON. Built once per
 * render, as Chord's `useHold` builds its own.
 */
function paramsKey(params: object): string {
	return JSON.stringify(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
