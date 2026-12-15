// References (§7): what `get` and `hold` return, a plain object built from the contract's members, and its binding to
// the object: counted as a reference, it follows the object's state, parks calls while loading, keeps the
// per-reference watches and event subscriptions and is released once. A binding whose object a reload removed, or
// whose version it no longer binds, waits unbound and binds again (slice 7b §6); one of an older version reads adapted
// members (Q10).

import { BACKGROUND_CONTEXT, type Context } from "../context/index.ts";
import type {
	Contract,
	EventSubscription,
	GrantedName,
	Implementation,
	KindShape,
	ParamsOf,
} from "../contracts/index.ts";
import {
	type CurrentMembers,
	type CurrentTicks,
	currentVersion,
	type GivenIn,
	grantedMembers,
	keyOfAddress,
	type MembersImplementation,
	type MembersShape,
	NO_GRANTS,
	type ShapeOf,
	type TicksShape,
	takesNoArgs,
} from "../contracts/internal.ts";
import { ChordError, type FailureCause, type Principal } from "../data/index.ts";
import { invalid, keptCause, keptError, sameCause, stackless } from "../data/internal.ts";
import { Keyed, type KeyedSlot, type SealToken, Singleton } from "../documents/internal.ts";
import type { JsonValue } from "../json.ts";
import { RETRY_HOPS } from "../link/internal.ts";
import { appended, NO_ITEMS } from "../lists.ts";
import { SmallSet } from "../small-set.ts";
import {
	type Batch,
	Constant,
	type DeriveSource,
	handedOut,
	openWhenValued,
	Source,
	startable,
} from "../state/internal.ts";
import { storedText } from "../store/text.ts";
import type { NativeWatchable, Watch, Watchable } from "../watch.ts";
import type { PinnedKey } from "./attempt.ts";
import { ReferenceCached, type ResolvedCached } from "./cached-member.ts";
import { type Caller, withLinkedAbortSignal } from "./ctx.ts";
import { type EventListener, type EventNode, type HostEvents, subscribe } from "./events.ts";
import { type KeyedBinding, notGranted } from "./members.ts";
import {
	type QueriesChange,
	type QueryFollower,
	type ResolvedQuery,
	referenceQueries,
	type Unserved,
} from "./named-query.ts";
import type { ChordObject, Holder, Removal } from "./object.ts";
import { ReferenceOrdered, type ResolvedOrdered } from "./ordered-member.ts";
import { ParkedCalls } from "./parked.ts";
import { type Ended, type Failed, LOADING, ReferenceState, type RefState } from "./ref-state.ts";
import { ReferenceEvents, ReferenceEventTaps } from "./reference-events.ts";
import { ReferenceKeys } from "./reference-keys.ts";
import { type Kept, keptOf, ReferenceSource, readKept } from "./reference-source.ts";
import type { UnboundRequest } from "./unbound.ts";

/**
 * A reference: a local contract's members, or a remote contract's plain members, the members its ticks give while its
 * binding granted them (`undefined` otherwise, slice 15 §1.4) and `granted`, the names granted (the ticks and the
 * members they give, D149); and its state, `retry()` and `release()`. Once it ended (released, its object ended,
 * revoked, gone, its host closed) its sync reads keep its last state (member values, `granted`, given members) and every
 * call, watch, event subscription and follow rejects.
 */
export type Reference<C extends Contract> = ShapeOf<C>["kind"] extends "local"
	? Implementation<C> & Lifecycle
	: RemoteMembers<CurrentMembers<C>, CurrentTicks<C>> & { readonly granted: ReadonlySet<GrantedName<C>> } & Lifecycle;

/** A remote reference's members: the plain ones always, the ones its ticks give optional. */
type RemoteMembers<V extends MembersShape, T extends TicksShape> = {
	readonly [M in Exclude<keyof MembersImplementation<V>, GivenIn<T>>]: MembersImplementation<V>[M];
} & { readonly [M in GivenIn<T> & keyof MembersImplementation<V>]?: MembersImplementation<V>[M] };

/** What every reference has besides its members. */
type Lifecycle = {
	/** The reference's state: loading, live, failed or released; watches get every change. */
	readonly state: NativeWatchable<RefState>;
	/**
	 * Asks a failed object for an attempt now (the backoff skipped, a broken one renewed); an object parked on failed
	 * dependencies passes it on to them, once; otherwise nothing.
	 */
	retry(): void;
	release(): void;
};

/**
 * What a binding is bound to: an object on this host (`ChordObject`), or an object held over a path, the parent link
 * or a route address (`RemoteObject`). It tells its holders of each change of `state`.
 */
export interface Target {
	/** Where it is: an object on this host, or one held over a link (another host decides what it serves). */
	readonly kind: "local" | "remote";
	/** The object in errors: its type, and its params key when it has params. */
	readonly label: string;
	/** Its state as its references show it. */
	readonly state: RefState;
	/**
	 * Its state as a reference of `version` and `fingerprint` sees it: on this host `live` also while a restart's open
	 * old attempt binds that version (decision "Reload restarts every affected object", rule 5); `state` over a link.
	 */
	stateFor(version: number, fingerprint: string): RefState;
	/**
	 * Whether its state members have values for a reference of `version` and `fingerprint` whose hold declared
	 * `declared`: live once (and, on this host, a member its version has plain that the instance's has followed has its
	 * first outcome, ERNDL-1242), for a remote object bound once; and each declared member has its first outcome
	 * (ERNDL-1476: on this host when it binds the live instance at the object's own version and fingerprint, design §7).
	 * Its references are told once a member waited for changed.
	 */
	hydratedFor(version: number, fingerprint: string, declared: readonly string[]): boolean;
	/**
	 * The names its binding was granted last (slice 15 §1.4): kept while it loads or failed; none for a local object
	 * and before the first binding; an object on this host has none while denied (a reference keeps its own last grant).
	 */
	readonly granted: ReadonlySet<string>;
	/**
	 * `granted` as a binding of `version` has it (D153 Q1): the same set at the version that granted it; an older
	 * version's names (`grantedAt`) for an older consumer on this host.
	 */
	grantedFor(version: number): ReadonlySet<string>;
	/** The error of its last failure (an attempt's, or the dependencies it is parked on) while none went live since. */
	readonly lastFailure: ChordError | undefined;
	/** Its instance id while it activates on this host (Q5); `undefined` otherwise and over a link. */
	readonly activationId: string | undefined;
	/**
	 * Whether it holds up this host's start barrier: an object here without its first outcome (decision (a)); a remote
	 * object never does.
	 */
	readonly blocksFirstPass: boolean;
	/** Counts `binding` as a reference; the binding reads `state` itself. */
	hold(binding: Binding): void;
	/** `binding` was released. */
	unhold(binding: Binding): void;
	/**
	 * Followed member `member` is followed through one of its references now (`followed`), or no longer (ERNDL-1242):
	 * over a link it asks the provider for the member, or stops; on this host the member's source is followed directly.
	 */
	memberFollowed(member: string, followed: boolean): void;
	/**
	 * Calls a method of the live object for `binding` (its caller, at its contract's version: an older one is mapped,
	 * Q10); over a link the call is the binding's own, cancelled with its release.
	 */
	call(method: string, args: unknown, binding: Binding, context: Context): Promise<unknown>;
	/**
	 * What a reference of `version` follows for state member `member` now (decision "References are the only
	 * indirection"): the live instance's member (a replica over a link), or nothing (`loading`, or `failed` with the
	 * cause's error), with the member a reference takes its last value from.
	 */
	followed(member: string, version: number): Followed;
	/** The instance its references follow now (they attach to it); `undefined` once it stopped changing. */
	readonly attachable: Attachable | undefined;
	/** Its live instance (a reference's keys pin there; a new one, they pin again); `undefined` when not live. */
	readonly instance: unknown;
	/**
	 * What a reference's hydration holds for once found (`hydratedFor`): the instance shown on this host (a restart's
	 * successor is another), the binding over a link (a rebind is another); `undefined` when not live.
	 */
	readonly hydrationScope: unknown;
	/** The keyed member `member` of the live object: its ultimate slot (slice 6a §12; only local objects have any). */
	keyedMember(member: string): KeyedSlot;
	/**
	 * Where the named query `name` of `queries` member `member` stands for a consumer of `contract` (slice 14 §3.1;
	 * local objects only): the live object's declaration (through every facade), or why there is none, by state.
	 */
	resolveQuery(member: string, name: string, contract: Contract): ResolvedQuery;
	/**
	 * Where ordered member `member` stands for a consumer of `contract` (ERNDL-1317; local objects only): the live
	 * object's source, or why there is none, by state.
	 */
	resolveOrdered(member: string, contract: Contract): ResolvedOrdered;
	/**
	 * Where `cached` member `member` stands for a consumer of `contract` (ERNDL-1354; local objects only): the live
	 * object's caches, or why there are none, by state.
	 */
	resolveCached(member: string, contract: Contract): ResolvedCached;
	/**
	 * How a consumer of `version` reads keyed member `member`'s documents: mapped back to its version when older
	 * (slice 7b §7), `undefined` when as they are; `contract_mismatch` when the provider refuses it.
	 */
	keyedMapping(member: string, version: number): ((current: JsonValue) => JsonValue) | undefined;
	/**
	 * Pins `key` of keyed member `member` on the live instance, loaded, as a consumer of `version` reads it (mapped when
	 * older); only a live local object has keyed members.
	 */
	pinKey(member: string, key: string, version: number, context: Context): Promise<PinnedKey>;
	/**
	 * `ref.retry()` from `binding`, as one step of `walk`: an attempt now if failed; an object parked on failed
	 * dependencies passes it on; ignored otherwise.
	 */
	retry(walk: RetryWalk, binding: Binding): void;
	/**
	 * How many values the shared replica of state member `member` took (a remote object's; decision "References share
	 * one wire hold"); `undefined` without one (and on this host, where members are no replicas).
	 */
	generationOf(member: string): number | undefined;
	/**
	 * The chain of activation waits from this object to `target`, both included (Q5); `undefined` when there is none.
	 * `visited` keeps a search over shared dependencies linear in the waits.
	 */
	pathTo(target: ChordObject, visited: Set<Target>): ChordObject[] | undefined;
}

/**
 * An instance a reference attaches to (`Target.attachable`): it keeps last values of the members that instance was
 * granted, and taps its event members' nodes at its version (none for a member it lacks).
 */
export type Attachable = {
	readonly granted: ReadonlySet<string>;
	eventNode(member: string, version: number): EventNode | undefined;
};

/** The instance a binding's event members tap, and the host's counter value when it bound to it. */
type EventsAt = { readonly instance: Attachable; readonly boundAt: number };

/**
 * A binding's events, for a contract with event members only (decision "Events: fire-and-forget members"): the host's
 * events; the instance its members tap and the counter value of its binding to it (`at`, taken whenever it attaches to
 * another instance shown live, used or not, so a subscription made later still gets what was emitted since; none while
 * it points at nothing); its members' subscriptions and re-exposing nodes (`taps`, made by the first use).
 */
type BindingEvents = { readonly host: HostEvents; at: EventsAt | undefined; taps: ReferenceEventTaps | undefined };

/**
 * What a reference follows of its target for one state member (`Target.followed`): the member of the instance it
 * follows (`instance`, still changing), a member its live instance lacks (`forbidden` when not granted, else
 * `invalid/member`), or nothing: its target loads (no call) or failed (one `failed` call with the cause's error);
 * `last` is the member of `instance`, which stopped changing, that a reference attached to it takes a last value from
 * (never one it never attached to). A denial (an admission refused its caller, slice 14 §2.2) is `failed` with it: its
 * references keep their last values as for any failure, and its calls reject.
 */
export type Followed =
	| { readonly kind: "live"; readonly source: DeriveSource; readonly instance: unknown }
	| { readonly kind: "lacking"; readonly error: ChordError }
	| { readonly kind: "loading"; readonly last: DeriveSource | undefined; readonly instance: unknown }
	| {
			readonly kind: "failed";
			readonly error: ChordError;
			readonly last: DeriveSource | undefined;
			readonly instance: unknown;
	  };

/**
 * One retry's walk through parked objects on this host (dependency model §3.7, audit A5): the objects it reached (one
 * reached again, through a diamond, ignores it) and the hop budget a `retry` message to another host carries (none is
 * sent at 0, so a waiting ring of hosts stops).
 */
export type RetryWalk = { readonly visited: Set<ChordObject>; readonly hops: number };

/** A walk starting here: `ref.retry()`'s, with the first host's budget, or a `retry` message's, with one hop less. */
export function retryWalk(hops = RETRY_HOPS): RetryWalk {
	return { visited: new Set(), hops };
}

/** A reference's params as L1 checked them, with their identity key. */
export type CheckedParams = { readonly params: ParamsOf<Contract>; readonly key: string };

/**
 * Where a binding stands. `unbound`: waiting for its object's activation to bind it (a `self.get`); `waiting`: in the
 * host's unbound index, `place` checking it again when woken: before the publication (no `failure`: `loading`), or after
 * a check that found no fitting provider (`failed { waiting }`, `not_served` or `version`); `refused`: a broken refusal
 * (a `hostAddress` or `authorize` that threw or refused) until `ref.retry()` places it again; an ended binding keeps
 * its name, its end (`ref.state`'s `ended`), its last grant and what a read of each state member gave at the end
 * (`last`: plain values and member failures, no source, instance or batch). `dependent` is the object whose attempt
 * declared the reference with `self.get`, `undefined` for `host.get`, `host.hold` and `ctx.get`.
 */
type BindingState =
	| {
			readonly kind: "unbound";
			readonly batch: Batch;
			readonly dependent: ChordObject | undefined;
	  }
	| {
			readonly kind: "bound";
			readonly batch: Batch;
			readonly dependent: ChordObject | undefined;
			readonly target: Target;
	  }
	| {
			readonly kind: "waiting";
			readonly batch: Batch;
			readonly dependent: ChordObject | undefined;
			readonly failure: Failed | undefined;
			readonly place: () => void;
			/** Takes it out of the index (it ended). */
			readonly leave: () => void;
	  }
	| {
			readonly kind: "refused";
			readonly batch: Batch;
			readonly dependent: ChordObject | undefined;
			readonly failure: Failed;
			readonly bind: () => void;
	  }
	| {
			readonly kind: "released";
			readonly state: Ended;
			readonly last: ReadonlyMap<string, Kept>;
			/** Its object in errors, and its version's grantable members (a shared set): a given member it lacks fails so. */
			readonly label: string;
			readonly grantable: ReadonlySet<string>;
	  };

/** A binding's state before its end. */
type Unended = Exclude<BindingState, { readonly kind: "released" }>;

/** An ended binding's state. */
type Released = Extract<BindingState, { readonly kind: "released" }>;

/** What a wait for a state decides at each change. */
type Decision =
	| { readonly kind: "wait" }
	| { readonly kind: "done" }
	| { readonly kind: "failed"; readonly error: unknown };

const WAIT: Decision = { kind: "wait" };

const DONE: Decision = { kind: "done" };

/** A wait for a state: checked at every change, rejected with the reference's end. */
type Waiter = { readonly check: () => void; readonly end: (error: ChordError) => void };

/** Where a binding stands for its member reads (`Binding.#bound`): its bound object, or why none serves. */
type Bound = { readonly kind: "bound"; readonly target: Target } | Unserved;

/** What a reference tells its named queries' readers when its object has another live instance: shared, never written. */
const ANOTHER_INSTANCE: QueriesChange = { kind: "instance" };

/** A remote reference's key to whether the last state it settled in was live (`useLive`, `TuiScope.live`). */
export const WAS_LIVE = Symbol("chord.wasLive");

/** Every reference's key to its binding (`followMembers`), not enumerable: a reference's own names are its members. */
const BINDING = Symbol("chord.binding");

/** A reference as `followMembers` reaches its binding. */
type BoundReference = { readonly [BINDING]: Binding };

/** A reference of any contract, local or remote, as what every reference has (`Lifecycle`). */
type AnyReference = { readonly state: NativeWatchable<RefState>; readonly release: () => void };

/**
 * Follows more followed members of a held reference by name (ERNDL-1476): `members`, or `"all"` of its contract's,
 * from now until the returned call (once; later calls do nothing) or the reference's release, as a watch of each would,
 * but before its first values too. What a holder reads from the start it declares with the hold instead (`host.hold`'s
 * `follow`: the hold names them and, in design §7's common case, the reference is live only with them); a member
 * added so to a live reference arrives by its own fresh start, the reference staying live. The names are untyped here
 * (`C` cannot be inferred from `Reference<C>`, a conditional type): `FollowedName<C>` types them where the contract is
 * known, and a name that is no followed member of its contract throws `invalid/member`; an ended reference throws its
 * end.
 */
export function followMembers(ref: AnyReference, members: readonly string[] | "all"): () => void {
	// Every reference is made by its binding's constructor, which sets the key.
	return (ref as unknown as BoundReference)[BINDING].followMembers(members);
}

/**
 * The end of a lease whose followers `sources` are: each unfollowed once, at the first call. It reaches them weakly
 * (their binding owns them while it lives): a lease its caller keeps keeps no released reference alive, and a call
 * after the release changes nothing. Made outside the binding's methods, whose closures would share their `this`.
 */
function leaseEnd(sources: readonly ReferenceSource[]): () => void {
	let held: readonly WeakRef<ReferenceSource>[] | undefined = sources.map((source) => new WeakRef(source));
	return () => {
		const ending = held;
		held = undefined;
		// A released reference's sources ended (or were collected): an unfollow changes nothing there.
		for (const source of ending ?? NO_WEAK) source.deref()?.unfollow();
	};
}

/** No sources: a stopped lease's. */
const NO_WEAK: readonly WeakRef<ReferenceSource>[] = [];

/** No member kept: an ended reference that never had values. */
const NO_LAST: ReadonlyMap<string, Kept> = new Map();

/** No sources: a binding none of whose members was used. */
const NO_SOURCES: ReadonlyMap<string, ReferenceSource> = new Map();

/** No keys held: a binding that held none. */
const NO_KEYS: ReadonlyMap<ReferenceSource, Kept | undefined> = new Map();

/**
 * What a binding takes at its end, once, before it lets go of its target (which may then drop the members and documents
 * they read): each state member's last state (`members`, which it keeps), and what a read of each held key gave
 * (`keys`, which the keys' sources keep for the derives still reading them).
 */
type LastState = {
	readonly members: ReadonlyMap<string, Kept>;
	readonly keys: ReadonlyMap<ReferenceSource, Kept | undefined>;
};

/** Nothing to keep: a binding that never attached and used nothing. */
const NOTHING_LAST: LastState = { members: NO_LAST, keys: NO_KEYS };

/**
 * A reference's binding to its object: counted by the object as one of its references while bound, and told of each
 * change of its state. Calls run while live, park while loading (sent in order once live) and reject while failed.
 * Released, or ended with its object, it ends the watches taken through it and rejects the calls made through it.
 */
export class Binding implements Holder, UnboundRequest {
	readonly reference: Reference<Contract>;
	/** Who calls through this reference: the principal it was got as, and this host's incarnation. */
	readonly caller: Caller;
	/** The contract's name, for errors. */
	readonly #name: string;
	/** The consumer's contract (its version is the binding's) until the reference is released (it keeps none then). */
	#contract: Contract | undefined;
	/** How long a call made while loading waits: the reference's `readyTimeout`. */
	readonly #parkTimeout: number;
	#state: BindingState;
	/** The watches taken through it, ended with it; made by the first. */
	#watches: Set<Watch<JsonValue>> | undefined;
	/**
	 * Aborted when the reference ends: its calls' callers are rejected and their handlers' contexts aborted. Made by the
	 * first call and dropped at the end, so a released reference keeps no error (whose stack keeps its frames).
	 */
	#calls: AbortController | undefined;
	/** Calls made while loading; made by the first. */
	#parked: ParkedCalls | undefined;
	/**
	 * Waits for a state (getters, member watches before the first binding); each checks the state at every change.
	 * Made by the first.
	 */
	#waiters: Set<Waiter> | undefined;
	/** `ref.state`, made on first access. */
	#refState: ReferenceState | undefined;
	/** The keys its object's factory pinned with `ref.member.at(key)`: pinned once bound, released with it. */
	#ats: readonly KeyedMemberAt[] = NO_ITEMS;
	/** Its state members as consumers follow them (`ReferenceSource`), by name; each made by its first use. */
	#sources: Map<string, ReferenceSource> | undefined;
	/** The keys of its object's keyed members it holds (key watches, `at(key)` pins); made by the first. */
	#heldKeys: ReferenceKeys | undefined;
	/** The instance it attached to last: it takes last values only from that one (never one it never followed). */
	#attached: Attachable | undefined;
	/** Whether presence lists show it: every reference but a restart's readiness bindings (`unlist`). */
	#listed = true;
	/** Its events, for a contract with event members only (one slot otherwise); dropped at its end (it keeps no host). */
	#events: BindingEvents | undefined;
	/**
	 * The state members it has not seen since it joined a shared remote object, each with its replica's count of values
	 * then (decision "References share one wire hold"); one is seen once that count passes. Made at the join.
	 */
	#unseen: Map<string, number> | undefined;
	/** The failure it waited with last: waiting again for the same cause shows the same state (`wait`). */
	#waited: Failed | undefined;
	/** Whether it was seen live or denied: from then on its grantable members are there only while granted (`#exposes`). */
	#decided = false;
	/** Whether the last state it settled in was live, not failed: a UI shows it while it loads again (`WAS_LIVE`). */
	#wasLive = false;
	/**
	 * The followed members its hold declared (`declareFollows`): followed through it for its life, and in the common case
	 * (design §7) each with its first outcome before it shows live; none for most references.
	 */
	#declared: readonly string[] = NO_ITEMS;
	/**
	 * The scope (`Target.hydrationScope`) it was last found hydrated in: its members kept their outcomes there (they are
	 * followed for its life), so a state read there checks no member again.
	 */
	#hydratedIn: unknown;
	/**
	 * Its grant at its version (`to`), by its target's it was read from: made when seen live; kept through a denial and
	 * the end (its last state).
	 */
	#projection: { readonly from: ReadonlySet<string>; readonly to: ReadonlySet<string> } | undefined;
	/** Who reads its object's named queries: each told what they read changed (`followQueries`). */
	#queryFollowers: SmallSet<QueryFollower> | undefined;
	/** The instance its followers were told of last, held weakly: an ended instance is kept by nothing here. */
	#followedInstance: WeakRef<object> | undefined;

	constructor(
		contract: Contract,
		batch: Batch,
		dependent: ChordObject | undefined,
		caller: Caller,
		parkTimeout: number,
		events: HostEvents,
	) {
		this.#name = contract.name;
		this.#contract = contract;
		this.caller = caller;
		this.#parkTimeout = parkTimeout;
		this.#state = { kind: "unbound", batch, dependent };
		const reference: Record<string, unknown> = { release: () => this.release(), retry: () => this.retry() };
		Object.defineProperty(reference, "state", { get: () => this.#watchableState(), enumerable: true });
		Object.defineProperty(reference, BINDING, { value: this });
		const { members, grantable } = currentVersion(contract);
		// A grantable member is there while granted (slice 15 §1.4), the same object each time; the others always.
		const expose = (member: string, value: unknown): void => {
			if (!grantable.has(member)) reference[member] = value;
			else {
				const get = () => (this.#exposes(member) ? value : undefined);
				Object.defineProperty(reference, member, { get, enumerable: true });
			}
		};
		// Event bookkeeping only for a contract with event members: others pay nothing for events per binding.
		if (members.events.size > 0) {
			this.#events = { host: events, at: undefined, taps: undefined };
			for (const member of members.events.keys()) expose(member, new ReferenceEvents(this, member));
		}
		for (const member of members.state.keys()) expose(member, new ReferenceMember(this, member));
		for (const [member, { key }] of members.keyed) reference[member] = new ReferenceKeyed(this, member, key);
		for (const [member, queries] of members.queries) reference[member] = referenceQueries(this, member, queries);
		for (const [member, data] of members.ordered) reference[member] = new ReferenceOrdered(this, member, data);
		for (const [member, facts] of members.cached) reference[member] = new ReferenceCached(this, member, facts.keys());
		for (const [member, method] of members.methods) {
			// A method without arguments omits them; `null` is their internal and wire form.
			expose(
				member,
				takesNoArgs(method)
					? async (context: Context) => this.#call(member, null, context)
					: async (args: unknown, context: Context) => this.#call(member, args, context),
			);
		}
		if (contract.kind === "remote") {
			Object.defineProperty(reference, "granted", { get: () => this.#granted(), enumerable: true });
			Object.defineProperty(reference, WAS_LIVE, { get: () => this.#wasLive });
		}
		// Built from the contract's own member lists.
		this.reference = reference as Reference<Contract>;
	}

	/** The consumer's contract: its version is the binding's. Only an unreleased binding is asked. */
	get contract(): Contract {
		return this.#contract!;
	}

	/** The object whose attempt declared this reference, until it is released. */
	get dependent(): ChordObject | undefined {
		const state = this.#state;
		return state.kind === "released" ? undefined : state.dependent;
	}

	/** Whom it acts for (the unbound index's revocation). */
	get principal(): Principal | undefined {
		return this.caller.principal;
	}

	/** The reference's state. */
	get refState(): RefState {
		const state = this.#state;
		if (state.kind === "bound") {
			// A bound reference keeps its contract until it is released.
			const { version, fingerprint } = this.#contract!;
			const shown = state.target.stateFor(version, fingerprint);
			// Live once its members have values (ERNDL-1242: a member its version has plain that its object's version
			// has followed has its first outcome; ERNDL-1476: each followed member its hold declared has its first
			// outcome): its getters, dependents and `ref.state` wait until then.
			return shown.kind === "live" && !this.#hydrated(state.target, version) ? LOADING : shown;
		}
		if (state.kind === "waiting") return state.failure ?? LOADING;
		if (state.kind === "refused") return state.failure;
		return state.kind === "unbound" ? LOADING : state.state;
	}

	/** The object it is bound to; `undefined` while it is not bound. */
	get target(): Target | undefined {
		return this.#state.kind === "bound" ? this.#state.target : undefined;
	}

	/** The object in errors: its label once bound, else the contract's name. */
	get label(): string {
		return this.#state.kind === "bound" ? this.#state.target.label : this.#name;
	}

	/** The error of the object's last failure while none went live since, or of the check that left it unbound. */
	get lastFailure(): ChordError | undefined {
		const state = this.#state;
		if (state.kind === "refused") return state.failure.cause.error;
		if (state.kind === "waiting") return state.failure?.cause.error;
		return state.kind === "bound" ? state.target.lastFailure : undefined;
	}

	/**
	 * Binds to `target`, which counts this binding as a reference; its members and keys follow what `target` shows now
	 * (one frame from their last values), and the reference takes its state.
	 */
	bind(target: Target): void {
		const state = this.#state;
		if (state.kind === "unbound") this.#boundTo(target, state.batch, state.dependent);
	}

	/** Counted by `target` as a reference: its members and keys follow what `target` shows now, and it is told. */
	#boundTo(target: Target, batch: Batch, dependent: ChordObject | undefined): void {
		this.#state = { kind: "bound", batch, dependent, target };
		target.hold(this);
		// `hold` may release it at once (a presence derive): `retarget` sees that. A batch only when members move.
		if (this.following) batch.within(() => this.retarget(), BACKGROUND_CONTEXT);
		else this.retarget();
		this.moved();
	}

	/** Whether its members or keys were used: `retarget` moves them (in a batch). */
	get following(): boolean {
		return this.#sources !== undefined || this.#heldKeys !== undefined;
	}

	/**
	 * It joined a shared remote object that was bound already: `unseen` are the members it has not seen, with their
	 * replicas' counts of values now. Until a value arrives for one, it shows no last value of it from before the join
	 * (as on a fresh failed snapshot), whether it is read meanwhile or not. A member it holds a value of its own for (a
	 * binding that followed another object before) keeps its history.
	 */
	joined(unseen: ReadonlyMap<string, number>): void {
		for (const [member, count] of unseen) {
			const source = this.#sources?.get(member);
			if (source !== undefined && !source.unbound) continue;
			this.#unseen ??= new Map();
			this.#unseen.set(member, count);
			source?.unseen(() => this.#seen(member));
		}
	}

	/**
	 * Moves to `target` keeping everything of its own (its reference, watches, subscriptions, waiters, calls, last
	 * values, unseen members): a reference retrying alone after `too_large/part` (decision "References share one wire
	 * hold"). Its previous target let it go already; its members and keys follow `target`, and it is told.
	 */
	transfer(target: Target): void {
		const state = this.#state;
		if (state.kind === "bound") this.#boundTo(target, state.batch, state.dependent);
	}

	/**
	 * Inside a batch when `following`: its members and keys follow what its object shows now (`Target.followed`): the live instance's
	 * members (moved there, one frame each), or their last values (one `failed` call for a failure). The first time it
	 * points at nothing, every member of its version gets its last value, read or not.
	 */
	retarget(): void {
		const state = this.#state;
		if (state.kind !== "bound") return;
		const { target } = state;
		const { version } = this.contract;
		const attachable = target.attachable;
		if (this.#events !== undefined) this.#retargetEvents(this.#events, attachable);
		if (attachable !== undefined) this.#attached = attachable;
		// Detaching from an instance it attached to: every member keeps its last value (none before it ever attached).
		else if (this.#attached !== undefined) this.#keepAll();
		const attached = this.#attached;
		for (const [member, source] of this.#sources ?? []) place(source, target.followed(member, version), attached);
		// Its last values taken: it keeps no node of that instance (GC).
		if (attachable === undefined) this.#attached = undefined;
		this.#heldKeys?.follow(BACKGROUND_CONTEXT);
		this.#toldOfInstance(target.instance);
	}

	/**
	 * Tells the readers of its object's named queries of another live instance (not of none: a provider's own reads
	 * retire with its attempt, a facade's readers are told at its seal).
	 */
	#toldOfInstance(instance: unknown): void {
		const followers = this.#queryFollowers;
		if (followers === undefined || followers.size === 0) return;
		// A live instance is an object (an attempt, a remote object's binding).
		if (typeof instance !== "object" || instance === null || instance === this.#followedInstance?.deref()) return;
		this.#followedInstance = new WeakRef(instance);
		this.queriesChanged(ANOTHER_INSTANCE);
	}

	/**
	 * Tells the readers of its object's named queries what they read changed: its object has another live instance,
	 * or (a facade) some of its `queries` members moved or stopped serving (`ChordObject.queriesChanged`).
	 */
	queriesChanged(change: QueriesChange): void {
		const followers = this.#queryFollowers;
		if (followers === undefined || followers.size === 0) return;
		for (const follower of followers.snapshot()) follower.queriesChanged(change);
	}

	/**
	 * Tells `follower` of what its object's named queries read from now on (a restart's successor: the readers read
	 * that one's, slice 14 §3.2; a facade's members moving or stopping), until `unfollowQueries`.
	 */
	followQueries(follower: QueryFollower): void {
		// Most references have one reader of its named queries: no `Set` for it (184 B for as long as it reads).
		this.#queryFollowers ??= new SmallSet();
		this.#queryFollowers.add(follower);
		const instance: unknown = this.target?.instance;
		if (this.#followedInstance === undefined && typeof instance === "object" && instance !== null) {
			this.#followedInstance = new WeakRef(instance);
		}
	}

	/** Stops telling `follower`. */
	unfollowQueries(follower: QueryFollower): void {
		this.#queryFollowers?.delete(follower);
	}

	/**
	 * Its event members follow `attachable` from the host's counter value now, when it is another instance than they
	 * follow: only while it shows its object live (a failed instance's admitted commits still reach its members, never
	 * its events; decision "Events: fire-and-forget members").
	 */
	#retargetEvents(events: BindingEvents, attachable: Attachable | undefined): void {
		const instance = this.refState.kind === "live" ? attachable : undefined;
		if (instance === events.at?.instance) return;
		events.at = instance === undefined ? undefined : { instance, boundAt: events.host.counter };
		events.taps?.retarget(events.at);
	}

	/**
	 * Its object left it (slice 7b §6): its type was removed, or its provider no longer binds its version. The request
	 * waits unbound with `removal.cause` in the host's index, its members and keys keeping their last values (taken from
	 * the instance it leaves; one `failed` call), and binds again, by name, when a publication serves it: its members
	 * move to the next object's instance and its keys pin there again (one frame each); parked calls flush or reject;
	 * presence lists it again.
	 */
	removed(removal: Removal): void {
		const state = this.#state;
		if (state.kind !== "bound") return;
		const { error } = removal.cause;
		state.batch.within(() => {
			// Its last values from the instance it attached to (one refused at its binding attached to none).
			if (this.#attached !== undefined) this.#keepAll();
			for (const source of this.#sources?.values() ?? []) source.fail(error, BACKGROUND_CONTEXT);
			this.#heldKeys?.fail(error, BACKGROUND_CONTEXT);
		}, BACKGROUND_CONTEXT);
		// Its last values taken: it keeps no node of that instance (GC).
		this.#attached = undefined;
		// Unbound: no events until it binds again (then from that binding's counter value, even to the same instance).
		const events = this.#events;
		if (events !== undefined) {
			events.at = undefined;
			events.taps?.retarget(undefined);
		}
		this.#state = { kind: "unbound", batch: state.batch, dependent: state.dependent };
		removal.host.rewait(this, this.contract, removal);
	}

	/**
	 * Every state member of its version the instance it attached to was granted (its object may be live no more) gets a
	 * source, read or not, so each keeps a last value while it points at nothing (no-op for one already made): its plain
	 * members and those its hold declared (its promise, design §7 and §27: a value for its life). The grant is its own,
	 * at its version (an older consumer's names: a member removed since included), as the instance's last live binding
	 * gave it.
	 */
	#keepAll(): void {
		const version = currentVersion(this.contract);
		const { state } = grantedMembers(version, this.#projection?.to ?? NO_GRANTS);
		// A followed member keeps a value only while followed (ERNDL-1242): only one with a source can be (a declared one
		// has its source, followed for the reference's life).
		for (const member of state.keys()) if (!version.followed.has(member)) this.#memberSource(member);
	}

	/**
	 * Leaves the reference unbound in the host's unbound index (`leave` takes it out): `loading` before the publication
	 * (no `cause`), else `failed` with `cause` (`waiting`); `place` checks it again when the index wakes it.
	 */
	wait(cause: FailureCause | undefined, place: () => void, leave: () => void): void {
		const state = this.#state;
		if (state.kind !== "unbound") return;
		// Waiting again for the same cause (placed again and refused again) is no change: the same state, no frame.
		const last = this.#waited;
		const same = cause !== undefined && last !== undefined && sameCause(last.cause, cause);
		// Kept while it waits: an inert copy (it keeps nothing of an ended instance's or a plugin's code).
		const failure: Failed | undefined =
			cause === undefined || same ? last : { kind: "failed", cause: keptCause(cause), retryAt: undefined };
		this.#waited = failure;
		const { batch, dependent } = state;
		this.#state = { kind: "waiting", batch, dependent, failure, place, leave };
		// Unchanged while loading: nothing to tell.
		if (failure !== undefined) this.moved();
	}

	/** Woken by the unbound index (out of it already): checked again where it goes. */
	wake(): void {
		const state = this.#state;
		if (state.kind !== "waiting") return;
		const { batch, dependent } = state;
		this.#state = { kind: "unbound", batch, dependent };
		state.place();
	}

	/**
	 * A reference that cannot be bound (where it goes refused it): failed broken with `cause` until `ref.retry()` runs
	 * `bind` again (a route's `authorize` may admit it later).
	 */
	refuse(cause: FailureCause, bind: () => void): void {
		const state = this.#state;
		if (state.kind !== "unbound") return;
		// Kept until a retry: an inert copy (a host address's or a route's throw keeps its code).
		const failure: Failed = { kind: "failed", cause: keptCause(cause), retryAt: undefined };
		this.#state = { kind: "refused", batch: state.batch, dependent: state.dependent, failure, bind };
		this.moved();
	}

	/**
	 * The state may have changed: `ref.state`'s watches are told; live sends the parked calls in order, failed
	 * rejects them with the cause; waits for a state decide; the object whose attempt declared it re-evaluates.
	 */
	moved(): void {
		// `#hydrated` compares the scope, which keeps it right; letting go of a scope its target no longer shows (a
		// restart's old attempt, a dropped binding) keeps no such instance alive. Another holder's first outcome on the
		// same scope changes nothing.
		const bound = this.#state;
		if (bound.kind !== "bound" || bound.target.hydrationScope !== this.#hydratedIn) this.#hydratedIn = undefined;
		this.#refState?.moved();
		// Its events follow what it shows: an older version's reference goes live once its implied members have their
		// first outcome (ERNDL-1242), which no retarget tells; its taps start there, from the counter then.
		if (this.#events !== undefined && bound.kind === "bound")
			this.#retargetEvents(this.#events, bound.target.attachable);
		const state = this.refState;
		this.#settled(state);
		if (state.kind === "live") {
			this.#parked?.flush(
				(method, args, context) => this.#send(method, args, context),
				() => this.refState.kind === "live",
			);
		} else if (state.kind === "failed") {
			this.#parked?.reject(state.cause.error);
		}
		if (this.#waiters !== undefined) for (const waiter of [...this.#waiters]) waiter.check();
		this.dependent?.dependencyMoved();
	}

	/** Whether presence lists show it (§19). */
	get listed(): boolean {
		return this.#listed;
	}

	/** Keeps it out of presence lists, before it binds: a restart's readiness binding is no consumer of its own. */
	unlist(): void {
		this.#listed = false;
	}

	/** Whether its members have values now: bound to an object that shows it live and has them. */
	#hydratedNow(): boolean {
		const state = this.#state;
		return (
			state.kind === "bound" && this.#hydrated(state.target, this.contract.version) && this.refState.kind === "live"
		);
	}

	/**
	 * Whether its members have values on `target` for its `version` (`hydratedFor`): asked once per hydration scope, kept
	 * once found (a new instance or binding asks again).
	 */
	#hydrated(target: Target, version: number): boolean {
		const scope = target.hydrationScope;
		if (scope !== undefined && scope === this.#hydratedIn) return true;
		if (!target.hydratedFor(version, this.contract.fingerprint, this.#declared)) return false;
		this.#hydratedIn = scope;
		return true;
	}

	/** Resolves once `done(state)` holds, checked now and at every change; rejects at its end or `context`'s abort. */
	until(done: (state: RefState) => boolean, context: Context): Promise<void> {
		return this.#until((state) => (done(state) ? DONE : WAIT), context);
	}

	/**
	 * Calls `moved` at every change of the reference's state from now on, until the returned release or the
	 * reference's end: `until` for a wait that is never done, without its promise and its abort listener (a decision
	 * follows each of its references so, slice 14 §2.2, and ends all its follows by one listener). Not called now: its
	 * caller does that once it kept the release, which that first telling may need. `undefined` for a released
	 * reference, which tells nothing.
	 */
	followState(moved: () => void): (() => void) | undefined {
		if (this.#state.kind === "released") return undefined;
		const end = (): void => this.#forget(waiter);
		const waiter: Waiter = { check: moved, end };
		this.#waiters ??= new Set();
		this.#waiters.add(waiter);
		return end;
	}

	/**
	 * Resolves when the reference is live (its members have values: `refState`); rejects with a broken or denied
	 * failure's error (neither heals by waiting), or its end. Getters wait for it.
	 */
	live(context: Context): Promise<void> {
		return this.#until((state) => {
			if (state.kind === "live") return DONE;
			if (state.kind !== "failed") return WAIT;
			const { kind, error } = state.cause;
			return kind === "broken" || kind === "denied" ? { kind: "failed", error } : WAIT;
		}, context);
	}

	/**
	 * The state member behind `member`, as consumers follow it (`ReferenceSource`): the instance's member while its
	 * object is live, its last value while it points at nothing; reads throw the failure's error, or `not_ready` when it
	 * never had a value. An ended reference throws its end: what follows a member (a derive, a routine, a re-exposure)
	 * gets no source of it any more (its reads go through `read`).
	 */
	member(member: string): DeriveSource {
		return this.#memberSource(member);
	}

	/**
	 * What a read of state member `member` gives (`ref.member.value`): its source's value; once ended, its last state
	 * (`#lastOf`), and the end's error for a member that has none.
	 */
	read(member: string): JsonValue {
		const state = this.#state;
		if (state.kind !== "released") return this.#memberSource(member).value;
		const kept = this.#lastOf(member, state);
		if (kept === undefined) throw state.state.error;
		return readKept(kept);
	}

	/**
	 * An ended binding's last state of `member`, for its reads and for its source's end alike: what it kept; else, for a
	 * given member the last grant it saw live lacks, that member's not-granted failure (read before the end or not: a
	 * handle taken before the grant), made only when asked; none for any other (never live: no grant to lack it).
	 */
	#lastOf(member: string, state: Released): Kept | undefined {
		const kept = state.last.get(member);
		const granted = this.#projection?.to;
		if (kept !== undefined || granted === undefined || !state.grantable.has(member) || granted.has(member))
			return kept;
		// Kept: an inert copy (a kept error's frames would keep what made it, the host, alive).
		return { kind: "failed", error: keptError(notGranted(state.label, member)) };
	}

	/** The source of state member `member`, made by its first use, following what its target shows now. */
	#memberSource(member: string): ReferenceSource {
		const state = this.#state;
		// An ended reference throws its end: it makes no source (nor a map for one).
		if (state.kind === "released") throw state.state.error;
		this.#sources ??= new Map();
		let source = this.#sources.get(member);
		if (source !== undefined) return source;
		const followed = currentVersion(this.contract).followed.has(member) ? { member, reference: this } : undefined;
		source = new ReferenceSource(state.batch, this, followed);
		this.#sources.set(member, source);
		if (this.#unseen?.has(member) === true) source.unseen(() => this.#seen(member));
		// New, nothing follows it yet: placing it needs no batch.
		if (state.kind === "bound") place(source, state.target.followed(member, this.contract.version), this.#attached);
		return source;
	}

	/**
	 * Whether member `member`, unseen at its join, took a value since (its replica's count of values passed the one
	 * recorded then, also across rebinds and a private retry's copies): from then on it is seen for good.
	 */
	#seen(member: string): boolean {
		const count = this.#unseen?.get(member);
		if (count === undefined) return true;
		const generation = this.target?.generationOf(member);
		if (generation === undefined || generation <= count) return false;
		this.#unseen!.delete(member);
		return true;
	}

	/** Followed member `member` is followed through it now, or no longer: its object is told (a remote one asks for it). */
	memberFollowed(member: string, followed: boolean): void {
		const state = this.#state;
		if (state.kind === "bound") state.target.memberFollowed(member, followed);
	}

	/**
	 * A lease on followed members by name (`followMembers`): each one's source gets the lease as a follower until the
	 * returned call (once). A watch waits for the reference's first values before it follows; this follows at once.
	 */
	followMembers(members: readonly string[] | "all"): () => void {
		const state = this.#state;
		if (state.kind === "released") throw state.state.error;
		const sources = this.#followedNames(members).map((name) => this.#memberSource(name));
		for (const source of sources) source.follow();
		return leaseEnd(sources);
	}

	/**
	 * Declares the followed members its hold names (`host.hold`'s `follow`), before it is placed: each followed through
	 * it for its life, as a lease would (`followedMembers` then names them, so the hold carries them and its object
	 * counts them), its source ending with it; in the common case of design §7 (it binds the live instance at the
	 * object's own version and fingerprint) each has its first outcome before it shows live (`refState`, its target's
	 * `hydratedFor`). A name that is no followed member of its contract throws `invalid/member` (nothing declared).
	 */
	declareFollows(members: readonly string[] | "all"): void {
		const names = this.#followedNames(members);
		for (const name of names) this.#memberSource(name).follow();
		this.#declared = names;
	}

	/**
	 * `members` by name, every one a followed member of its contract (`invalid/member` otherwise), as a list of its own:
	 * the caller may reuse or change its array afterwards.
	 */
	#followedNames(members: readonly string[] | "all"): readonly string[] {
		const { followed } = currentVersion(this.contract);
		const names = members === "all" ? [...followed] : [...members];
		// Declaration policy the types check where the contract is known: an untyped caller's name is refused.
		for (const name of names) {
			if (!followed.has(name)) throw invalid("member", `${this.#name}: ${name} is no followed member`);
		}
		return names;
	}

	/** The followed members followed through it now, each once (its object counts them while it holds it). */
	followedMembers(): readonly string[] {
		const sources = this.#sources;
		const { followed } = currentVersion(this.contract);
		if (sources === undefined || followed.size === 0) return NO_ITEMS;
		let members: readonly string[] = NO_ITEMS;
		for (const member of followed) {
			if ((sources.get(member)?.followers ?? 0) > 0) members = appended(members, member);
		}
		return members;
	}

	/** What a read of a member that never had a value throws: `released`, the failure's error, or `not_ready`. */
	none(): ChordError {
		try {
			this.#target();
		} catch (error) {
			return error as ChordError;
		}
		return new ChordError({ code: "not_ready", message: `${this.label}: not live yet` });
	}

	/**
	 * Subscribes `listener` to event member `member` at once, bound or not: it gets what this reference receives while
	 * it is bound to an instance that has the member (granted it). Rejects `released` once released, and an aborted
	 * `context`'s reason.
	 */
	subscribeEvents(member: string, listener: EventListener, context: Context): Promise<EventSubscription> {
		const state = this.#state;
		if (state.kind === "released") return Promise.reject(state.state.error);
		const taps = this.#taps();
		return subscribe(
			// Its contract has event members (`member` is one) and it is not released: it has its events.
			this.#events!.host,
			listener,
			context,
			(subscription) => taps.subscribe(member, subscription),
			(subscription) => this.#events?.taps?.unsubscribe(member, subscription),
		);
	}

	/**
	 * Feeds `node` (an object's member re-exposing event member `member`) what this reference receives, until
	 * `unforwardEvents`; nothing for a released reference.
	 */
	forwardEvents(member: string, node: EventNode): void {
		if (this.#state.kind !== "released") this.#taps().forward(member, node);
	}

	/** Stops feeding `node`. */
	unforwardEvents(member: string, node: EventNode): void {
		this.#events?.taps?.unforward(member, node);
	}

	/** Its event taps, made by the first use at its version, tapped on the instance it points at. */
	#taps(): ReferenceEventTaps {
		// Asked only for an event member of its contract, while it is not released: it has its events.
		const events = this.#events!;
		events.taps ??= new ReferenceEventTaps(this.contract.version, events.at);
		return events.taps;
	}

	/** The keyed member `member`'s slot (slice 6a §12), as `member` resolves a state member. */
	keyedSlot(member: string): KeyedSlot {
		return this.#target().keyedMember(member);
	}

	/**
	 * Where the named query `name` of `queries` member `member` stands (`ResolvedQuery`): its object's, while bound and
	 * not failed; else this reference's own state says it: loading before its binding, failed with its cause.
	 */
	resolveQuery(member: string, name: string): ResolvedQuery {
		const bound = this.#bound();
		return bound.kind === "bound" ? bound.target.resolveQuery(member, name, this.contract) : bound;
	}

	/** Where ordered member `member` stands (`ResolvedOrdered`), as `resolveQuery` resolves a named query. */
	resolveOrdered(member: string): ResolvedOrdered {
		const bound = this.#bound();
		return bound.kind === "bound" ? bound.target.resolveOrdered(member, this.contract) : bound;
	}

	/** Where `cached` member `member` stands (`ResolvedCached`), as `resolveQuery` resolves a named query. */
	resolveCached(member: string): ResolvedCached {
		const bound = this.#bound();
		return bound.kind === "bound" ? bound.target.resolveCached(member, this.contract) : bound;
	}

	/** How this reference reads keyed member `member`'s documents (`Target.keyedMapping`), as `keyedSlot` resolves. */
	keyedMapping(member: string): ((current: JsonValue) => JsonValue) | undefined {
		return this.#target().keyedMapping(member, this.contract.version);
	}

	/**
	 * Holds `key` of keyed member `member` (a key watch, a factory's `at(key)`, an object re-exposing this member): its
	 * source, pinned on the live instance and following its object's instances (`ReferenceKeys`); `release` once.
	 */
	pinKey(member: string, key: string, context: Context): Promise<PinnedKey> {
		const state = this.#state;
		if (state.kind === "released") return Promise.reject(state.state.error);
		this.#heldKeys ??= new ReferenceKeys({
			batch: state.batch,
			version: this.contract.version,
			target: () => this.target,
			none: () => this.none(),
		});
		return this.#heldKeys.hold(member, key, context);
	}

	/** The bound object unless it failed: throws `released`, the failure's error, `not_ready` before the binding. */
	#target(): Target {
		const bound = this.#bound();
		if (bound.kind === "bound") return bound.target;
		throw bound.error;
	}

	/**
	 * The bound object unless it failed, by its state: `loading` before the binding (unbound, or waiting with no
	 * failure yet), `failed` with the error of its failure or release.
	 */
	#bound(): Bound {
		const state = this.#state;
		switch (state.kind) {
			case "bound": {
				const current = this.refState;
				// Its own state, no copy (the binding's state carries its target).
				return current.kind === "failed" ? { kind: "failed", error: current.cause.error } : state;
			}
			case "unbound":
				return { kind: "loading", error: this.#notLiveYet() };
			case "waiting":
				if (state.failure === undefined) return { kind: "loading", error: this.#notLiveYet() };
				return { kind: "failed", error: state.failure.cause.error };
			case "refused":
				return { kind: "failed", error: state.failure.cause.error };
			case "released":
				return { kind: "failed", error: state.state.error };
		}
	}

	#notLiveYet(): ChordError {
		return new ChordError({ code: "not_ready", message: `${this.#name}: not live yet` });
	}

	/**
	 * A watch of `member` that ends when this reference is released, through its member (`ReferenceSource`): opened at
	 * once once it has a value (its last one while its object is not live, frames again when it is); before its first
	 * value it waits for its object's (`firstValues`: through failures, until the reference ends or `context` aborts),
	 * then for the member's own (`openWhenValued`: a followed member's first run, a member failed or not granted before
	 * it had a value, waited through until the reference ends or `context` aborts).
	 */
	async watch(member: string, context: Context): Promise<Watch<JsonValue>> {
		const state = this.#state;
		// A watch acquires: an ended reference's last state is read, never followed.
		if (state.kind === "released") throw state.state.error;
		// Checked here too: a constant's own watch has no batch to check.
		state.batch.assertOutside("watch");
		const source = this.#memberSource(member);
		// Never had a value: it waits for its object's, as before the first binding.
		if (source.unbound) await this.firstValues(context);
		// A followed member has a value once followed (ERNDL-1242), a member failed before its first value once it
		// recovers (ERNDL-1797): it waits for it.
		if (!startable(source))
			return this.follow(await openWhenValued(source, () => source.openWatch(context), context));
		return this.follow(source.openWatch(context));
	}

	/**
	 * Resolves once its object's members have values (its first binding, for a watch on a reference that never had any);
	 * rejects only when the reference ends (released, revoked, its host closed) or `context` aborts: a failure is waited
	 * through (Opus G3).
	 */
	async firstValues(context: Context): Promise<void> {
		if (this.#hydratedNow()) return;
		await this.#until((state) => (state.kind === "live" ? DONE : WAIT), context);
	}

	/** Resolves once the object's members have values; rejects when the reference fails or is released first. */
	async hydrated(context: Context): Promise<void> {
		if (this.#hydratedNow()) return;
		await this.#until((state) => {
			if (state.kind === "live") return DONE;
			if (state.kind === "failed") return { kind: "failed", error: state.cause.error };
			return WAIT;
		}, context);
	}

	/**
	 * Ends `watch` when this reference is released; returns it. A watch opened while the reference was released (an
	 * async keyed watch racing `release`) is ended at once, its pin with it, and the caller gets `released`.
	 */
	follow<W extends Watch<JsonValue>>(watch: W): W {
		if (this.#state.kind === "released") {
			watch.end({ kind: "ended" });
			throw this.#state.state.error;
		}
		this.#watches ??= new Set();
		const watches = this.#watches;
		watches.add(watch);
		void watch.closed.then(() => watches.delete(watch));
		return watch;
	}

	/**
	 * `ref.member.at(key)`: only while its object's factory runs (the reference not yet bound); pinned once bound
	 * (`pinKeys`), released with the reference.
	 */
	at(member: string, key: string): KeyedMemberAt {
		if (this.#state.kind !== "unbound" || this.#state.dependent === undefined) {
			throw new Error(`${this.#name}: ${member}.at(key) is valid only in the factory`);
		}
		const at = new KeyedMemberAt(this, member, key);
		this.#ats = appended(this.#ats, at);
		return at;
	}

	/** Whether its object's factory pinned keys on it (`at(key)`). */
	get pinsKeys(): boolean {
		return this.#ats.length > 0;
	}

	/**
	 * Pins the keys of `at(key)` on the live object's keyed members and loads those not in memory, before the
	 * dependent goes live (slice 6a §12); `undefined` when there are none. A failed load rejects.
	 */
	pinKeys(context: Context): Promise<void> | undefined {
		if (this.#ats.length === 0) return undefined;
		return (async () => {
			for (const at of this.#ats) await at.pin(this, context);
		})();
	}

	/**
	 * `ref.retry()`, as a step of `walk` (a new one for `ref.retry()`, passed on through parked objects): the object is
	 * asked for an attempt now (ignored unless failed; a parked one passes it on); a refused reference is placed again;
	 * one waiting in the index is left as it is (an event wakes it).
	 */
	retry(walk: RetryWalk = retryWalk()): void {
		const state = this.#state;
		if (state.kind === "bound") {
			state.target.retry(walk, this);
			return;
		}
		if (state.kind !== "refused") return;
		this.#state = { kind: "unbound", batch: state.batch, dependent: state.dependent };
		this.moved();
		state.bind();
	}

	/** Releases the reference (idempotent); the object may end when it was its last. */
	release(): void {
		const state = this.#state;
		if (state.kind === "released") return;
		state.batch.assertOutside("release");
		this.#letGo(state, this.#released());
	}

	/**
	 * Its wake by a reload's publication threw (a fault in Chord), maybe after it bound: it lets go of its target and
	 * ends with `error`, as a release does with its own error.
	 */
	wakeFailed(error: ChordError): void {
		const state = this.#state;
		if (state.kind === "released") return;
		this.#letGo(state, error);
	}

	/** Lets go of its target (if bound) and ends with `error`. */
	#letGo(state: Unended, error: ChordError): void {
		// Taken before it lets go: a local object may end at once, a remote one drop its replicas.
		const last = this.#lastState(state);
		// First: an object over a link rejects the calls itself and sends no cancel for them.
		if (state.kind === "bound") state.target.unhold(this);
		this.#end(state, error, last);
	}

	/**
	 * Ends the reference (once) without releasing it from its object (it ended, which tells it before it lets go of
	 * its instance): it keeps its last state (`#lastState`), watches end, calls (running and parked) reject with
	 * `error`, `ref.state` is `ended` with it; the object whose attempt declared it checks again.
	 */
	end(error: ChordError): void {
		const state = this.#state;
		if (state.kind === "released") return;
		this.#end(state, error, this.#lastState(state));
	}

	/**
	 * What it keeps at its end (`LastState`), taken once, before it lets go of its target. Each state member its last
	 * grant gives at its version, read before or not (as a detach keeps them, design §7): a member with a source what
	 * that source reads; another the member of what its target shows, from the instance it attached to only (never one
	 * it never followed); a followed member with no source of its own, none (nothing follows it through this reference).
	 * A member outside that grant keeps nothing (no value of an earlier grant is handed out): `read` answers its
	 * not-granted failure. Each value as its member has it (a pointer, no copy; a derive computes only when
	 * dirty). Nothing for a reference that never attached and made no source.
	 */
	#lastState(state: Unended): LastState {
		const sources = this.#sources;
		const keys = this.#heldKeys;
		const attached = this.#attached;
		if (sources === undefined && keys === undefined && attached === undefined) return NOTHING_LAST;
		const contract = this.contract;
		const version = currentVersion(contract);
		const target = state.kind === "bound" ? state.target : undefined;
		let members: Map<string, Kept> | undefined;
		for (const member of grantedMembers(version, this.#projection?.to ?? NO_GRANTS).state.keys()) {
			const source = sources?.get(member);
			let kept: Kept | undefined;
			if (source !== undefined) kept = source.kept;
			else if (target !== undefined && !version.followed.has(member)) {
				kept = keptFrom(target.followed(member, contract.version), attached);
			}
			if (kept === undefined) continue;
			members ??= new Map();
			members.set(member, kept);
		}
		return { members: members ?? NO_LAST, keys: keys?.lastValues() ?? NO_KEYS };
	}

	/** Ends it from `previous`, its state until now, with `error`, keeping `last` (see `end`). */
	#end(previous: Unended, error: ChordError, last: LastState): void {
		// Its callers and its sources get the error now (its stack made text); `ref.state` keeps an inert copy.
		handedOut(error);
		const ended: Ended = { kind: "ended", error: keptError(error) };
		const { label } = this;
		const { grantable } = currentVersion(this.contract);
		const released: Released = { kind: "released", state: ended, last: last.members, label, grantable };
		this.#state = released;
		this.#contract = undefined;
		if (previous.kind === "waiting") previous.leave();
		// Its subscriptions end and its event members untap (taken out first: a stopping subscription finds none).
		const eventTaps = this.#events?.taps;
		this.#events = undefined;
		eventTaps?.end();
		// Its members' and keys' watches end, derives over them are marked; their instance subscriptions go.
		const sources = this.#sources;
		const keys = this.#heldKeys;
		this.#sources = undefined;
		this.#heldKeys = undefined;
		this.#attached = undefined;
		this.#unseen = undefined;
		this.#hydratedIn = undefined;
		if (sources !== undefined || keys !== undefined) {
			const end = (): void => {
				// Each with what a read gave before it let go, not read again (its target may have dropped the member).
				for (const [member, source] of sources ?? NO_SOURCES) source.end(error, this.#lastOf(member, released));
				keys?.end(error, last.keys);
			};
			// A batch only when something still follows them (an ending object's derives detached already).
			const used = keys !== undefined || [...(sources?.values() ?? [])].some((source) => source.inUse);
			if (used) previous.batch.within(end, BACKGROUND_CONTEXT);
			else end();
		}
		// After its keys ended with what they read before it let go: a pin released here is no key's last holder any more,
		// so nothing reads a key again (an older version's mapping is gone with the release).
		for (const at of this.#ats) at.release(last.keys);
		this.#calls?.abort(error);
		this.#calls = undefined;
		this.#parked?.reject(error);
		this.#parked = undefined;
		if (this.#watches !== undefined) for (const watch of this.#watches) watch.end({ kind: "ended" });
		this.#refState?.released(ended);
		// Each removes itself; promise reactions run later.
		if (this.#waiters !== undefined) for (const waiter of this.#waiters) waiter.end(error);
		// An ended dependency breaks a parked dependent (it cannot come back).
		previous.dependent?.dependencyMoved();
	}

	#call(method: string, args: unknown, context: Context): Promise<unknown> {
		const state = this.refState;
		switch (state.kind) {
			case "live":
				// Calls queued before it went live are still being sent: a new one never overtakes them.
				if (this.#parked?.waiting) return this.#parked.park(method, args, context);
				return this.#send(method, args, context);
			case "loading":
				this.#parked ??= new ParkedCalls(this.#parkTimeout, this.label);
				return this.#parked.park(method, args, context);
			case "failed":
				throw state.cause.error;
			case "ended":
				throw state.error;
		}
	}

	/** Calls the live object; the call is aborted when the reference ends. */
	#send(method: string, args: unknown, context: Context): Promise<unknown> {
		// Only a bound reference is live.
		const { target } = this.#state as Extract<BindingState, { readonly kind: "bound" }>;
		this.#calls ??= new AbortController();
		const linked = withLinkedAbortSignal(this.#calls.signal, context);
		return target.call(method, args, this, linked.context).finally(linked.release);
	}

	/**
	 * Settles once `decide` does for the reference's state, checked now and at every change; rejects when the reference
	 * ends (with its error, `released` when it is released already) or `context` aborts.
	 */
	#until(decide: (state: RefState) => Decision, context: Context): Promise<void> {
		if (this.#state.kind === "released") return Promise.reject(this.#state.state.error);
		const { promise, resolve, reject } = Promise.withResolvers<void>();
		const signal = context.abortSignal;
		const settle = (done: () => void): void => {
			this.#forget(waiter);
			signal?.removeEventListener("abort", abort);
			done();
		};
		const waiter: Waiter = {
			check: () => {
				const decision = decide(this.refState);
				if (decision.kind === "done") settle(resolve);
				else if (decision.kind === "failed") settle(() => reject(decision.error));
			},
			end: (error) => settle(() => reject(error)),
		};
		const abort = (): void => settle(() => reject(signal?.reason));
		this.#waiters ??= new Set();
		this.#waiters.add(waiter);
		signal?.addEventListener("abort", abort, { once: true });
		if (signal?.aborted) abort();
		else waiter.check();
		return promise;
	}

	/** `waiter` waits no more; the set goes with its last one (a getter's wait is over once its reference is live). */
	#forget(waiter: Waiter): void {
		const waiters = this.#waiters;
		if (waiters === undefined) return;
		waiters.delete(waiter);
		if (waiters.size === 0) this.#waiters = undefined;
	}

	#watchableState(): ReferenceState {
		if (this.#refState !== undefined) return this.#refState;
		const state = this.#state;
		// A released reference's state never changes: it is made ended, keeping no batch.
		if (state.kind === "released") {
			const made = new ReferenceState(() => this.refState, undefined);
			made.released(state.state);
			this.#refState = made;
			return made;
		}
		this.#refState = new ReferenceState(() => this.refState, state.batch);
		return this.#refState;
	}

	/**
	 * Whether grantable member `member` is there: granted, once it was live or denied; every one before, so a factory
	 * wires a dependency that has not bound yet (slice 15 §1.4: `forbidden` once it binds without the grant).
	 */
	#exposes(member: string): boolean {
		const granted = this.#granted();
		return this.#decided ? granted.has(member) : true;
	}

	/**
	 * Its grant, read through: a rebind changes it in its batch, before `moved`; none before it; the last one it saw
	 * live while it loads, fails, is denied and once ended (its last state).
	 */
	#granted(): ReadonlySet<string> {
		if (this.#state.kind === "bound") this.#settled(this.refState);
		return this.#projection?.to ?? NO_GRANTS;
	}

	/**
	 * Takes what `state` says: live, its target's grant at its version; failed, it is live no more (denied: decided,
	 * keeping its last grant).
	 */
	#settled(state: RefState): void {
		if (state.kind === "failed") {
			this.#wasLive = false;
			if (state.cause.kind === "denied") this.#decided = true;
		}
		if (state.kind !== "live") return;
		// At its own version (an older consumer has its version's names), read again only when its target's set changed.
		const target = this.#state.kind === "bound" ? this.#state.target : undefined;
		const granted = target?.granted ?? NO_GRANTS;
		if (this.#projection?.from !== granted) {
			const to = target === undefined ? NO_GRANTS : target.grantedFor(this.contract.version);
			this.#projection = { from: granted, to };
		}
		this.#wasLive = this.#decided = true;
	}

	/** The error of this reference's release by its holder (`released`, no reason). */
	#released(): ChordError {
		return stackless({ code: "released", message: `${this.#name}: released` });
	}
}

/** A state member of a reference: the provider's member, followed through this reference. */
class ReferenceMember {
	readonly #binding: Binding;
	readonly #member: string;

	constructor(binding: Binding, member: string) {
		this.#binding = binding;
		this.#member = member;
	}

	get value(): JsonValue {
		return this.#binding.read(this.#member);
	}

	watch(context: Context): Promise<Watch<JsonValue>> {
		return this.#binding.watch(this.#member, context);
	}

	/** The provider's member: a source or a constant. */
	get source(): DeriveSource {
		return this.#binding.member(this.#member);
	}
}

/**
 * A keyed member of a reference (slice 6a §12): reads by key behave as calls (they wait while loading). A host-keyed
 * one takes addresses of its kind (checked: a trust boundary for JavaScript callers) and reads the provider's slot by
 * their canonical keys.
 */
class ReferenceKeyed {
	readonly #binding: Binding;
	readonly #member: string;
	/** The host kind the member's keys are addresses of; `undefined` for string keys. */
	readonly kind: (KindShape & { readonly kind: string }) | undefined;

	constructor(binding: Binding, member: string, kind: (KindShape & { readonly kind: string }) | undefined) {
		this.#binding = binding;
		this.#member = member;
		this.kind = kind;
	}

	/** The provider slot's key of a key the consumer gave: an address's canonical key, or the string itself. */
	#key(key: unknown): string {
		const kind = this.kind;
		// A string-keyed member's keys are strings (its type).
		if (kind === undefined) return key as string;
		const stored = keyOfAddress(kind, key);
		if (stored === undefined) throw invalid("args", `${this.#member}: expected an address of ${kind.kind}`);
		return storedText(stored, `${this.#member}: key`);
	}

	/** The provider's slot: the ultimate provider's, through re-exposures (rule 22). */
	get slot(): KeyedSlot {
		return this.#binding.keyedSlot(this.#member);
	}

	/** This member as another object re-exposing it has it: its keys held through this reference. */
	get keyed(): KeyedBinding {
		return { kind: "reexposed", binding: this.#binding, member: this.#member, key: this.kind?.kind };
	}

	async get(raw: unknown, context: Context): Promise<JsonValue | undefined> {
		const key = this.#key(raw);
		await this.#binding.hydrated(context);
		const slot = this.slot;
		const map = this.#binding.keyedMapping(this.#member);
		const value = await slot.get(key, ownAccess(slot), context);
		return map === undefined || value === undefined ? value : map(value);
	}

	/**
	 * A watch of the document at `key` across the object's attempts (it holds the key through the object), `undefined`
	 * when absent; it ends with this reference.
	 */
	async watch(raw: unknown, context: Context): Promise<Watch<JsonValue> | undefined> {
		const key = this.#key(raw);
		await this.#binding.firstValues(context);
		const slot = this.slot;
		if ((await slot.get(key, ownAccess(slot), context)) === undefined) return undefined;
		// Mapped to its version when older (slice 7b §7), across its object's instances (`ReferenceKeys`).
		const held = await this.#binding.pinKey(this.#member, key, context);
		// Retired between the read and now: absent.
		if (slot.current(slot.key(key)) === undefined) {
			held.release();
			return undefined;
		}
		let watch: Watch<JsonValue>;
		try {
			watch = held.source.openWatch(context);
		} catch (error) {
			held.release();
			throw error;
		}
		void watch.closed.then(held.release);
		return this.#binding.follow(watch);
	}

	at(key: unknown): Watchable<JsonValue> {
		// The pinned key's values are the member's documents.
		return this.#binding.at(this.#member, this.#key(key)) as unknown as Watchable<JsonValue>;
	}
}

/** A consumer reads its provider's keyed documents as the provider's own code may: current version, own token. */
function ownAccess(slot: KeyedSlot): { readonly token: SealToken; readonly version: number } {
	return { token: slot.owner.own, version: slot.definition.current.version };
}

/**
 * Where a `ref.member.at(key)` stands: not held yet, held on the object's keyed member, or released for good with what
 * a read gave then (`kept`: none when it never had a value).
 */
type AtState =
	| { readonly kind: "unpinned" }
	| { readonly kind: "pinned"; readonly source: DeriveSource; readonly release: () => void }
	| { readonly kind: "released"; readonly kept: Kept | undefined };

/** Never pinned: released with nothing kept. */
const AT_RELEASED: AtState = { kind: "released", kept: undefined };

/**
 * `ref.member.at(key)`: the key's source across the object's attempts once the reference is bound and the key held
 * (`pin`), until the reference ends (`release`, exactly once): then it keeps the key's last state as a plain value and
 * drops the source (a retained reference keeps no provider).
 */
class KeyedMemberAt {
	readonly #binding: Binding;
	readonly member: string;
	readonly key: string;
	#state: AtState = { kind: "unpinned" };

	constructor(binding: Binding, member: string, key: string) {
		this.#binding = binding;
		this.member = member;
		this.key = key;
	}

	/** The key's source; `not_ready` before it is held, `released` after. */
	get source(): DeriveSource {
		const state = this.#state;
		if (state.kind === "pinned") return state.source;
		if (state.kind === "released") throw this.#releasedError();
		throw new ChordError({ code: "not_ready", message: `${this.member}.at(${this.key}): not loaded yet` });
	}

	#releasedError(): ChordError {
		return new ChordError({ code: "released", message: `${this.member}.at(${this.key}): released` });
	}

	/** The key's value; once released its last state (`released` when it had none). */
	get value(): JsonValue {
		const state = this.#state;
		if (state.kind !== "released") return this.source.value;
		if (state.kept === undefined) throw this.#releasedError();
		return readKept(state.kept);
	}

	async watch(context: Context): Promise<Watch<JsonValue>> {
		return this.#binding.follow(this.source.openWatch(context));
	}

	/**
	 * Holds the key through `binding` (once), loaded, mapped to an older binding's version (slice 7b §7); nothing once
	 * released (a hold that lands then is released).
	 */
	async pin(binding: Binding, context: Context): Promise<void> {
		if (this.#state.kind !== "unpinned") return;
		const held = await binding.pinKey(this.member, this.key, context);
		if (this.#state.kind !== "unpinned") {
			held.release();
			return;
		}
		this.#state = { kind: "pinned", source: held.source, release: held.release };
	}

	/**
	 * Keeps what a read of its key gave when its reference let go (`keys`: its reference's held keys, by source), then
	 * releases the pin and drops the source (once).
	 */
	release(keys: ReadonlyMap<DeriveSource, Kept | undefined>): void {
		const state = this.#state;
		if (state.kind !== "pinned") {
			this.#state = AT_RELEASED;
			return;
		}
		this.#state = { kind: "released", kept: keys.get(state.source) };
		state.release();
	}
}

/**
 * What a keyed member's value is (slice 6a §12): a keyed document handle's slot, or a reference's keyed member
 * (re-exposed); `undefined` for anything else.
 */
export function resolveKeyed(value: unknown): KeyedBinding | undefined {
	if (value instanceof Keyed) return { kind: "own", slot: value.slot };
	if (value instanceof ReferenceKeyed) return value.keyed;
	return undefined;
}

/**
 * The watchable Chord follows behind a state member or a derive source (Q14): a source or a constant itself, a
 * singleton handle's slot, a reference member's provider member, a keyed member's pinned key (a key source itself for
 * `handle.at(key)`); `undefined` for anything else, a native watchable included.
 */
export function resolveWatchable(value: unknown): DeriveSource | undefined {
	if (value instanceof Singleton) return value.slot;
	if (value instanceof ReferenceMember) return value.source;
	if (value instanceof KeyedMemberAt) return value.source;
	if (value instanceof Source || value instanceof Constant) return value;
	return undefined;
}

/**
 * Points `source` at what its reference follows now (`Followed`), inside a batch; a new one takes its last value from
 * the instance that stopped, only when its reference was attached to that one (`attached`).
 */
function place(source: ReferenceSource, followed: Followed, attached: unknown): void {
	switch (followed.kind) {
		case "live":
			source.bind(followed.source);
			return;
		case "lacking":
			source.vanish(followed.error, BACKGROUND_CONTEXT);
			return;
		case "loading":
			if (source.unbound && followed.last !== undefined && followed.instance === attached)
				source.bind(followed.last);
			source.hold();
			return;
		case "failed":
			if (source.unbound && followed.last !== undefined && followed.instance === attached)
				source.bind(followed.last);
			source.fail(followed.error, BACKGROUND_CONTEXT);
			return;
	}
}

/**
 * What a read of a member without a source of its own gives at its reference's end, from what its target shows
 * (`Followed`): the live member's; while it points at nothing, the member of the instance it attached to (`attached`)
 * only; a member the live instance lacks keeps its error.
 */
function keptFrom(followed: Followed, attached: unknown): Kept | undefined {
	switch (followed.kind) {
		case "live":
			return keptOf(followed.source);
		case "lacking":
			return { kind: "failed", error: keptError(followed.error) };
		case "loading":
		case "failed":
			return followed.last !== undefined && followed.instance === attached ? keptOf(followed.last) : undefined;
	}
}
