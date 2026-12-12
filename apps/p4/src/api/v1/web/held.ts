// The page's held objects (target §18): one reference per contract and params for the whole page, shared by every
// component of every plugin that asks for it with `useHeld`. A holder names the followed members it reads (`follow`):
// the first holder's set travels in the hold (Chord's `host.hold` `follow`), so its first answer carries them; a later
// holder naming more adds them (Chord's `followMembers`), and the reference follows every member its holders named
// until it is released. A reference no component uses any more lingers `HELD_LINGER_MS`, still following them, so Back,
// Forward and a switch between tabs or screens within that time reopen what was shown with no message; at most
// `HELD_LINGER_CAP` references linger at once, the oldest released first, so a person paging through many screens
// leaves a bounded number of objects followed. References in use never count toward the cap and are never released.
// Browser only, exported from `/v1/web`; Chord's `useHold` stays for a reference a component must own alone.

import { useHost } from "@earendil-works/chord/react";
import { useEffect, useRef, useState } from "react";
import {
	BACKGROUND_CONTEXT,
	type Contract,
	type FollowedName,
	followMembers,
	type Host,
	isChordError,
	type ParamsOf,
	type Reference,
	reportError,
	withAbortSignal,
} from "../index.ts";
import { answerCache } from "./answer-cache.ts";

/** How long a reference no component uses stays held. */
export const HELD_LINGER_MS = 30_000;

/** At most this many references no component uses linger at once; past it the oldest is released at once. */
export const HELD_LINGER_CAP = 32;

/**
 * What a holder of `C` follows: the names of followed members it reads (`listOf`, `whileFollowed`; plain members always
 * come), or all of them. None: it follows nothing by its hold (a watch then follows only after the first answer).
 */
export type FollowOptions<C extends Contract> = { readonly follow?: Follow<C> };

/** Followed members of `C` by name, or `"all"`. */
export type Follow<C extends Contract> = readonly FollowedName<C>[] | "all";

/**
 * The page's one reference to `Type(params)`, shared by every component of every plugin, following what `follow` names
 * from the take (the hold's first answer carries it); none while `params` is none, and none for a hold the host refused
 * (reported; `useHeldOutcome` says why, for a hook that shows it).
 */
export function useHeld<C extends Contract>(
	Type: C,
	params: ParamsOf<C> | undefined,
	options: FollowOptions<C> = {},
): Reference<C> | undefined {
	const outcome = useHeldOutcome(Type, params, options);
	return outcome.kind === "held" ? outcome.ref : undefined;
}

/** What `useHeldOutcome` answers: nothing yet (no params, or before the first take), the reference, or the refusal. */
export type HeldOutcome<C extends Contract> =
	| { readonly kind: "none" }
	| { readonly kind: "held"; readonly ref: Reference<C> }
	| { readonly kind: "refused"; readonly error: unknown };

/**
 * `useHeld` with the host's refusal kept as a value (params a schema refuses, a contract the page's host doesn't know),
 * so a hook shows it as its own error state instead of a throw out of an effect, which would unmount the page. A
 * refusal is a bug of the caller's: it is reported once per refusal, whoever shows it.
 */
export function useHeldOutcome<C extends Contract>(
	Type: C,
	params: ParamsOf<C> | undefined,
	options: FollowOptions<C> = {},
): HeldOutcome<C> {
	const store = heldStoreOf(useHost());
	const key = params === undefined ? undefined : paramsKey(params);
	const { follow } = options;
	const follows = followKey(follow);
	const [lease, setLease] = useState<Lease<C> | undefined>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key`, `follows` are `params`, `follow` by value.
	useEffect(() => {
		if (params === undefined || key === undefined) return;
		const taken = store.take(Type, params, key, follow);
		if (taken.kind === "refused") {
			// One report per refusal: the reader whose take made it reports; readers sharing it while it stands don't.
			if (taken.fresh) reportError("p4 web: a hold the host refused", taken.error, BACKGROUND_CONTEXT);
			setLease({ store, Type, key, outcome: { kind: "refused", error: taken.error } });
			return taken.give;
		}
		setLease({ store, Type, key, outcome: heldOf(taken.ref) });
		return taken.give;
	}, [store, Type, key, follows]);
	if (key === undefined) return NONE;
	// The lease is this host's: a component moved under another host (its provider changed) shows that host's.
	if (lease !== undefined && lease.store === store && lease.Type === Type && lease.key === key) return lease.outcome;
	// Before this component's own take (its first render, or new params): what the page holds already, so a screen
	// reopened within the linger renders at once.
	const peeked = store.peek(Type, key);
	return peeked === undefined ? NONE : heldOf(peeked);
}

/**
 * The outcome holding a reference: one per reference, so the peek before a component's own take and the take itself
 * answer the same, and every reader of the reference gets it.
 */
function heldOf<C extends Contract>(ref: Reference<C>): HeldOutcome<C> {
	// Filed under the reference itself: the outcome holds that `Reference<C>`.
	return heldOutcomes(ref) as HeldOutcome<C>;
}

/** Each reference's held outcome, kept as long as the reference. */
const heldOutcomes = answerCache((ref: object) => ({ kind: "held", ref }) as const);

const NONE = { kind: "none" } as const;

/**
 * The page's one reference to `Type` at each of `params`, in order (`undefined` for one not held yet, or refused:
 * reported), for a list of objects that changes (one model provider's rows per provider a session lists): one take per
 * params for the component, given back when it leaves the list or the component unmounts, each shared with every other
 * reader as `useHeld`'s is. The same array while it holds the same references.
 */
export function useHeldAll<C extends Contract>(
	Type: C,
	params: readonly ParamsOf<C>[],
	options: FollowOptions<C> = {},
): readonly (Reference<C> | undefined)[] {
	const store = heldStoreOf(useHost());
	const keys = params.map(paramsKey);
	const joined = keys.join("\n");
	const { follow } = options;
	const follows = followKey(follow);
	const [leases, setLeases] = useState<{
		readonly store: HeldStore;
		readonly refs: ReadonlyMap<string, Reference<C>>;
	}>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `joined`, `follows`: `params`, `follow` by value.
	useEffect(() => {
		const refs = new Map<string, Reference<C>>();
		const gives: (() => void)[] = [];
		params.forEach((each, at) => {
			const taken = store.take(Type, each, keys[at]!, follow);
			gives.push(taken.give);
			if (taken.kind === "held") refs.set(keys[at]!, taken.ref);
			else if (taken.fresh) reportError("p4 web: a hold the host refused", taken.error, BACKGROUND_CONTEXT);
		});
		setLeases({ store, refs });
		return () => {
			for (const give of gives) give();
		};
	}, [store, Type, joined, follows]);
	const refs = keys.map(
		(key) => (leases?.store === store ? leases.refs.get(key) : undefined) ?? store.peek(Type, key),
	);
	// The same array while it holds the same references: a reader's effect over it runs only when one changed.
	const last = useRef(refs);
	if (last.current.length !== refs.length || last.current.some((ref, at) => ref !== refs[at])) last.current = refs;
	return last.current;
}

/**
 * What a component took: the reference and the call that gives it back, or the host's refusal to hold it, shared by
 * every reader while one reads it (`fresh`: this take made it, the hold attempted now) and given back as a reference is.
 */
export type Taken<C extends Contract> =
	| { readonly kind: "held"; readonly ref: Reference<C>; readonly give: () => void }
	| { readonly kind: "refused"; readonly error: unknown; readonly fresh: boolean; readonly give: () => void };

/** How long references linger and how many at most. */
export type HeldOptions = { readonly lingerMs: number; readonly cap: number };

/**
 * One page host's held references: an entry per contract and params key, its users counted; one Map of lingering
 * entries in the order they started lingering, so the oldest is the first. An entry follows the union of the followed
 * members its takes named, in one lease (`followMembers`) taken anew over the union when a take names more, until the
 * entry is released: a face of the object that names none (a Settings part beside a list view) lets go of nothing.
 */
export class HeldStore {
	readonly #host: HoldingHost;
	readonly #options: HeldOptions;
	readonly #entries = new Map<Contract, Map<string, Entry>>();
	readonly #lingering = new Set<Entry>();
	/**
	 * The refusals readers share, by contract and key, each with its readers counted: kept only while one reads it, so
	 * nothing negative is cached and a reader arriving after the last one left attempts the hold anew.
	 */
	readonly #refusals = new Map<Contract, Map<string, Refusal>>();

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
	 * Takes `Type(params)`: the held reference (held now if there is none, or the one held ended) with one more user,
	 * following what `follow` names until the reference is released (a new one holds with it: its first answer carries
	 * them; a held one adds what it lacks); `give` takes the user back, once. A hold the host refuses (it throws: params
	 * its schema refuses) is a refusal, shared by the readers that come while it has one, attempted anew once none reads
	 * it; a follow naming no followed member is refused for this taker alone.
	 */
	take<C extends Contract>(Type: C, params: ParamsOf<C>, key: string, follow?: Follow<C>): Taken<C> {
		const standing = this.#refusals.get(Type)?.get(key);
		if (standing !== undefined) return this.#refused(standing, false);
		let entry = this.#entries.get(Type)?.get(key);
		if (entry !== undefined && entry.ref.state.value.kind === "ended") {
			// Ended before its follow told the store (that runs a tick later): it stays with its users, a new one is held.
			this.#forget(entry);
			entry = undefined;
		}
		if (entry === undefined) {
			let ref: Reference<C>;
			try {
				// The follow set travels in the hold: the reference is live only with those members.
				ref = this.#host.hold(Type, params, BACKGROUND_CONTEXT, follow === undefined ? undefined : { follow });
			} catch (error) {
				// A follow set naming no followed member is this taker's own mistake, not the object's: refused for it
				// alone.
				if (namesNoFollowedMember(error)) return refusedAlone(error);
				const refusal: Refusal = { Type, key, error, readers: 0 };
				const byKey = this.#refusals.get(Type) ?? new Map<string, Refusal>();
				byKey.set(key, refusal);
				this.#refusals.set(Type, byKey);
				return this.#refused(refusal, true);
			}
			entry = {
				Type,
				key,
				ref,
				users: 0,
				timer: undefined,
				followed: follow === undefined || follow === "all" ? follow : new Set(follow),
				lease: undefined,
				stop: new AbortController(),
			};
			const byKey = this.#entries.get(Type) ?? new Map<string, Entry>();
			byKey.set(key, entry);
			this.#entries.set(Type, byKey);
			this.#follow(entry);
		} else if (follow !== undefined) {
			try {
				this.#followAlso(entry, follow);
			} catch (error) {
				// Only a name that is no followed member refuses (the entry is live): this taker alone, the entry
				// untouched.
				return refusedAlone(error);
			}
		}
		this.#use(entry);
		const used = entry;
		let given = false;
		return {
			kind: "held",
			// The entry was made for `Type`.
			ref: used.ref as Reference<C>,
			give: () => {
				if (given) return;
				given = true;
				this.#unuse(used);
			},
		};
	}

	/** `refusal` with one more reader, its give taking the reader back, once; the last one's give forgets it. */
	#refused(refusal: Refusal, fresh: boolean): Extract<Taken<Contract>, { kind: "refused" }> {
		refusal.readers += 1;
		let given = false;
		return {
			kind: "refused",
			error: refusal.error,
			fresh,
			give: () => {
				if (given) return;
				given = true;
				refusal.readers -= 1;
				if (refusal.readers > 0) return;
				const byKey = this.#refusals.get(refusal.Type);
				byKey?.delete(refusal.key);
				if (byKey?.size === 0) this.#refusals.delete(refusal.Type);
			},
		};
	}

	/** How many references linger now (no component uses them). */
	get lingering(): number {
		return this.#lingering.size;
	}

	/**
	 * Releases every lingering reference now, its linger's timer with it: the page they would come back to is gone (a
	 * page stand-in closing, `/v1/testing/page`). References in use stay with their users.
	 */
	drain(): void {
		for (const entry of [...this.#lingering]) this.#release(entry);
	}

	/**
	 * `entry` follows `follow` too, its reference held with a smaller set: when it names a member the entry doesn't
	 * follow yet, one lease over the union is taken, then the one before it ends (in that order: nothing is let go in
	 * between). A name that is no followed member throws, nothing changed.
	 */
	#followAlso(entry: Entry, follow: Follow<Contract>): void {
		const followed = entry.followed;
		if (followed === "all") {
			// Chord checks the names (an untyped caller's may name no followed member): a lease taken and ended at once,
			// each name followed already, so nothing is sent.
			if (follow !== "all") followMembers(entry.ref, follow)();
			return;
		}
		let union: Set<string> | "all";
		if (follow === "all") union = "all";
		else {
			if (followed !== undefined && follow.every((member) => followed.has(member))) return;
			union = new Set(followed);
			for (const member of follow) union.add(member);
		}
		const lease = followMembers(entry.ref, union === "all" ? "all" : [...union]);
		entry.lease?.();
		entry.lease = lease;
		entry.followed = union;
	}

	/** `entry` gains a user: it lingers no more. */
	#use(entry: Entry): void {
		entry.users += 1;
		if (entry.timer === undefined) return;
		clearTimeout(entry.timer);
		entry.timer = undefined;
		this.#lingering.delete(entry);
	}

	/**
	 * Follows `entry`'s state: once it ended (revoked, its host closing), the entry leaves at once, so nothing peeks an
	 * ended reference and the next take holds anew; a lingering one is released, one in use stays with its users.
	 */
	#follow(entry: Entry): void {
		const ended = () => {
			if (this.#current(entry) !== entry) return;
			if (entry.users === 0) this.#release(entry);
			else this.#forget(entry);
		};
		void entry.ref.state
			.watch(withAbortSignal(entry.stop.signal, BACKGROUND_CONTEXT))
			.then((handle) => {
				if (handle.value.kind === "ended") ended();
				handle.start(async (call) => {
					if (call.kind === "value" && call.value.kind === "ended") ended();
				});
				// A reference's state watch ends with the reference (released, its host closed): it ended too. The
				// store's own stop (the entry forgotten) finds it filed no more.
				void handle.closed.then(ended);
			})
			// The watch ends with the entry (its signal aborted): nothing to follow then.
			.catch(() => {});
	}

	/**
	 * `entry` loses a user; with none left it lingers, still following what its takes named, or goes at once (its
	 * follows with its release) when it ended or the cap is passed.
	 */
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

	/**
	 * Files `entry` no more (its reference is left to its users) and stops following it. Its lease goes uncalled: it is
	 * forgotten only when its reference ended or is released next, which ends the lease's follows (ending them first
	 * would tell the provider in vain); a reference left to its users after it ended follows nothing any more.
	 */
	#forget(entry: Entry): void {
		entry.stop.abort();
		if (entry.timer !== undefined) clearTimeout(entry.timer);
		entry.timer = undefined;
		entry.lease = undefined;
		this.#lingering.delete(entry);
		const byKey = this.#entries.get(entry.Type);
		if (byKey?.get(entry.key) !== entry) return;
		byKey.delete(entry.key);
		if (byKey.size === 0) this.#entries.delete(entry.Type);
	}
}

/** A refusal for one taker alone (its follow set's): shared with no other reader, nothing to give back. */
function refusedAlone(error: unknown): Extract<Taken<Contract>, { kind: "refused" }> {
	return { kind: "refused", error, fresh: true, give: NOTHING_TO_GIVE };
}

const NOTHING_TO_GIVE = (): void => {};

/** Whether `error` is the host's refusal of a follow set naming no followed member (Chord's `invalid/member`). */
function namesNoFollowedMember(error: unknown): boolean {
	return isChordError(error) && error.code === "invalid" && error.reason === "member";
}

/** What the store needs of a host: holding a reference. */
export type HoldingHost = Pick<Host, "hold">;

/**
 * One held reference: what it holds, how many components use it, the linger's timer while none does, and the followed
 * members its takes named (the union, or all) with the end of the lease following them.
 */
type Entry = {
	readonly Type: Contract;
	readonly key: string;
	readonly ref: Held;
	users: number;
	timer: ReturnType<typeof setTimeout> | undefined;
	followed: ReadonlySet<string> | "all" | undefined;
	lease: (() => void) | undefined;
	/** Stops following its state once it is filed no more. */
	readonly stop: AbortController;
};

/** What the store uses of a reference of any contract: its state (followed), and its release. */
type Held = Pick<Reference<Contract>, "state" | "release">;

/** A refusal readers share: what was refused, why, and how many read it now. */
type Refusal = { readonly Type: Contract; readonly key: string; readonly error: unknown; readers: number };

/** A component's taken reference, with what it was taken for: the host's store, the contract and the params. */
type Lease<C extends Contract> = {
	readonly store: HeldStore;
	readonly Type: C;
	readonly key: string;
	readonly outcome: HeldOutcome<C>;
};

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

/** `follow` by value, for an effect's dependencies: an inline array named again each render must not take anew. */
function followKey(follow: Follow<Contract> | undefined): string {
	return follow === undefined ? "" : follow === "all" ? "\u0000all" : follow.join("\u0000");
}

/**
 * A Map key for flat params (Chord's params are flat values): their entries sorted by name, as JSON. Built once per
 * render, as Chord's `useHold` builds its own.
 */
function paramsKey(params: object): string {
	return JSON.stringify(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
