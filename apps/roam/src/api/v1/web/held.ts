// The page's held objects (`useHeld`, `useHeldEach`, target §5, §18): one reference per contract and params per page.
// A hold follows the members its holder reads, so its first answer carries them; the reference follows every member
// its holders named until it is released. Browser only, exported from `/v1/web`.

import { followedNames } from "@earendil-works/chord";
import { useHost, watchStore } from "@earendil-works/chord/react";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { messageOf, useErrorText } from "../../../things/texts.ts";
import {
	BACKGROUND_CONTEXT,
	type Contract,
	type FollowedName,
	isChordError,
	type NativeWatchable,
	type ParamsOf,
	type RefState,
	reportError,
} from "../index.ts";
import {
	type AnyHeld,
	type Held,
	type HeldMemo,
	heldOf,
	type Read,
	type ReadSet,
	readerOf,
	readSetOf,
} from "./access.ts";
import { answerCache } from "./answer-cache.ts";
import { type Follow, type HeldRef, type HeldStore, heldStoreOf, paramsKey, type Taken } from "./held-store.ts";
import { type PluginWait, type PluginWaitOptions, pluginWaitOf, waitedFor } from "./plugin-wait.ts";
import { namedHolder, ReadTracker, siteHolder, Tracking } from "./read-tracker.ts";

/**
 * One hold's answer: loading (its first load, a transient failure, no params or no id, a plugin that isn't there),
 * unavailable (denied, revoked, gone, or a member its holder reads not given by its grant: nothing of it is shown;
 * `why`, the refusal's words in the reader's language where the host refused with a message, as the machine rule does),
 * failed (the host refused the hold, the object is broken, a member its holder reads failed, or a
 * `required` plugin isn't installed, is off or serves another version, and nothing is under way that changes it,
 * `plugin-wait.ts`: `error` in the reader's words), or ready with its snapshot (also while a link drop or a rebind is under way: the last snapshot,
 * calls wait; the page's connection is `PageConnection`). A new object when its state, its rights or a read member's
 * value changes, so it may be a memo's dependency or a `memo` component's prop as it is; a reconnect alone answers the
 * same object.
 */
export type Hold<C extends Contract, R extends Read<C> = readonly []> =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly held: Held<C, R> };

/**
 * The page's one reference to `Type(params)` (none while `params` is none: loading), shared by every component of every
 * plugin, its hold following the followed members `read` names (the first answer carries them); answered as a `Hold`.
 * `options.required`: a place that can't do without the contract's plugin; once that isn't coming, it is `failed`.
 */
export function useHeld<C extends Contract, const R extends Read<C> = readonly []>(
	Type: C,
	params: ParamsOf<C> | undefined,
	read: R,
	options?: PluginWaitOptions,
): Hold<C, R> {
	return useNamedHeld(undefined, Type, params, read, options);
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
	options?: PluginWaitOptions,
): Hold<C, R> {
	const who: Who = name === undefined ? SITE : { kind: "named", name };
	const held = params === undefined ? NO_PARAMS : [params];
	return (useHeldOf(who, Type, held, read, options)[0] ?? LOADING) as Hold<C, R>;
}

const NO_PARAMS: readonly never[] = [];

/**
 * `useHeld` for a base hold that only carries a follow set for the readers to come (the page host's hold of an
 * address's target with what its asked view reads, before that view mounts): its take follows `read`, its answers
 * watch no member (a member's change renders its holder not), and no one tracks it, as a page hold (`read-tracker.ts`).
 * Not exported from `/v1/web`.
 */
export function useCarriedHeld<C extends Contract, const R extends Read<C> = readonly []>(
	Type: C,
	params: ParamsOf<C> | undefined,
	read: R,
): void {
	useHeldOf(CARRIER, Type, params === undefined ? NO_PARAMS : [params], read);
}

/**
 * Whose hold a hook call is, for its read tracker: named by the base (a kind's view or Settings part by its
 * registration), by the hook's call site, or no one's to track (a carrier of a follow set).
 */
type Who = { readonly kind: "named"; readonly name: string } | { readonly kind: "site" } | { readonly kind: "carrier" };

const SITE: Who = { kind: "site" };
const CARRIER: Who = { kind: "carrier" };

/** What a carrier's answers watch: no member. */
const NO_MEMBERS: readonly string[] = [];

/**
 * `useHeld` for a list of params that changes (one model provider's rows per provider a session lists): one hold per
 * params, in order, each taken for the component while it is in the list and shared with every other reader as
 * `useHeld`'s is. The same array while every answer is the same.
 */
export function useHeldEach<C extends Contract, const R extends Read<C> = readonly []>(
	Type: C,
	params: readonly ParamsOf<C>[],
	read: R,
	options?: PluginWaitOptions,
): readonly Hold<C, R>[] {
	return useHeldOf(SITE, Type, params, read, options);
}

/**
 * `useHeldEach`, its holds answered through the call's `ReadTracker` (a ready one's `held.data` records what is got),
 * the warning of a member read and never used naming `who`; a carrier's, and any under a page hold, tracked by none.
 */
function useHeldOf<C extends Contract, const R extends Read<C> = readonly []>(
	who: Who,
	Type: C,
	params: readonly ParamsOf<C>[],
	read: R,
	{ required = false }: PluginWaitOptions = {},
): readonly Hold<C, R>[] {
	const host = useHost();
	const store = heldStoreOf(host);
	const { keys, joined } = useKeys(params);
	// The read set as the holds take it: its names once each, in order, and its key (`readSetOf`).
	const { names, key: readKey } = useReadSet(read);
	const [leases, setLeases] = useState<Leases>();
	// The takes now: reconciled as the params change (a key kept keeps its take; only the keys that leave are given
	// back, after the new ones are taken), all given back at unmount. A kept reference never passes through the linger.
	const kept = useRef<Leases | undefined>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `joined`, `readKey`: `params`, `read` by value.
	useEffect(() => {
		const before = kept.current;
		// Takes of another host, contract or read set are none of these: each key taken anew, the old ones given back.
		const same = before?.store === store && before.Type === Type && before.readKey === readKey ? before : undefined;
		const follow = followedOf(Type, names);
		const taken = new Map<string, Taken<Contract>>();
		params.forEach((each, at) => {
			const key = keys[at]!;
			// One take per params: the same params twice share it.
			if (taken.has(key)) return;
			const held = same?.taken.get(key);
			if (held !== undefined) {
				taken.set(key, held);
				return;
			}
			const take = store.take<Contract>(Type, each, key, follow);
			taken.set(key, take);
			// One report per refusal: the reader whose take made it reports; readers sharing it while it stands don't.
			if (take.kind === "refused" && take.fresh)
				reportError("pi-roam web: a hold the host refused", take.error, BACKGROUND_CONTEXT);
		});
		for (const [key, take] of before?.taken ?? NO_TAKES) if (same === undefined || !taken.has(key)) take.give();
		const now = { store, Type, readKey, taken };
		kept.current = now;
		setLeases(now);
	}, [store, Type, joined, readKey]);
	useGivenBackAtUnmount(kept);
	// The leases are this host's, contract's and read set's, as the reconcile takes them: a component moved under
	// another host, asking another contract or reading other members, shows what that one holds.
	const own = leases?.store === store && leases.Type === Type && leases.readKey === readKey ? leases.taken : undefined;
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
	// A carrier's take follows `read` for the readers to come, but its answers watch no member: a member's change
	// renders it not (its holder decides the page, the view below reads the members itself).
	const watched = who.kind === "carrier" ? NO_MEMBERS : names;
	const watchedKey = who.kind === "carrier" ? "" : readKey;
	// The watch of the last commit, written at commit only: a watch made anew (a source loaded or gone, a change of
	// language) answers each reference both read as that one did; one a render React abandons is never written here.
	const committed = useRef<HoldsWatch | undefined>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `watchedKey` is `watched` by value.
	const watch = useMemo(() => {
		const words: Words = { plugins: required ? pluginWaitOf(host) : undefined, errorText };
		return new HoldsWatch(store, Type, same, watched, watchedKey, words, committed.current);
	}, [store, host, Type, same, watchedKey, required, errorText]);
	useLayoutEffect(() => {
		committed.current = watch;
	}, [watch]);
	const answers = useSyncExternalStore(watch.subscribe, watch.snapshot, watch.snapshot) as readonly Hold<C, R>[];
	// One tracker per hook call, made at its first tracked render (where its call site's stack is taken); none under a
	// page hold.
	const tracking = useContext(Tracking) && who.kind !== "carrier";
	const tracker = useRef<ReadTracker | undefined>(undefined);
	if (tracking)
		tracker.current ??= new ReadTracker(host, who.kind === "named" ? namedHolder(who.name) : siteHolder(Type.name));
	const reads = tracking ? tracker.current : undefined;
	useEffect(() => reads?.mount(), [reads]);
	const answered = reads === undefined ? answers : reads.wrap(answers);
	useTrackerCommitted(reads, answered);
	return answered;
}

/**
 * Gives `kept`'s takes back at the unmount. A hook of its own: the cleanup lives as long as the component, and a
 * closure made in `useHeldOf` would keep that render's whole scope (its sources, watch and answers) alive with it.
 */
function useGivenBackAtUnmount(kept: { current: Leases | undefined }): void {
	useEffect(
		() => () => {
			// The reconcile ran at mount (effects run in order), so takes are kept. Given back at once, in order: a
			// StrictMode replay takes them again from the linger in the same turn, before the store keeps its cap.
			for (const take of kept.current!.taken.values()) take.give();
			kept.current = undefined;
		},
		[kept],
	);
}

/**
 * Tells `reads` the array of this commit (`ReadTracker.committed`): after a render React abandoned, it answers that
 * array again while its answers are the same. A hook of its own, so its closure keeps no more than these two.
 */
function useTrackerCommitted(reads: ReadTracker | undefined, answered: readonly unknown[]): void {
	useLayoutEffect(() => reads?.committed(answered), [reads, answered]);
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

/**
 * The read set of `read` (`readSetOf`), built only when it changes: the last one while `read` is that array or names
 * the same members in the same order.
 */
function useReadSet(read: readonly string[]): ReadSet {
	const kept = useRef<{ readonly read: readonly string[]; readonly set: ReadSet } | undefined>(undefined);
	const last = kept.current;
	if (last !== undefined && (last.read === read || sameNames(last.read, read))) return last.set;
	const set = readSetOf(read);
	kept.current = { read, set };
	return set;
}

/** Whether two read sets name the same members in the same order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, at) => name === b[at]);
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

/** A component's takes, with what they were taken for (the host's store, the contract, the read set's key). */
type Leases = {
	readonly store: HeldStore;
	readonly Type: Contract;
	readonly readKey: string;
	readonly taken: ReadonlyMap<string, Taken<Contract>>;
};

/** No takes. */
const NO_TAKES: ReadonlyMap<string, Taken<Contract>> = new Map();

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

/** What an answer's words are made with: the page's watch of other plugins, for a `required` hold, and its language. */
type Words = {
	readonly plugins: PluginWait | undefined;
	readonly errorText: (error: unknown) => string;
};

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
	readonly #words: Words;
	#last: readonly Hold<Contract, Read<Contract>>[] = [];
	// The hook call's current `Held` of each of this watch's references (`heldOf`'s `own`): kept by the watch, not by
	// the reference, so a render React abandons leaves nothing behind; replaced at each change, so it keeps nothing
	// superseded; its own cells, copied from the committed watch it follows, so nothing it reads reaches that one.
	readonly #own = new Map<object, HeldMemo>();

	constructor(
		store: HeldStore,
		Type: Contract,
		sources: readonly Source[],
		read: readonly string[],
		readKey: string,
		words: Words,
		before: HoldsWatch | undefined,
	) {
		this.#store = store;
		this.#Type = Type;
		this.#sources = sources;
		this.#read = read;
		this.#readKey = readKey;
		this.#words = words;
		// Each reference the committed watch of this read set answered keeps its `Held` here (a copy of the pointer).
		if (before === undefined || before.#readKey !== readKey) return;
		for (const source of sources) {
			if (source.kind !== "held") continue;
			const cell = before.#own.get(source.ref);
			if (cell !== undefined) this.#own.set(source.ref, { last: cell.last });
		}
	}

	/** Follows every source's state and read members until the returned call. */
	readonly subscribe = (changed: () => void): (() => void) => {
		let stopped = false;
		const followed = followedNames(this.#Type);
		const members = new Map<string, { readonly member: Member; readonly end: () => void }>();
		// Followed by a `required` hold, from the first source that waits for another plugin on.
		let plugins: (() => void) | undefined;
		const resync = () => {
			if (stopped) return;
			if (plugins === undefined && this.#sources.some(waiting))
				plugins = this.#words.plugins?.follow(this.#Type.name, changed);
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
					// A followed member can fail before it has a value: read its error while the watch waits for recovery.
					if (member !== undefined) {
						const end = watchStore(member).subscribe(changed, followed.has(name) ? changed : undefined);
						members.set(slot, { member, end });
					}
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
						// Its `Held` of this read set kept while this component reads it.
						readerOf(source.ref, this.#readKey),
					]
				: [],
		);
		resync();
		return () => {
			stopped = true;
			plugins?.();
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

	/** The hook call's memo of its current `Held` of `ref` (see `#own`). */
	#ownOf(ref: object): HeldMemo {
		let own = this.#own.get(ref);
		if (own === undefined) {
			own = { last: undefined };
			this.#own.set(ref, own);
		}
		return own;
	}

	/** The answer of one source (see `Hold`). */
	#holdOf(source: Source): Hold<Contract, Read<Contract>> {
		switch (source.kind) {
			case "none":
				return LOADING;
			case "refused":
				return failedOf(source.error, this.#words.errorText);
			case "held":
				return this.#readyOf(source.ref);
		}
	}

	/** Where `ref` stands (see `Hold`). */
	#readyOf(ref: HeldRef): Hold<Contract, Read<Contract>> {
		const state = ref.state.value;
		const reconnecting = state.kind === "loading" && this.#store.wasLive(ref);
		if (state.kind !== "live" && !reconnecting) {
			const { plugins, errorText } = this.#words;
			const error = waitedFor(state);
			const message = error === undefined ? undefined : plugins?.said(this.#Type.name, error);
			// As an error that carries its words, which are the reader's language's.
			return message === undefined ? notReady(state, errorText) : failedOf({ details: { message } }, errorText);
		}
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
				return isChordError(error) && error.code === "not_ready" ? LOADING : failedOf(error, this.#words.errorText);
			}
		}
		const granted = (ref as { readonly granted?: ReadonlySet<string> }).granted;
		const held = heldOf(this.#Type, ref, granted, this.#read, this.#readKey, values, this.#ownOf(ref));
		return readyAnswerOf(held);
	}
}

/** Whether `source` waits for what another plugin may give (`plugin-wait.ts`). */
function waiting(source: Source): boolean {
	return source.kind === "held" && waitedFor(source.ref.state.value) !== undefined;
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

/** Loading: one answer object for every hold that loads. */
export const LOADING = { kind: "loading" } as const;

/** Unavailable with no words (a read member the grant doesn't give, a denial with none). */
export const UNAVAILABLE = { kind: "unavailable", why: undefined } as const;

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

/** A ready answer: one per snapshot, so a link drop and its reconnect render no holder again. */
const readyAnswerOf = answerCache(
	(held: AnyHeld): Hold<Contract, Read<Contract>> => ({ kind: "ready", held }) as Hold<Contract, Read<Contract>>,
);

/** A hold taken ahead of the screen that reads it (`usePreHold`): `Type(params)`, following what `read` names. */
export type PreHold = <C extends Contract, const R extends Read<C> = readonly []>(
	Type: C,
	params: ParamsOf<C>,
	read: R,
) => void;

/**
 * Holds ahead of a screen, before the page decides to show it (a press on a row whose address it opens): each call takes
 * `Type(params)` following what `read` names and gives it back at once, so it lingers (`HELD_LINGER_MS`, at most
 * `HELD_LINGER_CAP`, the oldest first) and the screen's `useHeld` of the same params, reading the same members, takes it
 * from the linger with its answers in. Fire and forget: nothing renders, and a refusal is the screen's to report when it
 * holds. One function per page host.
 */
export function usePreHold(): PreHold {
	const store = heldStoreOf(useHost());
	return useMemo(() => preHoldOn(store), [store]);
}

/** `usePreHold`'s function on `store`. */
function preHoldOn(store: HeldStore): PreHold {
	return (Type, params, read) => {
		const { names } = readSetOf(read);
		store.take<Contract>(Type, params, paramsKey(params), followedOf(Type, names)).give();
	};
}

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
