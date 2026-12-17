// An object held over a link (§7): what the remote references of this host with one sharing key are bound to, across
// the links of its path (the parent, or a route address); one hold for all of them (decision "References share one wire
// hold"). Its state, the replicas of the members its last binding was granted (kept while its link is down, failed or
// denied: its references' last values), the nodes its events arrive at (decision "Events: fire-and-forget members"),
// its bindings (each reference's own release, calls and seen members), its hold on the path's current link and calls
// through it: its hold in a `chord.hold` span until bound (shared work: a root on the host's adapter), each call in a
// `chord.call` span, their carriers on the wire (slice 9).

import type { TelemetryCarrier, TelemetryContext, TelemetrySpan } from "@earendil-works/pi-telemetry";
import { BACKGROUND_CONTEXT, type Context, withTelemetry } from "../context/index.ts";
import type { Contract } from "../contracts/index.ts";
import {
	currentVersion,
	grantedMembers,
	type MemberNames,
	type MethodData,
	memberOrder,
	NO_GRANTS,
	sortedState,
	type VersionData,
} from "../contracts/internal.ts";
import { ChordError, type FailureCause, isChordError } from "../data/index.ts";
import { asChordError, invalid, keptError, stackless } from "../data/internal.ts";
import type { Op } from "../delta/index.ts";
import {
	type AnyHost,
	type Attachable,
	type Binding,
	type Caller,
	type CheckedParams,
	type ChordObject,
	EventNode,
	type Followed,
	LIVE,
	LOADING,
	type PinnedKey,
	type RefState,
	type RetryWalk,
	revoked,
	type Target,
} from "../host/internal.ts";
import { lacking } from "../host/members.ts";
import type { JsonValue } from "../json.ts";
import {
	type BoundEntry,
	errorFromWire,
	type FollowSet,
	jsonPart,
	type Message,
	type Part,
	parsePart,
	type StateEntry,
	type WireAddress,
} from "../link/internal.ts";
import { NO_ITEMS } from "../lists.ts";
import { type DeriveSource, FirstOutcomes } from "../state/internal.ts";
import { capped, carrierOf, chordSpans, ended, OpenSpan, parentOf, spanFailed, untraced } from "../telemetry.ts";
import { Bindings } from "./bindings.ts";
import type { ConsumerSide } from "./consumer.ts";
import type { HoldRequest } from "./hold.ts";
import type { HostLink } from "./host-link.ts";
import type { Path } from "./path.ts";
import { type MemberSnapshot, NO_SNAPSHOT, Replica } from "./replica.ts";

/**
 * The last binding: what it was granted, its methods, their names (the wire's indexes), a replica per member, and a
 * node per event member, at which the events arriving for this binding go out (a new binding has new nodes, so its
 * reference's subscriptions move there from its counter value: nothing of an earlier binding reaches them).
 */
type Bound = {
	readonly granted: ReadonlySet<string>;
	readonly methods: ReadonlyMap<string, MethodData>;
	readonly names: MemberNames;
	readonly replicas: ReadonlyMap<string, Replica>;
	/** Event member `member`'s node (its reference binds at its own version: the provider mapped what arrives). */
	eventNode(member: string): EventNode | undefined;
};

/**
 * The event nodes of a new binding with event members `members` (new nodes: nothing of an earlier binding reaches its
 * reference's subscriptions); one shared lookup without nodes for a binding without event members.
 */
function eventNodes(members: readonly string[]): (member: string) => EventNode | undefined {
	if (members.length === 0) return NO_EVENT_NODES;
	const nodes = new Map(members.map((member) => [member, new EventNode()]));
	return (member) => nodes.get(member);
}

const NO_EVENT_NODES = (): undefined => undefined;

/** Up to this many members a state entry scans for a member listed twice; more keep a set (the measured crossover). */
const SCANNED = 32;

/** Whether two ascending lists of indexes are the same. */
function sameIndexes(a: readonly number[], b: readonly number[]): boolean {
	if (a.length !== b.length) return false;
	// A loop, no closure: every hold asks it, most with two empty sets.
	for (let at = 0; at < a.length; at++) if (a[at] !== b[at]) return false;
	return true;
}

/**
 * What a remote object's references follow (ERNDL-1242): how many follow each followed member now, by name (only
 * members some reference follows have an entry); the followed members its provider was last told it follows (`hold.
 * follows`, `follow`), as indexes, ascending, and that set's number (one more per set, 0 before the first); per
 * followed member it was told, the number of the set that started it (the fence, design §22: a fresh start or a
 * `bound` snapshot of the member made for an older set is not its); and whether a `follow` is queued (a microtask
 * after the first change). One field per remote object, made by its first follow.
 */
type ConsumerFollows = {
	readonly counts: Map<string, number>;
	told: readonly number[];
	n: number;
	readonly startedAt: Map<string, number>;
	telling: boolean;
};

/** A state entry's fresh starts by member index, with their follow sets' numbers; `undefined` for an entry with none. */
export type FreshIndex = ReadonlyMap<number, number> | undefined;

/**
 * Indexes `entry`'s fresh starts once (ERNDL-1242), so a wide entry costs O(members), not O(members × fresh starts);
 * an entry without any (the usual one) allocates nothing. A member started twice in one entry is a protocol error.
 */
export function freshIndex(entry: StateEntry): FreshIndex {
	const { fresh } = entry;
	if (fresh.length === 0) return undefined;
	const index = new Map<number, number>();
	for (const { member, n } of fresh) {
		if (index.has(member)) throw new Error(`hold ${entry.hold}: member ${member} fresh twice in one state`);
		index.set(member, n);
	}
	return index;
}

/** The replica of state member `index` of binding `bound`; throws on one outside it (a protocol error of hold `id`). */
function replicaAt(bound: Bound, id: number, index: number): Replica {
	const name = bound.names.state[index];
	const found = name === undefined ? undefined : bound.replicas.get(name);
	if (found === undefined) throw new Error(`hold ${id}: no state member ${index}`);
	return found;
}

/**
 * The set `names` of `version`'s grants, `bits` the bit set of their indexes: one per version and grant while a
 * binding has it, shared by every remote object of the version granted the same, so the members granted it are found
 * by the set's identity (`grantedMembers`), not rebuilt per binding; its references' `granted` is that one set,
 * read-only by convention (as the provider's sets are shared per decision). Kept weakly: gone once no binding has it,
 * its slot with it, every slot and registration with the version (`GrantedSets`).
 */
function grantedSet(version: VersionData, bits: number, names: readonly string[]): ReadonlySet<string> {
	let sets = grantedSets.get(version);
	if (sets === undefined) {
		const slots = new Map<number, WeakRef<ReadonlySet<string>>>();
		// Drops the slot of a collected set, unless it holds another set of the same grants made since.
		const collected = new FinalizationRegistry<{ readonly bits: number; readonly ref: WeakRef<ReadonlySet<string>> }>(
			({ bits, ref }) => {
				if (slots.get(bits) === ref) slots.delete(bits);
			},
		);
		sets = { slots, collected };
		grantedSets.set(version, sets);
	}
	let set = sets.slots.get(bits)?.deref();
	if (set === undefined) {
		set = new Set(names);
		const ref = new WeakRef(set);
		sets.slots.set(bits, ref);
		sets.collected.register(set, { bits, ref });
	}
	return set;
}

/**
 * A version's granted sets by their indexes' bits, each while a binding has it, and the registry that drops a
 * collected one's slot: owned by the version's entry alone, so a set an app keeps keeps neither the slots nor their
 * registrations once the version is gone.
 */
type GrantedSets = {
	readonly slots: Map<number, WeakRef<ReadonlySet<string>>>;
	readonly collected: FinalizationRegistry<{ readonly bits: number; readonly ref: WeakRef<ReadonlySet<string>> }>;
};

/** The granted sets of each version (`grantedSet`): gone with the version. */
const grantedSets = new WeakMap<VersionData, GrantedSets>();

/** Where a private retry goes: a path with the address its hold names (one placement), or why it has none. */
type Placement =
	| { readonly kind: "path"; readonly path: Path; readonly address: WireAddress }
	| { readonly kind: "failed"; readonly error: ChordError };

/**
 * The object of the remote references with one sharing key, owned by its host across the links of its path (one held
 * by a `self.get` reference or a private retry is its reference's alone). It is `loading` until a link's hold of it is
 * bound, and again whenever that link drops or its relay's upstream starts over; each link holds it once, with its own
 * id, each member with its own Delta decoder. It tells every binding of each change; the hold ends with the last.
 */
export class RemoteObject implements Target {
	/** The object in errors: its type, and its params key when it has params. */
	readonly label: string;
	/** Its type's name. */
	readonly #type: string;
	/**
	 * Its contract's current version as data (members, grants, fingerprint): what its holds ask for and its bindings
	 * decode by. Equal for every reference sharing it (the sharing key names version and fingerprint); it keeps no
	 * consumer's contract, whose `hostAddress` is that consumer's code (a retired plugin generation's, after a reload).
	 */
	readonly #version: VersionData;
	readonly #host: AnyHost;
	/** The address its holds name (its host's, as its type's `hostAddress` computed it). */
	readonly #address: WireAddress;
	/** Whom its reference acts for: named on route links (`actingFor`). */
	readonly caller: Caller;
	/** Its params as L1 checked them, for placing it anew (a private retry after a part past the limits). */
	readonly #params: CheckedParams;
	/** Its path: the parent's or a route address's; the host's `unplaced` one after a part past the limits. */
	#path: Path;
	/** The object whose activation declared the reference (`self.get`): its holds carry its chain while it activates. */
	#dependent: ChordObject | undefined;
	#state: RefState = LOADING;
	/** The last binding, kept while loading or failed: members keep their last values and watches. */
	#bound: Bound | undefined;
	/**
	 * The hold on the path's link while one is open: that link's consumer side and this hold's id on it (two fields, no
	 * record per hold: 40 B per object).
	 */
	#side: ConsumerSide | undefined;
	#holdId = 0;
	/** Its references' bindings, in the order they joined; the hold ends with the last. */
	readonly #bindings = new Bindings<Binding>();
	/** Takes its entry out of its path's sharing table, once; none for a private object or once taken out. */
	#unindex: (() => void) | undefined;
	#lastFailure: ChordError | undefined;
	/** Its current `chord.hold` span until its hold's `bound` or failure; none when nothing records. */
	#holding: OpenSpan<"chord.hold"> | undefined;
	/** The carrier of its first hold's span: a re-hold's span links to it. */
	#firstHold: TelemetryCarrier | undefined;
	/** How many times it was held (on the links of its path). */
	#holds = 0;
	/** What its references follow (ERNDL-1242, `ConsumerFollows`); made by the first follow (most never follow). */
	#follows: ConsumerFollows | undefined;
	/**
	 * The declared members a reference waits for the first outcome of (ERNDL-1476: one that joined it bound, whose
	 * members arrive by their fresh starts); made by the first such wait.
	 */
	#firsts: FirstOutcomes | undefined;

	/**
	 * Made for its first reference (its getter's `trigger`) of `contract`, on `path`; `unindex` takes it out of its
	 * path's sharing table (none: a private object, never shared). It keeps `contract`'s name and current version, not
	 * the contract.
	 */
	constructor(
		host: AnyHost,
		contract: Contract,
		params: CheckedParams,
		address: WireAddress,
		caller: Caller,
		path: Path,
		dependent: ChordObject | undefined,
		trigger: TelemetryContext,
		unindex?: () => void,
	) {
		this.#host = host;
		const { name: type } = contract;
		this.#type = type;
		this.#version = currentVersion(contract);
		// One join: a flat string (a template keeps the tree of its concatenations, 96 B per object).
		this.label = params.key === "" ? type : [type, "(", params.key, ")"].join("");
		// Its hold is shared work (decision "Shared work"): a root on the host's adapter whatever its first getter's
		// context, linked to that getter's span when traced; its first hold carries the span's carrier (`#holdTrace`).
		if (!untraced(host.telemetry)) {
			this.#holding = new OpenSpan(host.telemetry, "chord.hold", {
				"chord.host": host.spanHost,
				type,
				object: capped(this.label),
				"address.kind": address.kind,
			});
			if (!untraced(trigger)) this.#holding.span.addLink({ context: trigger });
			this.#firstHold = carrierOf(this.#holding.span);
		}
		this.#address = address;
		this.caller = caller;
		this.#params = params;
		this.#path = path;
		this.#dependent = dependent;
		this.#unindex = unindex;
	}

	/** A getter on the class, not a field of each object (8 B per object). */
	get kind(): "remote" {
		return "remote";
	}

	get state(): RefState {
		return this.#state;
	}

	/**
	 * What its holds ask for: the params as a part (checked by L1 when the reference was made), the address. Made for
	 * each hold (a first one, a re-hold): kept, it cost 96 B per object for one message per link.
	 */
	get request(): HoldRequest {
		const { version, fingerprint } = this.#version;
		return { type: this.#type, version, fingerprint, params: jsonPart(this.#params.params), address: this.#address };
	}

	/** Over a link the provider decides what each version sees: its state as it is. */
	stateFor(): RefState {
		return this.#state;
	}

	/** Its `chord.hold` span until its first `bound` or failure (a route's resolve links to it); none when not recorded. */
	get span(): TelemetrySpan | undefined {
		return this.#holding?.span;
	}

	/** An object over a link is no blocker of this host's first pass. */
	get blocksFirstPass(): false {
		return false;
	}

	/** The error of the last `failed`, until `bound`. */
	get lastFailure(): ChordError | undefined {
		return this.#lastFailure;
	}

	/** What its last binding was granted (kept while loading, failed or denied); none before the first. */
	get granted(): ReadonlySet<string> {
		return this.#bound?.granted ?? NO_GRANTS;
	}

	/** `granted`: its binding is at its own contract's version, which every reference sharing it has. */
	grantedFor(_version: number): ReadonlySet<string> {
		return this.granted;
	}

	/**
	 * Whether its state members have values for a reference that declared `declared`: bound once, and each declared
	 * member with a value or a failure (its provider's `bound` carries a first hold's; one that joined it bound waits for
	 * their fresh starts); a member not granted has no replica, and that is its outcome. Its references are told once a
	 * member waited for changed.
	 */
	hydratedFor(_version: number, _fingerprint: string, declared: readonly string[]): boolean {
		const bound = this.#bound;
		if (bound === undefined) return false;
		let hydrated = true;
		for (const member of declared) {
			const replica = bound.replicas.get(member);
			if (replica === undefined) continue;
			this.#firsts ??= new FirstOutcomes(() => {
				for (const binding of this.#bindings.list()) binding.moved();
			});
			if (!this.#firsts.has(replica)) hydrated = false;
		}
		return hydrated;
	}

	/** Whether its path is the host's unplaced one: a part past the limits failed it, so it holds nothing anywhere. */
	get unplaced(): boolean {
		return this.#path === this.#host.unplaced;
	}

	/**
	 * Counts `binding` as one of its references. One joining it after it was bound (decision "References share one wire
	 * hold") has not seen what it finds: every member when it is not live, else the members failed or missing from the
	 * binding (not granted); each counts as seen once its replica takes a value after the join. `Binding.bind` retargets and
	 * tells it.
	 */
	hold(binding: Binding): void {
		const bound = this.#bound;
		if (bound !== undefined && this.#bindings.size > 0) binding.joined(this.#unseen(bound));
		this.#bindings.add(binding);
		this.#countFollows(binding, true);
	}

	/** Counts what `binding` follows (`followed`), or no longer: a binding joining it or leaving it. */
	#countFollows(binding: Binding, followed: boolean): void {
		const members = binding.followedMembers();
		// Indexed: most bindings follow none, and a loop over the shared empty list allocates nothing.
		for (let at = 0; at < members.length; at++) this.memberFollowed(members[at]!, followed);
	}

	/**
	 * One of its references follows followed member `member` now, or no longer (ERNDL-1242): its provider is told the
	 * whole set a microtask later, when it changed (unfollowing and following again in one turn tells nothing).
	 */
	memberFollowed(member: string, followed: boolean): void {
		this.#follows ??= { counts: new Map(), told: NO_ITEMS, n: 0, startedAt: new Map(), telling: false };
		const follows = this.#follows;
		const count = (follows.counts.get(member) ?? 0) + (followed ? 1 : -1);
		if (count === 0) follows.counts.delete(member);
		else follows.counts.set(member, count);
		if ((count === 1 && followed) || count === 0) this.#queueFollow(follows);
	}

	/** Tells its provider its follows a microtask later, once however often they changed meanwhile. */
	#queueFollow(follows: ConsumerFollows): void {
		if (follows.telling) return;
		follows.telling = true;
		queueMicrotask(() => {
			follows.telling = false;
			const side = this.#side;
			if (side === undefined) return;
			const now = this.#followsNow(follows);
			if (sameIndexes(now, follows.told)) return;
			this.#tell(follows, now);
			side.follow(this.#holdId, now, follows.n);
		});
	}

	/** The followed members its references follow now, as indexes into its version's sorted state members, ascending. */
	#followsNow(follows: ConsumerFollows): readonly number[] {
		if (follows.counts.size === 0) return NO_ITEMS;
		const names = sortedState(this.#version);
		const indexes: number[] = [];
		for (let index = 0; index < names.length; index++) if (follows.counts.has(names[index]!)) indexes.push(index);
		return indexes;
	}

	/**
	 * Its provider is told `follows` now, as the next numbered set: a member it follows now and did not starts with this
	 * set's number (its fresh start waits); a replica of a member it no longer follows lets go of its value (and drops
	 * what still arrives for it).
	 */
	#tell(follows: ConsumerFollows, now: readonly number[]): void {
		const before = follows.told;
		const n = ++follows.n;
		follows.told = now;
		const names = sortedState(this.#version);
		// Both ascending: one merge walk finds the members started and gone, O(both), no search per member.
		const gone: number[] = [];
		let at = 0;
		for (const index of now) {
			while (at < before.length && before[at]! < index) gone.push(before[at++]!);
			if (at < before.length && before[at] === index) at++;
			else follows.startedAt.set(names[index]!, n);
		}
		while (at < before.length) gone.push(before[at++]!);
		if (gone.length === 0) return;
		for (const index of gone) follows.startedAt.delete(names[index]!);
		const replicas = this.#bound?.replicas;
		if (replicas === undefined) return;
		this.#host.batch.within(() => {
			for (const index of gone) replicas.get(names[index]!)?.vacate();
		}, BACKGROUND_CONTEXT);
	}

	/**
	 * The follow set its next hold names (a first hold, a re-hold on a new link): the set told last, or the one its
	 * references follow now when that changed (told from then on, the next number); `undefined` before it followed any.
	 */
	holdFollows(): FollowSet | undefined {
		const follows = this.#follows;
		if (follows === undefined) return undefined;
		const now = this.#followsNow(follows);
		if (!sameIndexes(now, follows.told)) this.#tell(follows, now);
		// A message's lists are typed mutable; this one is never written.
		return follows.n === 0 ? undefined : { members: follows.told as number[], n: follows.n };
	}

	/**
	 * Whether what its provider made of followed member `member` for follow set `n` (a fresh start, a snapshot) is its:
	 * it follows the member since a set no later than `n` (the provider had applied the set that started it; ERNDL-1242,
	 * design §22's fence). A start a relay's re-hold made carries that hold's set, a later one.
	 */
	#startsAt(member: string, n: number): boolean {
		const started = this.#follows?.startedAt.get(member);
		return started !== undefined && n >= started;
	}

	/**
	 * The members a binding joining now has not seen, each with its replica's count of values now (0 without one): its
	 * own history starts there.
	 */
	#unseen(bound: Bound): ReadonlyMap<string, number> {
		const live = this.#state.kind === "live";
		const unseen = new Map<string, number>();
		// Indexed once per join: a search of the binding's names per member made a join O(members²).
		const granted = new Set(bound.names.state);
		for (const member of this.#version.members.state.keys()) {
			const replica = bound.replicas.get(member);
			const good = live && granted.has(member) && replica?.start().kind === "value";
			if (!good) unseen.set(member, replica?.generation ?? 0);
		}
		return unseen;
	}

	/** How many values the replica of `member` took; `undefined` without one. */
	generationOf(member: string): number | undefined {
		return this.#bound?.replicas.get(member)?.generation;
	}

	/**
	 * `binding` was released. While others remain nothing is sent but the cancellation of its own calls (queued ones
	 * leave unsent, sent ones are aborted); with the last the hold is released and the object ends (no linger, D8).
	 */
	unhold(binding: Binding): void {
		if (!this.#bindings.delete(binding)) return;
		this.#countFollows(binding, false);
		if (this.#bindings.size > 0) {
			this.#side?.cancelCalls(this.#holdId, binding, this.label);
			return;
		}
		const error = stackless({ code: "released", message: `${this.label}: released` });
		// Out of the table before anything else runs: a reference made from here on holds anew.
		this.#unpublish();
		this.#side?.release(this.#holdId, error);
		this.#end(error);
	}

	/** Leaves its path's sharing table (once): it is never put back. */
	#unpublish(): void {
		const unindex = this.#unindex;
		this.#unindex = undefined;
		unindex?.();
	}

	/**
	 * Holds on `link`, the path's link now (a first hold, or a re-hold on a new link), with the activation chain of its
	 * dependent while that activates (Q5).
	 */
	attach(link: HostLink): void {
		const chain = this.#dependent?.activationChain();
		const id = link.consumer.attach(this, chain, this.#holdTrace());
		this.#side = link.consumer;
		this.#holdId = id;
	}

	/**
	 * The carrier of this hold: the first one's span's (a root of this host's adapter); a re-hold on a later link (a
	 * reconnect, days later for a page kept open) is a fresh `chord.hold` root linked to the first, so nothing keeps
	 * adding children under a span long ended (review L1). None when the host's adapter records nothing (then the first
	 * hold had no span either, whatever its getter's context).
	 */
	#holdTrace(): TelemetryCarrier | undefined {
		if (this.#holds++ === 0) return this.#firstHold;
		if (this.#firstHold === undefined) return undefined;
		const adapter = this.#host.telemetry;
		// A hold that dropped before it was bound ends here.
		this.#held("ended");
		const attributes = {
			"chord.host": this.#host.spanHost,
			type: this.#type,
			object: capped(this.label),
			"address.kind": this.#address.kind,
		};
		this.#holding = new OpenSpan(adapter, "chord.hold", attributes);
		this.#holding.span.addLink({ context: parentOf(this.#firstHold, adapter) });
		return carrierOf(this.#holding.span);
	}

	/**
	 * Its path's address cannot be reached for now (a route's `resolve` failed, a suspension): `failed { waiting }` with
	 * `error`, still on the path, bound by its next link.
	 */
	unreachable(error: ChordError): void {
		const kept = this.#keepFailure(error);
		if (this.#state.kind !== "ended")
			this.#move({ kind: "failed", cause: { kind: "waiting", error: kept }, retryAt: undefined });
	}

	/**
	 * Its route's admission holds it back with `cause` (slice 14 §2.3): released at its provider when it is held there
	 * (its calls reject, `forbidden/revoked` for a denial), and `failed` with the cause; its replicas stay as its
	 * references' last values. It stays on its path: an allow holds it again.
	 */
	withheld(cause: FailureCause): void {
		const side = this.#side;
		this.#side = undefined;
		const { error } = cause;
		side?.release(this.#holdId, cause.kind === "denied" ? revoked(this.label, error) : error);
		const kept = this.#keepFailure(error);
		if (this.#state.kind !== "ended")
			this.#move({ kind: "failed", cause: { kind: cause.kind, error: kept }, retryAt: undefined });
	}

	/** Its route's admission allows it: loading (again, after what held it back) until its next binding. */
	admitted(): void {
		this.#startOver();
	}

	/** The link dropped: loading until a new link's hold is bound (`#startOver`). */
	dropped(_error: ChordError): void {
		this.#side = undefined;
		this.#startOver();
	}

	/**
	 * Calls a method of the binding over the link; one it lacks fails (`forbidden` when not granted). Only a live object
	 * is called: bound on an open link.
	 */
	async call(method: string, args: unknown, binding: Binding, context: Context): Promise<unknown> {
		const bound = this.#bound!;
		const side = this.#side!;
		const id = this.#holdId;
		const data = bound.methods.get(method);
		if (data === undefined) throw lacking(this.label, this.#version, method, "method");
		const index = bound.names.methods.indexOf(method);
		// Arguments are checked by the provider.
		const parent = context.telemetry;
		if (untraced(parent)) return side.call(id, index, data, args, binding, context);
		const attributes = {
			"chord.host": this.#host.spanHost,
			type: this.#type,
			member: method,
			object: capped(this.label),
			"address.kind": this.#address.kind,
			...this.#host.principalAttributes(this.caller.principal, context),
		};
		return chordSpans(parent)("chord.call", attributes, async (span) => {
			try {
				const result = await side.call(id, index, data, args, binding, withTelemetry(span, context));
				span.setAttributes({ outcome: "ok" });
				return result;
			} catch (error) {
				span.setAttributes({ outcome: ended(span, "call_failed", error, context.abortSignal) });
				throw error;
			}
		});
	}

	/**
	 * The replica of `member`; `not_ready` before the first binding, failing for a member no binding had (one a later
	 * binding lacks reads its failure).
	 */
	member(member: string): DeriveSource {
		const bound = this.#bound;
		if (bound === undefined) throw new ChordError({ code: "not_ready", message: `${this.label}: not bound yet` });
		const replica = bound.replicas.get(member);
		if (replica === undefined) throw lacking(this.label, this.#version, member, "state member");
		return replica;
	}

	/**
	 * What its reference follows of `member` (a consumer over a link binds at its own version, mapped at the provider):
	 * the replica while live, a member the binding lacks (`forbidden` when not granted); while loading or failed nothing, the
	 * replica (kept until the next binding) giving its last value (rule 5).
	 */
	followed(member: string, _version: number): Followed {
		const bound = this.#bound;
		const replica = bound?.replicas.get(member);
		const state = this.#state;
		if (state.kind === "live") {
			if (replica !== undefined) return { kind: "live", source: replica, instance: bound };
			return { kind: "lacking", error: lacking(this.label, this.#version, member, "state member") };
		}
		// A denial too: its references keep their last values, their calls reject.
		if (state.kind === "failed") return { kind: "failed", error: state.cause.error, last: replica, instance: bound };
		return { kind: "loading", last: replica, instance: bound };
	}

	/** Its binding while live (its replicas change); `undefined` while loading or failed. */
	get attachable(): Attachable | undefined {
		return this.#state.kind === "live" ? this.#bound : undefined;
	}

	/** Keyed members are only in local contracts: no instance to pin a key on. */
	get instance(): undefined {
		return undefined;
	}

	/** A reference's hydration holds for the binding while live (a rebind is another). */
	get hydrationScope(): Bound | undefined {
		return this.#state.kind === "live" ? this.#bound : undefined;
	}

	/** Keyed members are only in local contracts (`keyedMember`). */
	keyedMapping(member: string): never {
		return this.keyedMember(member);
	}

	/** Keyed members are only in local contracts (`keyedMember`). */
	async pinKey(member: string): Promise<PinnedKey> {
		return this.keyedMember(member);
	}

	/** `queries` members are only in local contracts, as keyed ones (slice 14 §3.1). */
	resolveQuery(member: string): never {
		throw invalid("member", `${this.label} has no queries member "${member}": named queries are local`);
	}

	/** Ordered members are only in local contracts, as `queries` members (ERNDL-1317). */
	resolveOrdered(member: string): never {
		throw invalid("member", `${this.label} has no ordered member "${member}": ordered members are local`);
	}

	/** `cached` members are only in local contracts (ERNDL-1354). */
	resolveCached(member: string): never {
		throw invalid("member", `${this.label} has no cached member "${member}": cached members are local`);
	}

	/** Keyed members are only in local contracts, whose objects are never held over a link (slice 6a §12). */
	keyedMember(member: string): never {
		throw invalid("member", `${this.label} has no keyed member "${member}": keyed members are local`);
	}

	/** An object over a link activates on another host: it is in no chain here (Q5). */
	get activationId(): undefined {
		return undefined;
	}

	/** An object over a link waits for nothing on this host: no chain of waits (its holds carry the chain, Q5). */
	pathTo(): undefined {
		return undefined;
	}

	/**
	 * `ref.retry()` from `binding`, as a step of `walk`: a failed object's provider is asked for an attempt with the
	 * walk's hop budget, none left: nothing is sent (a hold it refused is started there again, for every reference
	 * sharing it; a parked object there passes it on with one hop less). After a part past the link's limits `binding`
	 * alone moves to a private object of its own, placed anew and held with a new id (`#retryAlone`).
	 */
	retry(walk: RetryWalk, binding: Binding): void {
		if (this.#state.kind !== "failed") return;
		if (this.unplaced) {
			this.#retryAlone(binding);
			return;
		}
		if (walk.hops > 0) this.#side?.retry(this.#holdId, walk.hops);
	}

	/**
	 * Moves `binding` to a private object (never shared) that keeps what this one had for it (its grant, copies of its
	 * replicas with their counts: its last values and seen members stay its own), placed anew with the binding's own
	 * contract (its own `hostAddress`: never another reference's, whose code may be retired); the others stay here,
	 * failed, until they retry. Placed first, so the private hold's span starts with the kind of the host it goes to.
	 * The placement runs app code (`hostAddress`, a route's `authorize`) that may release the binding or retry it again:
	 * once it left this object meanwhile nothing more happens here (no hold outlives its last release), and a path the
	 * placement made for it is let go. A placement that throws fails only the private object broken, on the unplaced
	 * path. The binding leaves before the private object holds, so this object ending with its last binding never ends
	 * it.
	 */
	#retryAlone(binding: Binding): void {
		// A binding is unreleased while it retries: it has its contract.
		const { contract } = binding;
		const placement = this.#placement(contract);
		if (!this.#bindings.has(binding)) {
			if (placement.kind === "path") placement.path.unused();
			return;
		}
		const { batch, unplaced } = this.#host;
		const placed = placement.kind === "path";
		const path = placed ? placement.path : unplaced;
		const address = placed ? placement.address : this.#address;
		const own = new RemoteObject(
			this.#host,
			contract,
			this.#params,
			address,
			this.caller,
			path,
			this.#dependent,
			BACKGROUND_CONTEXT.telemetry,
		);
		const bound = this.#bound;
		if (bound !== undefined) {
			const replicas = new Map([...bound.replicas].map(([member, replica]) => [member, replica.fork(batch)]));
			own.#bound = { ...bound, replicas, eventNode: eventNodes(bound.names.events) };
		}
		this.#bindings.delete(binding);
		this.#countFollows(binding, false);
		binding.transfer(own);
		if (this.#bindings.size === 0) this.#end(stackless({ code: "released", message: `${this.label}: released` }));
		path.attach(own);
		if (placement.kind === "failed") own.#fail(placement.error);
	}

	/** Where a private retry by `contract` goes now: one placement's path and address, or why it has none. */
	#placement(contract: Contract): Placement {
		try {
			return this.#host.placementOf(contract, this.#params.params, this.caller.principal);
		} catch (error) {
			return { kind: "failed", error: asChordError(error, this.#type) };
		}
	}

	/**
	 * A part of its snapshot or of a state change was past the link's limits (`too_large/part`): the hold is released
	 * at the provider, it leaves the sharing table, and every binding fails broken with `error` (they share the part),
	 * final: no link holds it again (a reconnect included); each binding's `retry` moves it alone (`#retryAlone`).
	 */
	tooLarge(error: ChordError): void {
		const side = this.#side;
		if (side === undefined) return;
		this.#side = undefined;
		this.#unpublish();
		side.release(this.#holdId, error);
		this.#path.detach(this);
		this.#path = this.#host.unplaced;
		this.#path.attach(this);
		this.#fail(error);
	}

	/**
	 * Keeps `error` as its last failure, an inert copy (`keptError`), which it returns for its state's cause: the error
	 * itself would keep what raised it (the frames of a throwing `hostAddress` or a route's `resolve`, a plugin's error
	 * class) for as long as the failure stands. Its hold's span ends failed with it.
	 */
	#keepFailure(error: ChordError): ChordError {
		const kept = keptError(error);
		this.#lastFailure = kept;
		this.#held("failed", kept);
		return kept;
	}

	/** Fails broken with `error`: no automatic retry. */
	#fail(error: ChordError): void {
		const kept = this.#keepFailure(error);
		this.#move({ kind: "failed", cause: { kind: "broken", error: kept }, retryAt: undefined });
	}

	/**
	 * Prepares one entry of a `bound` message (a first binding, a re-hold; a live hold is bound again): what it was
	 * granted and every granted state member once, as a value or as failed. Returns what applies it inside the batch of
	 * the whole message: a member it had gets the snapshot as one frame `[["r", value]]` and a fresh decoder, a member
	 * no longer granted fails (its replica stays, for a later binding that has it again), a new one gets its first
	 * value. Throws on a snapshot that
	 * does not fit (a protocol error), and `too_large/part` for a value past the link's limits, before anything changed.
	 * `wentLive` follows the batch.
	 */
	prepareBound(entry: BoundEntry, link: HostLink): () => void {
		const granted = this.#grantedFrom(entry);
		const data = grantedMembers(this.#version, granted);
		const names = memberOrder(data);
		// The snapshot by member index, applied in the entry's order (values, then failures); a list and no map of
		// names, which cost 0.5 KiB per binding with its iteration.
		const snapshots: (MemberSnapshot | undefined)[] = new Array(names.state.length);
		// Exactly one per member once complete (a list grown by push reserves 17 slots).
		const order: number[] = new Array(names.state.length);
		let added = 0;
		const add = (index: number, state: MemberSnapshot): void => {
			if (names.state[index] === undefined || snapshots[index] !== undefined) {
				throw new Error(`hold ${entry.hold}: member ${index} in bound`);
			}
			snapshots[index] = state;
			order[added++] = index;
		};
		// Fresh JSON from the link: state is JSON and never validated (§30). A followed member's snapshot made for a follow
		// set it does not follow under (sent before its provider applied the set that started it, or after it stopped)
		// is not its: none, its part never opened (ERNDL-1242; its fresh start comes later, or nothing does).
		const follows = entry.follows ?? 0;
		for (const { member, value } of entry.members) {
			if (!this.takesSnapshot(names.state[member], follows)) add(member, NO_SNAPSHOT);
			else
				add(member, {
					kind: "value",
					value: parsePart(link.openPart(value, link.limits, link.context)) as JsonValue,
				});
		}
		for (const { member, error } of entry.failed) {
			if (!this.takesSnapshot(names.state[member], follows)) add(member, NO_SNAPSHOT);
			else add(member, { kind: "failed", error: errorFromWire(error) });
		}
		if (added !== names.state.length) {
			// Only a followed member may be missing (ERNDL-1242: not followed, or no value yet: it starts fresh later).
			const { followed } = this.#version;
			for (let index = 0; index < names.state.length; index++) {
				if (snapshots[index] !== undefined) continue;
				if (!followed.has(names.state[index]!)) throw new Error(`hold ${entry.hold}: the snapshot misses a member`);
				snapshots[index] = NO_SNAPSHOT;
				order[added++] = index;
			}
		}
		return () => this.#adoptBound(granted, data.methods, names, snapshots, order);
	}

	/**
	 * Whether a `bound` snapshot of state member `member` (`undefined`: an index outside the binding, which its prepare
	 * refuses) made after follow set `follows` is its: a plain member's always, a followed member's while it follows it
	 * since that set or an earlier one. The consumer asks before it inflates a part.
	 */
	takesSnapshot(member: string | undefined, follows: number): boolean {
		return member === undefined || !this.#version.followed.has(member) || this.#startsAt(member, follows);
	}

	/** The state member names a `bound` entry's indexes point into: its grants' (the consumer's choice of parts to inflate). */
	boundNames(entry: BoundEntry): readonly string[] {
		return memberOrder(grantedMembers(this.#version, this.#grantedFrom(entry))).state;
	}

	/** Whether a state entry's part of member `index` is taken (`takes`) by a live binding; the consumer asks before it inflates. */
	takesPart(entry: StateEntry, index: number, fresh: FreshIndex): boolean {
		const bound = this.#bound;
		if (this.#state.kind !== "live" || bound === undefined) return false;
		return this.#takes(replicaAt(bound, entry.hold, index), index, fresh);
	}

	/**
	 * Whether a state entry's ops or failure of member `index` (replica `target`) are this object's (it is bound): a
	 * member the entry starts fresh (`fresh`, its entry's index), when its follow set is one the member is followed
	 * under (`#startsAt`); any other, when it has a value or a failure here. Others are dropped unopened (ERNDL-1242: a
	 * followed member it does not follow, or whose fresh start it waits for).
	 */
	#takes(target: Replica, index: number, fresh: FreshIndex): boolean {
		const n = fresh?.get(index);
		return n === undefined ? !target.empty : this.#startsAt(this.#bound!.names.state[index]!, n);
	}

	/**
	 * Applies a prepared `bound` entry inside the batch of its message: a member it had gets the snapshot (`reset`), a
	 * new one its first value, in the entry's `order`; a member no longer granted fails (its replica stays).
	 */
	#adoptBound(
		granted: ReadonlySet<string>,
		methods: ReadonlyMap<string, MethodData>,
		names: MemberNames,
		snapshots: readonly (MemberSnapshot | undefined)[],
		order: readonly number[],
	): void {
		const previous = this.#bound?.replicas;
		const replicas = new Map<string, Replica>();
		// First: a derive recomputing in this batch reads the new binding through its reference.
		this.#bound = { granted, methods, names, replicas, eventNode: eventNodes(names.events) };
		for (const index of order) {
			const member = names.state[index]!;
			// Prepared: every index of the order has its snapshot.
			const state = snapshots[index]!;
			const replica = previous?.get(member);
			if (replica === undefined) {
				replicas.set(member, new Replica(this.#host.batch, state));
			} else {
				replica.reset(state);
				replicas.set(member, replica);
			}
		}
		if (previous === undefined) return;
		// The replicas set above are the snapshot's members: the others are no longer granted.
		previous.forEach((replica, member) => {
			if (replicas.has(member)) return;
			replica.vanish(lacking(this.label, this.#version, member, "state member"));
			replicas.set(member, replica);
		});
	}

	/**
	 * The names `entry` grants, from its indexes into this version's grants (one outside them is a protocol error); the
	 * last binding's set when equal, so a re-hold granted the same changes nothing a UI compares (`useLive`).
	 */
	#grantedFrom(entry: BoundEntry): ReadonlySet<string> {
		const indexes = entry.granted;
		if (indexes.length === 0) return NO_GRANTS;
		const version = this.#version;
		const { grants } = version;
		// The bit set of its indexes while they ascend, as providers send them, into at most 30 grants (a small
		// integer): other input gets a set of its own in its order.
		let bits = 0;
		let shared = grants.length <= 30;
		for (let at = 0; at < indexes.length; at++) {
			const index = indexes[at]!;
			if (grants[index] === undefined) throw new Error(`hold ${entry.hold}: no grant ${index} in bound`);
			if (at > 0 && index <= indexes[at - 1]!) shared = false;
			else bits |= 1 << index;
		}
		const last = this.#bound?.granted;
		if (last !== undefined && last.size === indexes.length && indexes.every((index) => last.has(grants[index]!))) {
			return last;
		}
		const names = indexes.map((index) => grants[index]!);
		return shared ? grantedSet(version, bits, names) : new Set(names);
	}

	/** After a `bound` message's batch: the reference goes live (its parked calls are sent, a parked dependent goes on). */
	wentLive(): void {
		this.#lastFailure = undefined;
		this.#held("bound");
		this.#move(LIVE);
	}

	/**
	 * `failed`: the provider's object failed and no attempt runs (`retryIn`: the rest of its backoff window), or the hold
	 * is unbound there or its object parked on a failed dependency (`waiting`), each new cause a new message. On a bound
	 * hold it unbinds it (slice 7b, model §5): the members keep their last values until the next `bound`, also for
	 * `denied` (an admission refused this hold's caller, slice 14 §2.2), whose calls reject.
	 */
	failed(message: Extract<Message, { readonly kind: "failed" }>): void {
		// A plugin's error a provider failed with is this object's failure, as a ChordError.
		const error = asChordError(errorFromWire(message.cause.error), this.label);
		const kept = this.#keepFailure(error);
		const retryAt = message.retryIn === undefined ? undefined : Date.now() + message.retryIn;
		this.#move({ kind: "failed", cause: { kind: message.cause.kind, error: kept }, retryAt });
	}

	/**
	 * `loading`: the provider's object started a new attempt after a failure, or its relay's upstream link dropped
	 * (`#startOver`).
	 */
	loading(): void {
		this.#startOver();
	}

	/**
	 * Decodes and applies one entry of a state message (its members by index, each with its ops), without changing
	 * anything yet: returns what adopts it into the replicas, run inside the batch that applies the whole message.
	 * Throws on an entry that does not fit (a protocol error), and `too_large/part` for ops past the link's limits.
	 */
	prepare(entry: StateEntry, link: HostLink): () => void {
		const { hold: id, members, failed, retired } = entry;
		const bound = this.#bound;
		if (this.#state.kind !== "live" || bound === undefined) throw new Error(`hold ${id}: state before bound`);
		// Indexed once per entry (none for the usual entry without fresh starts): each member asks it in O(1).
		const fresh = freshIndex(entry);
		// Fresh starts first (ERNDL-1242): a followed member started for its set decodes anew from here (`#takes`).
		if (fresh !== undefined) {
			for (const member of fresh.keys()) {
				const target = replicaAt(bound, id, member);
				if (this.#takes(target, member, fresh)) target.restart();
			}
		}
		// Made by the first retirement (rare): no allocation per message otherwise.
		let retirements: Set<Replica> | undefined;
		for (const member of retired) {
			const target = replicaAt(bound, id, member);
			if (!this.#takes(target, member, fresh)) continue;
			retirements ??= new Set();
			if (retirements.has(target)) throw new Error(`hold ${id}: member ${member} retired twice in one state`);
			retirements.add(target);
		}
		// A frame of a few members (the usual one) scans the earlier ones for a member listed twice; a wider one keeps a
		// set of the changed replicas, so a frame of n members costs O(n), not O(n²).
		const changed = members.length > SCANNED ? new Set<Replica>() : undefined;
		const updates: { readonly target: Replica; readonly value: JsonValue; readonly ops: readonly Op[] }[] = [];
		for (let at = 0; at < members.length; at++) {
			const { member, ops } = members[at]!;
			const target = replicaAt(bound, id, member);
			let twice = changed?.has(target) === true;
			for (let earlier = 0; changed === undefined && earlier < at; earlier++)
				twice ||= members[earlier]!.member === member;
			if (twice) throw new Error(`hold ${id}: member ${member} twice in one state`);
			changed?.add(target);
			// Not followed here: dropped unopened, as an event nobody listens to.
			if (!this.#takes(target, member, fresh)) continue;
			const { value, ops: decoded } = target.decode(parsePart(link.openPart(ops, link.limits, link.context)));
			updates.push({ target, value, ops: decoded });
		}
		const failures: { readonly target: Replica; readonly error: unknown }[] = [];
		for (const { member, error } of failed) {
			const target = replicaAt(bound, id, member);
			if (this.#takes(target, member, fresh)) failures.push({ target, error: errorFromWire(error) });
		}
		return () => {
			for (const { target, value, ops } of updates) target.adopt(value, ops, retirements?.has(target) === true);
			for (const { target, error } of failures) target.fail(error);
			// A retirement without ops (a derive whose value stayed, rule 21): the flag alone, after the failures (a
			// failed member keeps it for its next value).
			if (retirements !== undefined) {
				for (const target of retirements) {
					const updated = changed?.has(target) ?? updates.some((update) => update.target === target);
					if (!updated) target.retireAlone();
				}
			}
		};
	}

	/**
	 * Where an event of member `member` (an index into the bound version's event members) of its hold goes: its live
	 * binding's node for it, when something taps it; `undefined` when the value is to be dropped unopened (not live, no
	 * listener). Throws on an index outside the bound version (a protocol error).
	 */
	eventNode(member: number): EventNode | undefined {
		const bound = this.#bound;
		if (this.#state.kind !== "live" || bound === undefined) return undefined;
		const name = bound.names.events[member];
		if (name === undefined) throw new Error(`${this.label}: no event member ${member}`);
		// A name of the binding's event members has its node.
		const node = bound.eventNode(name)!;
		return node.tapped ? node : undefined;
	}

	/**
	 * One entry of an `event` message for its hold: the value of event member `member` stamped `at`, taking this host's
	 * next counter value, at the node its reference's subscriptions tap (`eventNode`: dropped unopened when it is not
	 * live or nothing listens); dropped past the link's limits (`too_large`, counted; the hold stays bound).
	 */
	event(member: number, at: number, value: Part, link: HostLink): void {
		const node = this.eventNode(member);
		if (node === undefined) return;
		const { events } = this.#host;
		let json: string | Uint8Array;
		try {
			json = link.openPart(value, link.limits, link.context);
		} catch (error) {
			if (!isChordError(error, "too_large")) throw error;
			events.metrics.counter("chord.events.dropped").add(1, { reason: "too_large" });
			return;
		}
		// Fresh JSON from the link: event values are never validated (as state, §30).
		events.push(node, parsePart(json) as JsonValue, at);
	}

	/**
	 * Its principal was revoked on this host (`host.revoke`): released at its provider if it is held there, then ended
	 * with `error` as `lost` does; no later link holds it.
	 */
	revoke(error: ChordError): void {
		const side = this.#side;
		this.#side = undefined;
		this.#unpublish();
		side?.release(this.#holdId, error);
		this.lost(error);
	}

	/**
	 * `gone`, or the host closes: every reference ends, their calls reject with `error`. The bindings are taken and the
	 * object ends first, so each ends exactly once whatever ending one does; its binding goes after them, so each keeps
	 * its last values read from the replicas (`followed`), as references on the object's host read its sealed instance.
	 */
	lost(error: ChordError): void {
		const bindings = this.#bindings.list();
		this.#unpublish();
		this.#side?.forget(this.#holdId, error);
		this.#markEnded(error);
		for (const binding of bindings) binding.end(error);
		this.#dropBinding(error);
	}

	/** Ends the object: out of the table, detached from its path, replicas ended; keeps none of its references. */
	#end(error: ChordError): void {
		this.#markEnded(error);
		this.#dropBinding(error);
	}

	/** Marks it ended, out of the table and detached from its path, keeping none of its references (its binding stays). */
	#markEnded(error: ChordError): void {
		this.#unpublish();
		this.#held("ended");
		this.#state = { kind: "ended", error: keptError(error) };
		this.#bindings.clear();
		this.#dependent = undefined;
		this.#side = undefined;
		this.#path.detach(this);
	}

	/** Drops its binding, ending its replicas: no reference waits for a first outcome of them any more. */
	#dropBinding(error: ChordError): void {
		const bound = this.#bound;
		this.#firsts?.end();
		this.#bound = undefined;
		for (const replica of bound?.replicas.values() ?? []) replica.end(error);
	}

	/** Its first `bound` or failure (or its end before either): its `chord.hold` span ends with `outcome`. */
	#held(outcome: "bound" | "failed" | "ended", error?: ChordError): void {
		const holding = this.#holding;
		if (holding === undefined) return;
		this.#holding = undefined;
		if (error !== undefined) spanFailed(holding.span, "hold_failed", error);
		holding.span.setAttributes({ outcome });
		holding.end();
	}

	/**
	 * Loading again until the next binding; the members keep their last values. A drop while it is loading already
	 * changes nothing: a dependent parked on it goes on waiting for the next link's binding (a drop is not a dependency
	 * failure).
	 */
	#startOver(): void {
		const { kind } = this.#state;
		if (kind !== "ended" && kind !== "loading") this.#move(LOADING);
	}

	/**
	 * Moves to `state` and tells every binding, as a local object tells its holders: their members follow what it shows
	 * now (all in one batch), then each its state; one released meanwhile is not told. A broken failure takes it out of
	 * the sharing table first, for good: a new reference holds anew.
	 */
	#move(state: RefState): void {
		if (state.kind === "failed" && state.cause.kind === "broken") this.#unpublish();
		this.#state = state;
		if (this.#bindings.size === 0) return;
		const bindings = this.#bindings.list();
		let following = false;
		for (const binding of bindings) following ||= binding.following;
		if (following) {
			this.#host.batch.within(() => {
				for (const binding of bindings) binding.retarget();
			}, BACKGROUND_CONTEXT);
		} else {
			for (const binding of bindings) binding.retarget();
		}
		for (const binding of bindings) if (this.#bindings.has(binding)) binding.moved();
	}
}
