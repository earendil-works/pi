// Contract handles: the branded, immutable value an app declares, its type-level shape, and the Chord-owned data
// behind it.

import type { Context } from "../context/index.ts";
import type { Watchable, WatchHandle } from "../watch.ts";
import type { CachedData, CachedFactsOf, CachedMember } from "./cached.ts";
import type { Change, CurrentStep, History, MembersShape, TicksShape } from "./history.ts";
import type { Address, KindShape } from "./host-kind.ts";
import { imagesAt, type TickImages } from "./images.ts";
import type { MessageData } from "./message.ts";
import type { OrderedData, OrderedMember } from "./ordered.ts";
import type { Params, ParamsData } from "./params.ts";
import type { Followed, Method, NullSchema, QueriesMember, Schema, StateSchemaOf, Static } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";

export type Kind = "remote" | "local";

/**
 * Everything the types know about a contract: kind, name, params, the whole history (each version's members and
 * ticks) and, for a remote contract that declares one, the schema of its admission's data.
 */
export type ContractShape = {
	readonly kind: Kind;
	readonly name: string;
	readonly params: Params;
	readonly history: History;
	readonly admission?: Schema;
};

/** A declared contract: a branded handle, immutable by convention. Spread or hand-built copies are refused. */
export interface Contract<S extends ContractShape = ContractShape> {
	readonly kind: S["kind"];
	readonly name: S["name"];
	readonly version: number;
	readonly fingerprint: string;
	/** Type only: absent at runtime. */
	readonly "~shape"?: S;
}

export type ShapeOf<C extends Contract> = NonNullable<C["~shape"]>;

/** The members of a contract's current version. */
export type CurrentMembers<C extends Contract> = CurrentStep<ShapeOf<C>["history"]>["members"];

/** The ticks of a contract's current version. */
export type CurrentTicks<C extends Contract> = CurrentStep<ShapeOf<C>["history"]>["ticks"];

/** The ticks of `C`'s current version: the names an admission may grant (D149); `never` for a contract without any. */
export type TickName<C extends Contract> = keyof CurrentTicks<C> & string;

/**
 * The followed state members of `C`'s current version (`listOf`, `whileFollowed`): the names a holder may follow by
 * name (`followMembers`); `never` for a contract without any.
 */
export type FollowedName<C extends Contract> = {
	[M in keyof CurrentMembers<C>["state"]]: CurrentMembers<C>["state"][M] extends Followed ? M : never;
}[keyof CurrentMembers<C>["state"]] &
	string;

/**
 * The members some tick of `T` gives (a remote contract's grantable members): there for a caller only if granted. Any
 * name for ticks not known in the types (a generic contract's), so code over any contract checks every member.
 */
export type GivenIn<T extends TicksShape> = string extends keyof T
	? string
	: Exclude<T[keyof T]["gives"][number], keyof T>;

/**
 * The names a caller granted on `C` may have (`granted`, D149): its granted ticks (with the ticks they give) and the
 * members those give.
 */
export type GrantedName<C extends Contract> = TickName<C> | GivenIn<CurrentTicks<C>>;

/**
 * The value a contract's admission hands its factory (slice 14 §2.1, D149): the data its `admission` schema describes
 * and the names granted to the caller (its granted ticks and the members they give); `never` for a contract that takes
 * no admission.
 */
export type AdmittedOf<C extends Contract> = WithData<C, { readonly granted: ReadonlySet<GrantedName<C>> }>;

/**
 * The value an admission allows (`allow(value)`): the data its `admission` schema describes, and the ticks the caller
 * gets (none when left out).
 */
export type AllowedOf<C extends Contract> = WithData<C, { readonly granted?: readonly TickName<C>[] }>;

/**
 * `G` with the data `C`'s `admission` schema declares; `never` for a contract not served with `admit` (it declares no
 * `admission` and no tick).
 */
type WithData<C extends Contract, G> = ShapeOf<C> extends { readonly admission: infer A extends Schema }
	? Static<A> & G
	: [TickName<C>] extends [never]
		? never
		: G;

/** The params object of a contract. */
export type ParamsOf<C extends Contract> = { [F in keyof ShapeOf<C>["params"]]: Static<ShapeOf<C>["params"][F]> };

/**
 * What a factory returns: a `Watchable` per state member, a function per method, `(args, context)`, or `(context)`
 * when the method takes no arguments, an event member per event member; the state and event members a remote
 * contract's ticks give as builders, `() => watchable`, called only if granted (slice 15 §1.3). `X` is the context the
 * methods get.
 */
export type Implementation<C extends Contract, X extends Context = Context> = ShapeOf<C>["kind"] extends "local"
	? MembersImplementation<CurrentMembers<C>, X>
	: RemoteImplementation<CurrentMembers<C>, CurrentTicks<C>, X>;

/**
 * Members: a `Watchable` per state member, a function per method, an `EventMember` per event member (an object's own
 * `EventSource`, or a reference's member it re-exposes) and, in a local contract, a `KeyedWatchable` per keyed member,
 * the named queries of a `queries` member, the `OrderedRows` of an ordered member and the caches of a `cached` member.
 */
export type MembersImplementation<V extends MembersShape, X extends Context = Context> = {
	[M in
		| keyof V["state"]
		| keyof V["methods"]
		| keyof NonNullable<V["keyed"]>
		| keyof NonNullable<V["events"]>
		| keyof NonNullable<V["queries"]>
		| keyof NonNullable<V["ordered"]>
		| keyof NonNullable<V["cached"]>]: M extends keyof V["methods"]
		? MethodFunction<V["methods"][M], X>
		: M extends keyof V["state"]
			? Watchable<Static<StateSchemaOf<V["state"][M]>>>
			: M extends keyof NonNullable<V["keyed"]>
				? KeyedWatchable<Static<NonNullable<V["keyed"]>[M]>, KeyOfMember<NonNullable<V["keyed"]>[M]>>
				: M extends keyof NonNullable<V["events"]>
					? EventMember<Static<NonNullable<V["events"]>[M]>>
					: M extends keyof NonNullable<V["queries"]>
						? NamedQueriesOf<NonNullable<V["queries"]>[M]>
						: M extends keyof NonNullable<V["ordered"]>
							? OrderedRowsOf<NonNullable<V["ordered"]>[M]>
							: M extends keyof NonNullable<V["cached"]>
								? CachedOf<NonNullable<V["cached"]>[M]>
								: never;
};

/** The caches of a `cached` member declaration (ERNDL-1354): one per name of its facts. */
export type CachedOf<M> = M extends CachedMember<infer F> ? CachedFactsOf<F> : never;

/** The rows of an ordered member declaration. */
export type OrderedRowsOf<O> = O extends OrderedMember<infer S> ? OrderedRows<Static<S>> : never;

/**
 * An ordered member (ERNDL-1317): what `self.ordered` returns, which implements it, and what a reference has of it, which
 * `self.list(name, ref.member, { first })` reads. Its rows are `T`, kept in the member's order by its provider.
 */
export interface OrderedRows<T> {
	/** Type only: the rows. */
	readonly "~rows": T[] | undefined;
}

/** A remote factory's members: as `MembersImplementation`, with the state and event members ticks give as builders. */
type RemoteImplementation<V extends MembersShape, T extends TicksShape, X extends Context> = {
	[M in keyof MembersImplementation<V, X>]: M extends Exclude<GivenIn<T>, keyof V["methods"]>
		? () => MembersImplementation<V, X>[M]
		: MembersImplementation<V, X>[M];
};

/** The named queries of a `queries` member declaration: one per listed name, typed by its item and arguments. */
export type NamedQueriesOf<Q> = Q extends QueriesMember<infer I, infer A>
	? { readonly [N in keyof A]: NamedQuery<Static<I>, Static<A[N]>> }
	: never;

/** A page of a named query's items and, when more follow, the cursor to continue after it. */
export type QueryPage<T> = { readonly items: T[]; readonly next?: string };

/**
 * A named query (slice 14 §3.1): a query a store offers under a name, with arguments of `A` and items of `T`. Read
 * live with `self.liveQuery`, counted with `self.count`, shown as a list with `self.list`, or read a page at a time.
 */
export interface NamedQuery<T, A> {
	/** Up to `limit` items for `args` (after `options.after`), and the cursor of the next page when there is one. */
	page(args: A, limit: number, context: Context, options?: { readonly after?: string }): Promise<QueryPage<T>>;
	/** Type only: the arguments. */
	readonly "~args"?: A;
}

/**
 * A subscription to an event member (`EventMember.on`): it lives until `stop()`, its context's abort or its reference's
 * release.
 */
export interface EventSubscription {
	/** Ends the subscription; its listener is not called again, a call already due included. Idempotent. */
	stop(): void;
}

/**
 * An event member as its readers have it (decision "Events: fire-and-forget members"): a reference's, which receives
 * the values its object emits while it is bound to an instance that has the member (granted it), never one emitted before
 * it bound, never replayed. Not a `Watchable`: no value, no derive or routine source.
 */
export interface EventMember<T> {
	/**
	 * Subscribes `listener` at once, bound or not: it gets every event delivered to this member from now on, `at` the
	 * emitting host's `Date.now()` at the emit. Rejects `released` for a released reference and with the abort reason of
	 * an aborted `ctx`.
	 */
	on(listener: (event: { readonly value: T; readonly at: number }) => void, ctx: Context): Promise<EventSubscription>;
}

/** An event member as its object owns it (`self.events<T>()`): it emits. */
export interface EventSource<T> extends EventMember<T> {
	/**
	 * Emits `value` now, outside any transaction: delivered after every state change published before the event flush
	 * (a microtask), to the references bound before this emit. Throws `released` after its attempt's seal.
	 */
	emit(value: T): void;
}

/**
 * A keyed state member (slice 6a §12): documents by key, each watchable on its own; a keyed document handle
 * provides it. `at(key)` is valid only in a factory (it pins the key while that attempt lives).
 */
export interface KeyedWatchable<T, Key = string> {
	/** The document at `key`, `undefined` when absent. */
	get(key: Key, context: Context): Promise<T | undefined>;
	/** A watch of the document at `key` that follows its address, `undefined` when absent. */
	watch(key: Key, context: Context): Promise<WatchHandle<T> | undefined>;
	/** In a factory only: the document at `key` as a watchable, `initial()` while absent. */
	at(key: Key): Watchable<T>;
}

/**
 * A host-keyed member's schema in a contract's types: its documents' schema carrying the key's host kind (type only;
 * `keyed(schema, kind)` declares it).
 */
export type HostKeyed<S, K extends KindShape> = S & { readonly "~key"?: K };

/** The key type of a keyed member's schema: an address of its host kind, or a string. */
export type KeyOfMember<S> = S extends { readonly "~key"?: infer K }
	? K extends KindShape
		? Address<K>
		: string
	: string;

/** A method as a function: without the argument when its argument schema is `null` (`null` stays the wire form). */
type MethodFunction<M extends Method, X extends Context = Context> = M["args"] extends NullSchema
	? (context: X) => Promise<Static<M["result"]>>
	: (args: Static<M["args"]>, context: X) => Promise<Static<M["result"]>>;

/** The Chord-owned data behind a contract handle. */
export type ContractData = {
	readonly kind: Kind;
	readonly name: string;
	readonly params: ParamsData;
	/** A remote contract's host address: the address of the host serving an object for its params; none for local. */
	readonly hostAddress: HostAddress | undefined;
	/** Every version of the history, oldest first; the last is current. */
	readonly versions: readonly VersionData[];
	/** The kind of every name ever declared in the history: a member's kind, or a tick (a name is one or the other). */
	readonly kinds: ReadonlyMap<string, NameKind>;
	/** A remote contract's admission, as its current version declares it; none without one, and for local. */
	readonly admission: AdmissionData | undefined;
	/**
	 * A remote contract's: every state member, method and event member a version of the history had, whether a tick
	 * gives it, which never changes across a history (slice 15 §1.1, D153 Q2; a new base changes it); none for local.
	 */
	readonly given: ReadonlyMap<string, boolean>;
};

/**
 * A contract's admission (slice 14 §2.1): the schema of the data its factory is handed, and that schema's
 * fingerprint. Never part of the contract's fingerprint; a reload's staging compares it (the value is never checked).
 */
export type AdmissionData = { readonly schema: Snapshot; readonly fingerprint: string };

export type MemberKind = "state" | "method" | "keyed" | "event" | "queries" | "ordered" | "cached";

/** What a name of a contract's history is: a member of its kind, or a tick. */
export type NameKind = MemberKind | "tick";

/** A `hostAddress` as Chord calls it: with checked params. Plugin code: what it returns is checked where routed. */
export type HostAddress = (params: ParamsOf<Contract>) => Address;

export type VersionData = {
	readonly version: number;
	readonly fingerprint: string;
	readonly members: MembersData;
	/** Its ticks (a remote contract's, D149), sorted by name; none for a local contract. */
	readonly ticks: readonly TickData[];
	/** Its ticks' names, sorted: what an admission may grant at this version (an admission's indexes). */
	readonly tickNames: readonly string[];
	/** The members its ticks give (its grantable members): a caller has one only if a granted tick gives it. */
	readonly grantable: ReadonlySet<string>;
	/**
	 * Its followed state members (ERNDL-1242: `listOf`, `whileFollowed`): a holder has their values, and the provider
	 * runs the reads behind them, only while something follows them.
	 */
	readonly followed: ReadonlySet<string>;
	/** Its ticks and grantable members, sorted: the names a binding may be granted (the wire's indexes, §22). */
	readonly grants: readonly string[];
	/** The changes that produced this version; empty for a base. */
	readonly changes: readonly Change[];
	/**
	 * The previous version's ticks mapped to this version's (D149: renames, splits, removals; `images.ts` composes an
	 * older version's images from these); none for a base and for a version that added, removed, renamed and split no
	 * tick.
	 */
	readonly tickStep: TickImages | undefined;
};

/** A contract version's members, or the part of them one binding was granted. */
export type MembersData = {
	readonly state: ReadonlyMap<string, Snapshot>;
	readonly methods: ReadonlyMap<string, MethodData>;
	/** Keyed state members (slice 6a §12): only a local contract has any. */
	readonly keyed: ReadonlyMap<string, KeyedSnapshot>;
	/** Event members: their values' schemas (JSON only). */
	readonly events: ReadonlyMap<string, Snapshot>;
	/** `queries` members (slice 14 §3.1): only a local contract has any. */
	readonly queries: ReadonlyMap<string, QueriesData>;
	/** Ordered members (ERNDL-1317): only a local contract has any. */
	readonly ordered: ReadonlyMap<string, OrderedData>;
	/** `cached` members (ERNDL-1354): only a local contract has any. */
	readonly cached: ReadonlyMap<string, CachedData>;
};

/** A `queries` member's snapshots: its items' schema, and each named query's arguments. */
export type QueriesData = { readonly item: Snapshot; readonly args: ReadonlyMap<string, Snapshot> };

/** A keyed member's schema snapshot and, for a host-keyed one, the host kind its keys are addresses of. */
export type KeyedSnapshot = Snapshot & { readonly key?: KindShape & { readonly kind: string } };

export type MethodData = { readonly args: Snapshot; readonly result: Snapshot };

/** A tick as `ticksOf` lists it: its name, its label (if declared) and the members and ticks it gives, sorted. */
export type TickInfo = {
	readonly name: string;
	readonly label: MessageData | undefined;
	readonly gives: readonly string[];
};

/** A tick of a version: as `TickInfo`, with its closure (the ticks it grants, itself included) and their members. */
export type TickData = TickInfo & { readonly closure: readonly string[]; readonly members: readonly string[] };

/** The data behind a contract handle; refuses spread and hand-built copies. */
export function contractData(contract: Contract): ContractData {
	const data = contracts.get(contract);
	if (data === undefined) {
		throw new Error(`${contract.name}: not a declared contract (spread and hand-built copies are refused)`);
	}
	return data;
}

const contracts = new WeakMap<Contract, ContractData>();

/** Whether a method takes no arguments: its argument schema is `null`, so its functions omit the argument. */
export function takesNoArgs(method: MethodData): boolean {
	// A schema's normal form is an object of keywords.
	const normal = method.args.normal as { readonly [keyword: string]: unknown };
	return normal.type === "null" && Object.keys(normal).length === 1;
}

/** A contract's current version. */
export function currentVersion(contract: Contract): VersionData {
	return contractData(contract).versions.at(-1)!;
}

/** The members of a contract's current version. */
export function currentMembers(contract: Contract): MembersData {
	return currentVersion(contract).members;
}

/** The member names of a contract, by kind. */
export type MemberNames = {
	readonly state: readonly string[];
	readonly methods: readonly string[];
	readonly events: readonly string[];
};

/**
 * The names of the state members, methods and event members of a contract's current version, grantable ones included,
 * in the order declared: for code that fills an implementation from another object's members. A local contract's keyed,
 * `queries`, ordered and `cached` members are not among them.
 */
export function memberNames(contract: Contract): MemberNames {
	const { state, methods, events } = currentMembers(contract);
	return { state: [...state.keys()], methods: [...methods.keys()], events: [...events.keys()] };
}

/**
 * The followed state members of a contract's current version (`listOf`, `whileFollowed`): the names a holder may follow
 * by name (a hold's `follow`, `followMembers`), for code that splits a set of members it reads into the ones it follows.
 */
export function followedNames(contract: Contract): ReadonlySet<string> {
	return currentVersion(contract).followed;
}

/** Version `version` of a contract's history (an older consumer's binding, Q10). */
export function versionAt(contract: Contract, version: number): VersionData {
	const { versions } = contractData(contract);
	// Callers name a version the provider binds (`binds`): its history has it.
	return versions[versionIndex(versions, version)]!;
}

/**
 * Where `version` is in `versions`: a history's versions are contiguous from its base, so the index is the distance
 * from the base (outside the history: an index `versions` has no entry at).
 */
export function versionIndex(versions: readonly VersionData[], version: number): number {
	return version - versions[0]!.version;
}

/** Granted nothing: the shared empty set (a contract without ticks, a denied or unbound reference). */
export const NO_GRANTS: ReadonlySet<string> = new Set();

/**
 * The members of `version` a binding granted `granted` has: its plain members and the granted ones. Shared per version
 * and set of granted members while anything has them: found by the set itself first (granted sets are shared,
 * `grantedSet` in `host/admission.ts`, so a bind makes no key), else by the granted members' names, whose entry holds
 * its members weakly and goes with them (no ever-growing table of the combinations a version saw).
 */
export function grantedMembers(version: VersionData, granted: ReadonlySet<string>): MembersData {
	if (version.grantable.size === 0) return version.members;
	const shapes = shapesOf(version);
	let members = shapes.bySet.get(granted);
	if (members !== undefined) return members;
	// Another set of the same names (a consumer's, a test's) shares the members of its names' key.
	const kept = [...version.grantable].filter((member) => granted.has(member)).sort();
	const key = JSON.stringify(kept);
	members = shapes.byNames.get(key)?.deref();
	if (members === undefined) {
		const plain = <T>(entries: ReadonlyMap<string, T>): ReadonlyMap<string, T> =>
			new Map([...entries].filter(([member]) => !version.grantable.has(member) || granted.has(member)));
		const { state, methods, keyed, events, queries, ordered, cached } = version.members;
		members = {
			state: plain(state),
			methods: plain(methods),
			keyed,
			events: plain(events),
			queries,
			ordered,
			cached,
		};
		const ref = new WeakRef(members);
		shapes.byNames.set(key, ref);
		shapes.collected.register(members, { key, ref });
	}
	shapes.bySet.set(granted, members);
	return members;
}

/**
 * `version`'s granted members, made by the first. A function of its own: the registry's callback closes over this
 * function's variables alone (one made in `grantedMembers` kept the first set granted, and its members, alive).
 */
function shapesOf(version: VersionData): GrantedShapes {
	let shapes = grantedShapes.get(version);
	if (shapes === undefined) {
		const byNames = new Map<string, WeakRef<MembersData>>();
		// Drops the entry of collected members, unless it holds members of the same names made since.
		const collected = new FinalizationRegistry<{ readonly key: string; readonly ref: WeakRef<MembersData> }>(
			({ key, ref }) => {
				if (byNames.get(key) === ref) byNames.delete(key);
			},
		);
		shapes = { bySet: new WeakMap(), byNames, collected };
		grantedShapes.set(version, shapes);
	}
	return shapes;
}

/**
 * A version's granted members: by the granted set (while the set lives), and weakly by the granted members' names,
 * with the registry that drops a collected entry: owned by the version's entry alone (its holdings name no table).
 */
type GrantedShapes = {
	readonly bySet: WeakMap<ReadonlySet<string>, MembersData>;
	readonly byNames: Map<string, WeakRef<MembersData>>;
	readonly collected: FinalizationRegistry<{ readonly key: string; readonly ref: WeakRef<MembersData> }>;
};

const grantedShapes = new WeakMap<VersionData, GrantedShapes>();

/**
 * The names a binding of `version` has when its caller's admission on `contract` (its current version) granted
 * `granted` (design §7): `granted` itself at the current version; at an older one, its grantable members granted by
 * name (the current grant decides; a name is one member or one tick across the history), and each of its ticks whose
 * images (`images.ts`) are all granted, none of a removed one (a rename reads back, a split's targets collapse to the
 * old name only when all are granted), and only when every member it gives there is granted (a member moved to another
 * tick takes it away); a member removed since is granted by those ticks that gave it (it is in no current grant; its
 * replacement or mapping serves it). Kept while that history's images, that version and `granted` live: an older
 * consumer's bindings share one set per grant.
 */
export function grantedAt(contract: Contract, version: number, granted: ReadonlySet<string>): ReadonlySet<string> {
	const data = contractData(contract);
	return grantedIn(data, versionIndex(data.versions, version), granted);
}

/** `grantedAt` for the version at `index` of `data`'s history. */
function grantedIn(data: ContractData, index: number, granted: ReadonlySet<string>): ReadonlySet<string> {
	const { versions } = data;
	if (index === versions.length - 1 || granted.size === 0) return granted;
	// Callers name a version the provider binds: its history has it.
	const version = versions[index]!;
	const images = imagesAt(data, index)!;
	let byVersion = grantedAtSets.get(images);
	if (byVersion === undefined) {
		byVersion = new WeakMap();
		grantedAtSets.set(images, byVersion);
	}
	let byGrant = byVersion.get(version);
	if (byGrant === undefined) {
		byGrant = new WeakMap();
		byVersion.set(version, byGrant);
	}
	const known = byGrant.get(granted);
	if (known !== undefined) return known;
	const names = new Set<string>();
	// A given member stays given across a history: one the current version does not give is gone.
	const given = versions.at(-1)!.grantable;
	for (const { name, members } of version.ticks) {
		const now = images.get(name)!;
		if (now.length === 0 || !now.every((tick) => granted.has(tick))) continue;
		// Only when everything it gives here is granted: a member moved to another tick takes the tick away (its own
		// removed members count, as below).
		if (!members.every((member) => !given.has(member) || granted.has(member))) continue;
		names.add(name);
		// A member removed since is granted by the ticks granted here that gave it.
		for (const member of members) if (!given.has(member)) names.add(member);
	}
	for (const member of version.grantable) if (granted.has(member)) names.add(member);
	const at = names.size === 0 ? NO_GRANTS : names;
	byGrant.set(granted, at);
	return at;
}

/**
 * Older versions' names by the images they were read through, the version and the granted set, each weakly: the
 * images are one history's (a version is shared by every history evolved from it, and one map may serve several of a
 * history's versions, whose members differ), so an entry goes with its history, its version or its grant.
 */
const grantedAtSets = new WeakMap<
	TickImages,
	WeakMap<VersionData, WeakMap<ReadonlySet<string>, ReadonlySet<string>>>
>();

/**
 * The names a binding of `version` granted `granted` on `contract` has (`grantedAt`) as the wire carries them: indexes
 * into that version's `grants`, in a list of the caller's own (a message's lists are its codec's to write, which may be
 * user code). Computed once per version and set, kept while both live, and copied: a copy of 2 indexes allocates 35 B
 * in 6 ns, a walk of the grants into a grown list 200 B in 36 ns.
 */
export function grantIndexes(contract: Contract, version: number, granted: ReadonlySet<string>): number[] {
	const history = contractData(contract);
	const index = versionIndex(history.versions, version);
	const names = grantedIn(history, index, granted);
	if (names.size === 0) return NO_INDEXES;
	const data = history.versions[index]!;
	let lists = grantIndexLists.get(data);
	if (lists === undefined) {
		lists = new WeakMap();
		grantIndexLists.set(data, lists);
	}
	let indexes = lists.get(names);
	if (indexes === undefined) {
		indexes = [];
		const { grants } = data;
		for (let index = 0; index < grants.length; index++) if (names.has(grants[index]!)) indexes.push(index);
		lists.set(names, indexes);
	}
	return indexes.slice();
}

const grantIndexLists = new WeakMap<VersionData, WeakMap<ReadonlySet<string>, number[]>>();

/** No indexes: one shared empty list, as before the hot-path pass. */
const NO_INDEXES: number[] = [];

/**
 * Members' names in the order links index them: each kind sorted; members without event members share one empty list.
 * Made once per `members` (a version's, or a version's granted to one set of names: every binding of them shares the
 * lists) and kept weakly: gone with its contract.
 */
export function memberOrder(members: MembersData): MemberNames {
	let order = memberOrders.get(members);
	if (order === undefined) {
		order = {
			state: [...members.state.keys()].sort(),
			methods: [...members.methods.keys()].sort(),
			events: members.events.size === 0 ? NO_NAMES : [...members.events.keys()].sort(),
		};
		memberOrders.set(members, order);
	}
	return order;
}

const memberOrders = new WeakMap<MembersData, MemberNames>();

/**
 * The names of `version`'s state members, grantable ones included, sorted: what a hold's followed members are indexes
 * into (`hold.follows`, `follow`, ERNDL-1242).
 */
export function sortedState(version: VersionData): readonly string[] {
	return memberOrder(version.members).state;
}

const NO_NAMES: readonly string[] = [];

/** A new contract handle for `data`; the caller states the type-level shape. */
export function createContract<C extends Contract>(data: ContractData): C {
	const current = data.versions.at(-1)!;
	const contract: Contract = {
		kind: data.kind,
		name: data.name,
		version: current.version,
		// The current version's, computed at its first read (`materialize`).
		get fingerprint() {
			return current.fingerprint;
		},
	};
	contracts.set(contract, data);
	// The shape is type-level only; every caller states the shape it built.
	return contract as C;
}
