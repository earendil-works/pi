// The page's held objects (target §5, §18): one reference per contract and params for the whole page, shared by every
// component of every plugin that holds it (`useHeld`, `useHeldEach`), answered as a `Hold`: loading, unavailable,
// failed, or ready with its `Held` snapshot (`access.ts`: the values of the members the holder reads, what each granted
// tick lets it do, what no tick gives) and whether its connection is current. A holder names the state members it reads
// (`read`); its hold follows the followed ones among them (Chord's `host.hold` `follow`), so its first answer carries
// them; a later holder naming more adds them (Chord's `followMembers`), and the reference follows every member its
// holders named until it is released. A reference no component uses any more lingers `HELD_LINGER_MS`, still following
// them, so Back, Forward and a switch between tabs or screens within that time reopen what was shown with no message;
// at most `HELD_LINGER_CAP` references linger at once, the oldest released first, so a person paging through many
// screens leaves a bounded number of objects followed. References in use never count toward the cap and are never
// released. Browser only, exported from `/v1/web`.

import { followedNames } from "@earendil-works/chord";
import { useHost, watchStore } from "@earendil-works/chord/react";
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { messageOf, useErrorText } from "../../../things/texts.ts";
import {
	BACKGROUND_CONTEXT,
	type Contract,
	type FollowedName,
	followMembers,
	type Host,
	isChordError,
	type NativeWatchable,
	type ParamsOf,
	type Reference,
	type RefState,
	reportError,
	withAbortSignal,
} from "../index.ts";
import { type AnyHeld, type Held, heldOf, type Read } from "./access.ts";
import { answerCache } from "./answer-cache.ts";
import { namedHolder, ReadTracker, siteHolder, Tracking } from "./read-tracker.ts";

/** How long a reference no component uses stays held. */
export const HELD_LINGER_MS = 30_000;

/** At most this many references no component uses linger at once; past it the oldest is released at once. */
export const HELD_LINGER_CAP = 32;

/**
 * One hold's answer: loading (its first load, a transient failure, no params or no id), unavailable (denied, revoked,
 * gone, or a member its holder reads not given by its grant: nothing of it is shown; `why`, the refusal's words in the
 * reader's language where the host refused with a message, as the machine rule does), failed (the host refused the
 * hold, the object is broken, or a member its holder reads failed: `error` in the reader's words), or ready with its
 * snapshot and whether its connection is current (`reconnecting`: a link drop or a rebind under way; the snapshot is
 * the last one, calls wait). A new object when its state, its rights or a read member's value changes, so it may be a
 * memo's dependency or a `memo` component's prop as it is.
 */
export type Hold<C extends Contract, R extends Read<C> = readonly []> =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly held: Held<C, R>; readonly connection: "current" | "reconnecting" };

/**
 * The page's one reference to `Type(params)` (none while `params` is none: loading), shared by every component of every
 * plugin, its hold following the followed members `read` names (the first answer carries them); answered as a `Hold`.
 */
export function useHeld<C extends Contract, const R extends Read<C> = readonly []>(
	Type: C,
	params: ParamsOf<C> | undefined,
	read: R,
): Hold<C, R> {
	return useNamedHeld(undefined, Type, params, read);
}

/**
 * `useHeld` for the base's own holders that know whose hold it is (`name`: a kind's view or Settings part by its
 * registration), so a member read and never used is reported by that name (`read-tracker.ts`); `undefined`: by the
 * hook's call site. Not exported from `/v1/web`.
 */
export function useNamedHeld<C extends Contract, const R extends Read<C> = readonly []>(
	name: string | undefined,
	Type: C,
	params: ParamsOf<C> | undefined,
	read: R,
): Hold<C, R> {
	return (useNamedHeldEach(name, Type, params === undefined ? NO_PARAMS : [params], read)[0] ?? LOADING) as Hold<C, R>;
}

const NO_PARAMS: readonly never[] = [];

/**
 * `useHeld` for a list of params that changes (one model provider's rows per provider a session lists): one hold per
 * params, in order, each taken for the component while it is in the list and shared with every other reader as
 * `useHeld`'s is. The same array while every answer is the same.
 */
export function useHeldEach<C extends Contract, const R extends Read<C> = readonly []>(
	Type: C,
	params: readonly ParamsOf<C>[],
	read: R,
): readonly Hold<C, R>[] {
	return useNamedHeldEach(undefined, Type, params, read);
}

/**
 * `useHeldEach`, its holds answered through the call's `ReadTracker` (a ready one's `held.data` records what is got),
 * named `name` (else by the call site) for the warning of a member read and never used.
 */
function useNamedHeldEach<C extends Contract, const R extends Read<C> = readonly []>(
	name: string | undefined,
	Type: C,
	params: readonly ParamsOf<C>[],
	read: R,
): readonly Hold<C, R>[] {
	const host = useHost();
	const store = heldStoreOf(host);
	const { keys, joined } = useKeys(params);
	const readKey = read.join("\u0000");
	const [leases, setLeases] = useState<Leases>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `joined`, `readKey`: `params`, `read` by value.
	useEffect(() => {
		const follow = followedOf(Type, read);
		const taken = new Map<string, Taken<Contract>>();
		params.forEach((each, at) => {
			const take = store.take<Contract>(Type, each, keys[at]!, follow);
			taken.set(keys[at]!, take);
			// One report per refusal: the reader whose take made it reports; readers sharing it while it stands don't.
			if (take.kind === "refused" && take.fresh)
				reportError("p4 web: a hold the host refused", take.error, BACKGROUND_CONTEXT);
		});
		setLeases({ store, Type, taken });
		return () => {
			for (const take of taken.values()) take.give();
		};
	}, [store, Type, joined, readKey]);
	// The leases are this host's and contract's: a component moved under another host, or asking another contract,
	// shows what that one holds.
	const own = leases?.store === store && leases.Type === Type ? leases.taken : undefined;
	// Before this component's own take (its first render, or new params): what the page holds already, so a screen
	// reopened within the linger renders at once.
	const sources = keys.map((key): Source => {
		const take = own?.get(key);
		if (take?.kind === "refused") return refusalOf(take);
		const ref = take?.ref ?? store.peek(Type, key);
		return ref === undefined ? NOTHING : sourceOf(ref);
	});
	const same = useSameSources(sources);
	const errorText = useErrorText();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `readKey` is `read` by value.
	const watch = useMemo(
		() => new HoldsWatch(store, Type, same, read, readKey, errorText),
		[store, Type, same, readKey, errorText],
	);
	const answers = useSyncExternalStore(watch.subscribe, watch.snapshot, watch.snapshot) as readonly Hold<C, R>[];
	// One tracker per hook call, made at its first tracked render (where its call site's stack is taken); none under a
	// page hold.
	const tracking = useContext(Tracking);
	const tracker = useRef<ReadTracker | undefined>(undefined);
	if (tracking)
		tracker.current ??= new ReadTracker(host, name === undefined ? siteHolder(Type.name) : namedHolder(name));
	const reads = tracking ? tracker.current : undefined;
	useEffect(() => reads?.mount(), [reads]);
	return reads === undefined ? answers : reads.wrap(answers);
}

/** The params of a hook call with their Map keys, built once. */
type Keyed = { readonly params: readonly object[]; readonly keys: readonly string[]; readonly joined: string };

/**
 * The Map keys of `params`, built only when they change: a render whose params say the same, field by field, as the
 * last one's (callers pass `{ workspace }` made afresh) reuses the last keys, so no render serializes unchanged params.
 */
function useKeys(params: readonly object[]): Keyed {
	const kept = useRef<Keyed | undefined>(undefined);
	const last = kept.current;
	if (last !== undefined && (last.params === params || sameParamsList(last.params, params))) return last;
	const keys = params.map(paramsKey);
	const made = { params, keys, joined: keys.join("\n") };
	kept.current = made;
	return made;
}

/** Whether two lists of flat params say the same, field by field. */
function sameParamsList(a: readonly object[], b: readonly object[]): boolean {
	return a.length === b.length && a.every((params, at) => sameParams(params, b[at]!));
}

/** Whether two flat params (Chord's params are flat values) have the same fields with the same values. */
function sameParams(a: object, b: object): boolean {
	const left = a as Readonly<Record<string, unknown>>;
	const right = b as Readonly<Record<string, unknown>>;
	let count = 0;
	for (const name in left) {
		if (left[name] !== right[name]) return false;
		count++;
	}
	for (const _ in right) count--;
	return count === 0;
}

/** A component's takes, with what they were taken for. */
type Leases = {
	readonly store: HeldStore;
	readonly Type: Contract;
	readonly taken: ReadonlyMap<string, Taken<Contract>>;
};

/** What one hold of a component reads: nothing yet, the host's refusal, or the reference. */
type Source =
	| { readonly kind: "none" }
	| { readonly kind: "refused"; readonly error: unknown }
	| { readonly kind: "held"; readonly ref: HeldRef };

const NOTHING: Source = { kind: "none" };

/** A reference as a source: one per reference. */
const sourceOf = answerCache((ref: HeldRef): Source => ({ kind: "held", ref }));

/** A refusal as a source: one per refusal. */
const refusalOf = answerCache(
	(refusal: { readonly error: unknown }): Source => ({ kind: "refused", error: refusal.error }),
);

/** `sources`, or the array of the last render when it holds the same sources. */
function useSameSources(sources: readonly Source[]): readonly Source[] {
	const last = useRef(sources);
	if (last.current.length !== sources.length || last.current.some((source, at) => source !== sources[at]))
		last.current = sources;
	return last.current;
}

/**
 * The holds of one component's sources as React reads them: subscribed to each reference's state and to each read
 * member's watchable it has now (a grant change re-subscribes the members whose object changed), its snapshot the
 * answers, the same array while every answer is the same.
 */
class HoldsWatch {
	readonly #store: HeldStore;
	readonly #Type: Contract;
	readonly #sources: readonly Source[];
	readonly #read: readonly string[];
	readonly #readKey: string;
	readonly #errorText: (error: unknown) => string;
	#last: readonly Hold<Contract, Read<Contract>>[] = [];

	constructor(
		store: HeldStore,
		Type: Contract,
		sources: readonly Source[],
		read: readonly string[],
		readKey: string,
		errorText: (error: unknown) => string,
	) {
		this.#store = store;
		this.#Type = Type;
		this.#sources = sources;
		this.#read = read;
		this.#readKey = readKey;
		this.#errorText = errorText;
	}

	/** Follows every source's state and read members until the returned call. */
	readonly subscribe = (changed: () => void): (() => void) => {
		let stopped = false;
		const members = new Map<string, { readonly member: Member; readonly end: () => void }>();
		const resync = () => {
			if (stopped) return;
			this.#sources.forEach((source, at) => {
				if (source.kind !== "held") return;
				const ref = source.ref as unknown as Readonly<Record<string, unknown>>;
				for (const name of this.#read) {
					const slot = `${at}\u0000${name}`;
					const member = ref[name] as Member | undefined;
					const watched = members.get(slot);
					if (watched?.member === member) continue;
					watched?.end();
					members.delete(slot);
					if (member !== undefined) members.set(slot, { member, end: watchStore(member).subscribe(changed) });
				}
			});
		};
		const states = this.#sources.flatMap((source) =>
			source.kind === "held"
				? [
						watchStore(source.ref.state).subscribe(() => {
							resync();
							changed();
						}),
					]
				: [],
		);
		resync();
		return () => {
			stopped = true;
			for (const end of states) end();
			for (const { end } of members.values()) end();
		};
	};

	/**
	 * The answers now: the same array while every answer is the same. An answer telling what the last one told (loading,
	 * unavailable or failed with the same words) is the last one: a reference's state is read anew at every snapshot,
	 * and a refusal's error may be another object each time (React reads the snapshot until it is the same).
	 */
	readonly snapshot = (): readonly Hold<Contract, Read<Contract>>[] => {
		const now = this.#sources.map((source, at) => sameAnswer(this.#last[at], this.#holdOf(source)));
		if (now.length !== this.#last.length || now.some((hold, at) => hold !== this.#last[at])) this.#last = now;
		return this.#last;
	};

	/** The answer of one source (see `Hold`). */
	#holdOf(source: Source): Hold<Contract, Read<Contract>> {
		switch (source.kind) {
			case "none":
				return LOADING;
			case "refused":
				return failedOf(source.error, this.#errorText);
			case "held":
				return this.#readyOf(source.ref);
		}
	}

	/** Where `ref` stands (see `Hold`). */
	#readyOf(ref: HeldRef): Hold<Contract, Read<Contract>> {
		const state = ref.state.value;
		const reconnecting = state.kind === "loading" && this.#store.wasLive(ref);
		if (state.kind !== "live" && !reconnecting) return notReady(state, this.#errorText);
		const members = ref as unknown as Readonly<Record<string, Member | undefined>>;
		const values: unknown[] = [];
		for (const name of this.#read) {
			const member = members[name];
			// A member the grant doesn't give: what the holder reads isn't readable.
			if (member === undefined) return UNAVAILABLE;
			try {
				values.push(member.value);
			} catch (error) {
				// A member with no value yet (`not_ready`: followed only now, its first value on its way) loads; one that
				// failed on its own is its error.
				return isChordError(error) && error.code === "not_ready" ? LOADING : failedOf(error, this.#errorText);
			}
		}
		const granted = (ref as { readonly granted?: ReadonlySet<string> }).granted;
		const held = heldOf(this.#Type, ref, granted, this.#read, this.#readKey, values);
		return readyAnswerOf(held, reconnecting ? "reconnecting" : "current");
	}
}

/** What a reference's state is to a hold that is not ready: loading, unavailable or failed. */
function notReady(state: RefState, errorText: (error: unknown) => string): Hold<Contract, Read<Contract>> {
	switch (state.kind) {
		case "loading":
		case "live":
			return LOADING;
		case "failed":
			switch (state.cause.kind) {
				// A transient failure retries and one waiting is woken: both still load.
				case "transient":
				case "waiting":
					return LOADING;
				case "denied":
					return unavailableOf(state.cause.error, errorText);
				case "broken":
					return failedOf(state.cause.error, errorText);
			}
			break;
		case "ended":
			return unavailableOf(state.error, errorText);
	}
}

/** A state member as a hold reads it: its value now (throwing its own failure, or while it has none). */
type Member = NativeWatchable<unknown> & { readonly value: unknown };

const LOADING = { kind: "loading" } as const;

/** Unavailable with no words: a read member the grant doesn't give. */
const UNAVAILABLE = { kind: "unavailable", why: undefined } as const;

/** Unavailable by `error`: its message's words where it carries one (`messageOf`), else none. */
function unavailableOf(error: unknown, errorText: (error: unknown) => string): Hold<Contract, Read<Contract>> {
	return messageOf(error) === undefined ? UNAVAILABLE : { kind: "unavailable", why: errorText(error) };
}

/** A failure as a hold answers it: its words. */
function failedOf(error: unknown, errorText: (error: unknown) => string): Hold<Contract, Read<Contract>> {
	return { kind: "failed", error: errorText(error) };
}

/**
 * `next`, or `last` where it tells the same (both loading, or unavailable or failed with the same words): an answer
 * keeps its identity while what it tells does.
 */
function sameAnswer(
	last: Hold<Contract, Read<Contract>> | undefined,
	next: Hold<Contract, Read<Contract>>,
): Hold<Contract, Read<Contract>> {
	if (last === undefined || last === next || last.kind !== next.kind) return next;
	switch (next.kind) {
		case "loading":
			return last;
		case "unavailable":
			return last.kind === "unavailable" && last.why === next.why ? last : next;
		case "failed":
			return last.kind === "failed" && last.error === next.error ? last : next;
		case "ready":
			return next;
	}
}

/** A ready answer: one per snapshot and connection. */
const readyAnswerOf = answerCache(
	(held: AnyHeld, connection: "current" | "reconnecting"): Hold<Contract, Read<Contract>> =>
		({ kind: "ready", held, connection }) as Hold<Contract, Read<Contract>>,
);

/**
 * The followed members among `read` (`listOf`, `whileFollowed`: Chord's `followedNames`): what the hold of a holder
 * reading `read` follows, so its first answer carries them; none where `read` names no followed member.
 */
function followedOf(Type: Contract, read: readonly string[]): Follow<Contract> | undefined {
	const followed = followedNames(Type);
	const named = read.filter((member) => followed.has(member));
	// The names are `Type`'s own followed members, checked just now.
	return named.length === 0 ? undefined : (named as readonly FollowedName<Contract>[]);
}

/** Followed members of `C` by name, or `"all"`: what a take follows. */
export type Follow<C extends Contract> = readonly FollowedName<C>[] | "all";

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
	/**
	 * Whether each reference last settled live, by its every state in order (a state watch sees each step): `true` at
	 * live, `false` at a failure or its end, kept while it loads. A reference loading after it was live reconnects.
	 */
	readonly #wasLive = new WeakMap<HeldRef, boolean>();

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

	/** Whether `ref`, loading now, last settled live (a link drop, a rebind): its holds show their last snapshot. */
	wasLive(ref: HeldRef): boolean {
		return this.#wasLive.get(ref) === true;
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
		const settled = (state: RefState) => {
			if (state.kind === "live") this.#wasLive.set(entry.ref, true);
			else if (state.kind !== "loading") this.#wasLive.set(entry.ref, false);
		};
		const ended = () => {
			if (this.#current(entry) !== entry) return;
			if (entry.users === 0) this.#release(entry);
			else this.#forget(entry);
		};
		void entry.ref.state
			.watch(withAbortSignal(entry.stop.signal, BACKGROUND_CONTEXT))
			.then((handle) => {
				settled(handle.value);
				if (handle.value.kind === "ended") ended();
				handle.start(async (call) => {
					if (call.kind !== "value") return;
					settled(call.value);
					if (call.value.kind === "ended") ended();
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
	readonly ref: HeldRef;
	users: number;
	timer: ReturnType<typeof setTimeout> | undefined;
	followed: ReadonlySet<string> | "all" | undefined;
	lease: (() => void) | undefined;
	/** Stops following its state once it is filed no more. */
	readonly stop: AbortController;
};

/** What the store uses of a reference of any contract: its state (followed), and its release. */
type HeldRef = Pick<Reference<Contract>, "state" | "release">;

/** A refusal readers share: what was refused, why, and how many read it now. */
type Refusal = { readonly Type: Contract; readonly key: string; readonly error: unknown; readers: number };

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

/** A Map key for flat params (Chord's params are flat values): their entries sorted by name, as JSON. */
function paramsKey(params: object): string {
	return JSON.stringify(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
