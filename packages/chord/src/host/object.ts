// Objects (§6): one per identity, from its first attempt to its end. Its state across attempts (its documents, line
// and job runs), the instance its references follow (`followed`: decision "References are the only indirection"), its
// holders, retries after failures (backoff, `ref.retry()`, passed
// on while parked), what it shows while its attempt is parked on dependencies (dependency model §3), its first outcome
// (the start barrier, decision (a)), a live object's failure (slice 6a §1.4), the waits and cycle checks of activations
// (Q5, its instance id and the activation chain it was created for), lingering after its last reference (§3, D8), the
// job runs that keep it alive (§15), its contributions to registries while live and its wake signals (`retryOn`, slice
// 8), its ending, revocation included (§4, R11), and what a reload does to it (decision "Reload restarts every affected
// object; old work finishes on old code"): a restart, whose old attempt serves old work until it drained and its
// successor's requests are ready, a retry on the new code, or its end by its type's removal, after which its
// references wait with their last values and follow the next object of the identity; and, for an admitted type (slice
// 14 §2.2), what a change of its admission does to it: its attempt sealed at once and a new one admitted, a denial
// shown as `failed { denied }`, its holders listed in presence only while it is allowed.

import type { TelemetryContext } from "@earendil-works/pi-telemetry";
import { awaitWithContext, type Context } from "../context/index.ts";
import type { Contract, ParamsOf } from "../contracts/index.ts";
import { type ContractShape, grantedAt, NO_GRANTS } from "../contracts/internal.ts";
import { ChordError, type FailureCause, type Principal } from "../data/index.ts";
import {
	asChordError,
	binds,
	invalid,
	keptCause,
	keptError,
	type Provider,
	sameCause,
	stackless,
} from "../data/internal.ts";
import { Documents, type DocumentsOwner, type KeyedSlot, type TransactionCancelled } from "../documents/internal.ts";
import type { JobDefinition } from "../jobs/index.ts";
import { JobRecords } from "../jobs/internal.ts";
import type { JsonValue } from "../json.ts";
import { CHAIN } from "../link/internal.ts";
import { appended, NO_ITEMS } from "../lists.ts";
import type { RegistryContribution } from "../registries/internal.ts";
import { SmallSet } from "../small-set.ts";
import type { Batch, DeriveSource } from "../state/internal.ts";
import type { ChordStore } from "../store/store.ts";
import type { TableDefinition } from "../store/table.ts";
import { chordMetrics } from "../telemetry.ts";
import { refusal } from "./adapted.ts";
import { type AdmitSelf, type AdmittedValue, type Allowed, revoked, type Verdict } from "./admission.ts";
import { Attempt, type PinnedKey, type Self } from "./attempt.ts";
import type { ResolvedCached } from "./cached-member.ts";
import { CALL_CHAIN } from "./call-chain.ts";
import { CreatorContext } from "./creator-context.ts";
import type { Caller } from "./ctx.ts";
import type { Dependency } from "./dependencies.ts";
import type { AnyHost } from "./host.ts";
import type { ListMemory } from "./list-lifecycle.ts";
import { impliedMembers, MemberDemand } from "./member-demand.ts";
import type { MembersChange, ResolvedQuery, Unserved } from "./named-query.ts";
import type { CloseFailed, NativeCloseReason } from "./native.ts";
import { OPENING } from "./old-work.ts";
import type { ResolvedOrdered } from "./ordered-member.ts";
import { Readiness } from "./readiness.ts";
import { type Ended, type Failed, keptState, LIVE, LOADING, type RefState } from "./ref-state.ts";
import {
	type Binding,
	type CheckedParams,
	type Followed,
	type RetryWalk,
	retryWalk,
	type Target,
} from "./reference.ts";
import { type RetrySource, RetryWakes } from "./retry-on.ts";
import type { Request } from "./staging.ts";
import { uuidv7 } from "./uuid.ts";

/** A `local` contract, as a served type has it. */
export type LocalContract = Contract<ContractShape & { readonly kind: "local" }>;

/** A `remote` contract, as a served type has it. */
export type RemoteContract = Contract<ContractShape & { readonly kind: "remote" }>;

/**
 * A type served on a host, by kind: its contract, factory (a remote one gets the object's principal) and argument
 * checks. Factories are plugin code: what they return is checked at activation.
 */
export type Served =
	| (ServedType<LocalContract> & {
			readonly kind: "local";
			readonly factory: (params: ParamsOf<Contract>, self: Self) => unknown;
			/** A type with empty params: its object lives as long as the host (Q-A). */
			readonly hostLifetime: boolean;
	  })
	| (ServedType<RemoteContract> & {
			readonly kind: "remote";
			/** Its factory: an admitted type's is handed the admitted value before `self` (slice 14 §2.1). */
			readonly factory: (
				params: ParamsOf<Contract>,
				principal: Principal,
				...rest: [self: Self] | [admitted: AdmittedValue, self: Self]
			) => unknown;
			/** Its admission, when its contract declares one. */
			readonly admission: ServedAdmission | undefined;
	  });

/**
 * A served type's admission: `admit`, plugin code run first in every attempt (what it returns is checked there), and
 * the fingerprint of its contract's admission schema, which a reload's staging compares.
 */
export type ServedAdmission = {
	readonly admit: (params: ParamsOf<Contract>, principal: Principal, self: AdmitSelf) => unknown;
	readonly fingerprint: string;
};

type ServedType<C extends Contract> = {
	/** The plugin whose facet served it: its objects contribute to registries by it. */
	readonly plugin: string;
	readonly contract: C;
	readonly provider: Provider<Contract>;
	/** How long a live object stays live after its last reference, in milliseconds (`serve`'s `linger`, 0 by default). */
	readonly linger: number;
	/** Whether its calls start method spans (`serve`'s `untraced`: not). */
	readonly traced: boolean;
};

/** What holds an object: a reference's binding, or a hold arriving over a link. */
export interface Holder {
	/** The object whose attempt declared the reference: it checks its dependencies again when this object changes. */
	readonly dependent: ChordObject | undefined;
	/** Whom the reference acts for, with its origin's incarnation (`host.references`). */
	readonly caller: Caller;
	/** The consumer's contract version and fingerprint (its request's): the provider binds it or it waits unbound. */
	readonly contract: { readonly version: number; readonly fingerprint: string };
	/** Whether presence lists show it (§19): not a restart's readiness binding, which is no consumer of its own. */
	readonly listed: boolean;
	/**
	 * Inside a batch, before `moved`: what it follows of the object changed (`ChordObject.followed`): a reference moves its
	 * members' subscriptions to the new instance, or keeps their last values; a hold over a link has nothing to do here.
	 */
	retarget(): void;
	/** Whether `retarget` moves anything (a reference whose members or keys were used): it then runs in a batch. */
	readonly following: boolean;
	/**
	 * The followed members it follows now, each once (ERNDL-1242: a watched `listOf` member, a hold whose consumer
	 * follows it): its object counts them from its `hold` to its release, told of each change by `memberFollowed`.
	 */
	followedMembers(): readonly string[];
	/** The object's state (`state`) changed: an attempt started after a failure, it went live, or it failed. */
	moved(): void;
	/**
	 * Some of the object's re-exposed `queries` members moved or stopped serving (`ChordObject.queriesChanged`): a
	 * reference's readers of them read again, or keep their last values.
	 */
	queriesChanged(change: MembersChange): void;
	/** The object ended with `error`. */
	end(error: ChordError): void;
	/**
	 * The object ended because a reload removed its type (slice 7b §6): the holder's request is not ended; it waits
	 * unbound with `removal.cause` (`not_served`) until a publication serves the name again.
	 */
	removed(removal: Removal): void;
}

/**
 * What an object tells holders it leaves: why they wait (`not_served` after a removal, `contract_mismatch` after a
 * version refusal), its params (they place their requests again) and its context. A reference keeps its last values
 * meanwhile and moves its subscriptions to the next object of the identity that serves its version (one frame).
 */
export type Removal = {
	readonly cause: FailureCause;
	readonly host: AnyHost;
	readonly params: CheckedParams;
	readonly context: Context;
};

/**
 * What a reload's fate did to an object whose type is still served, decided when the fate starts: a live object
 * restarted, one that ended meanwhile had nothing to start, any other was retried; with the new attempt it started.
 */
export type ReloadStart =
	| { readonly kind: "restarted" | "retried"; readonly attempt: Attempt }
	| { readonly kind: "ended" };

/**
 * Where an object stands. `waiting`: for its identity's backoff window before its first attempt. `activating` has what
 * its references show: `loading`, or `failed { waiting }` while its attempt is parked on a failed dependency. `failed`
 * has the state its references show.
 */
type ObjectState =
	| { readonly kind: "waiting" }
	| {
			readonly kind: "activating";
			readonly attempt: Attempt;
			readonly shown: RefState;
	  }
	| { readonly kind: "live"; readonly attempt: Attempt }
	| { readonly kind: "failed"; readonly failure: Failed }
	| { readonly kind: "ended"; readonly ended: Ended };

/**
 * What an ended object still has to do once its previous teardowns finished (`previous`): drain and close its attempt;
 * then drop its documents and job runs (`end` alone).
 */
type Teardown =
	| { readonly kind: "none" }
	| { readonly kind: "end"; readonly previous: Promise<void> | undefined }
	| { readonly kind: "close"; readonly attempt: Attempt; readonly previous: Promise<void> | undefined };

/** How an object ends: by an end (its last reference, revocation, the host closing) or by its type's removal. */
type Ending =
	| { readonly kind: "end"; readonly error: ChordError }
	| { readonly kind: "removed"; readonly error: ChordError; readonly cause: FailureCause };

/**
 * Which attempt serves an object's members now (`ChordObject.#serving`): the live one (its state itself, no copy) or a
 * restart's open old attempt; or why none does.
 */
type Serving = { readonly kind: "live"; readonly attempt: Attempt } | OldAttempt | Unserved;

/** A restart's old attempt, as `#serving` gives it while it is open: made once when the restart sets it. */
type OldAttempt = { readonly kind: "old"; readonly attempt: Attempt };

const END: NativeCloseReason = { kind: "end" };

const CLOSE: NativeCloseReason = { kind: "close" };

const RELOAD: NativeCloseReason = { kind: "reload" };

/** A reload fate's start for an object that ended before it: the shared value. */
const ENDED_START: ReloadStart = { kind: "ended" };

/** Before its first attempt: the shared state. */
const WAITING: ObjectState = { kind: "waiting" };

/** No holders listed: what presence gets of an admitted object that is not allowed. */
const NO_HOLDERS: readonly Holder[] = NO_ITEMS;

/** No dependencies waited for: the shared empty list. */
const NO_DEPENDENCIES: readonly Dependency[] = [];

/** No job runs: the shared empty list. */
const NO_JOBS: readonly JobRecords[] = [];

/** What a list keeps before its first value: nothing. */
const NO_LIST_MEMORY: ListMemory = { kind: "none" };

/** No holds kept for a next attempt: the shared empty list. */
const NO_HANDOVERS: readonly Handover[] = [];

/** No contributions leaving: the shared empty list. */
const NO_CONTRIBUTIONS: readonly RegistryContribution[] = [];

/**
 * An object as the owner of its documents: what `Documents` asks of it, read from the object when asked (one small
 * record per object, where an owner made of closures cost 280 B).
 */
class ObjectDocuments implements DocumentsOwner {
	readonly #object: ChordObject;
	readonly context: Context;

	constructor(object: ChordObject, context: Context) {
		this.#object = object;
		this.context = context;
	}

	get label(): string {
		return this.#object.label;
	}

	get batch(): Batch {
		return this.#object.host.batch;
	}

	get store(): { readonly store: ChordStore; readonly owner: string } | undefined {
		const { host, served } = this.#object;
		return host.store === undefined ? undefined : { store: host.store, owner: served.contract.name };
	}

	get telemetry(): TelemetryContext {
		return this.#object.host.telemetry;
	}

	fail(error: ChordError): void {
		this.#object.documentFailed(error);
	}

	report(error: TransactionCancelled): void {
		this.#object.host.report(error);
	}

	committed(context: Context): void {
		context.value(CALL_CHAIN)?.commit();
	}
}

/**
 * What an object has only for features few objects use (jobs, the start barrier, wake signals, restarts and reload
 * cycles, calls waiting at the gate, lists), made by the first of them: a field each cost every object 8 B for as long
 * as it lives.
 */
type ObjectExtras = {
	/** Its job runs by job name, across its attempts; made by the first job. */
	jobs: Map<string, JobRecords> | undefined;
	/**
	 * Its first outcome (decision (a)): live, failed, parked with no blocker here still without one, or ended; once.
	 * The promise is made by the first who waits for it (the start barrier, for host-lifetime objects).
	 */
	firstOutcome: PromiseWithResolvers<void> | undefined;
	/** The one timer storing its jobs' held state changes by their earliest deadline (D8), while one is held. */
	flush: { readonly deadline: number; readonly timer: ReturnType<typeof setTimeout> } | undefined;
	/** Its wake signals (`retryOn`), the last attempt's declaration; made by the first. */
	wakes: RetryWakes | undefined;
	/**
	 * A restart's old attempt while it is open (until it stopped changing): old work runs on it, and consumers whose
	 * version it binds see it live (decision "Reload restarts every affected object", rules 2 and 5).
	 */
	old: OldAttempt | undefined;
	/**
	 * A restart's old attempt without natives whose contributions stay in the tables until its successor is live (F-c),
	 * replaced there in one batch; they leave if the successor fails, parks on a failure or the object ends.
	 */
	kept: Attempt | undefined;
	/** A restart's readiness, until its successor's first dependency check. */
	readiness: Readiness | undefined;
	/** A restart's successor that shows its readiness's failures, until the old attempt ended. */
	showsReadiness: Attempt | undefined;
	/** Starts a restart's readiness and successor, once every fate of its reload started (`startSuccessor`). */
	startSuccessor: (() => void) | undefined;
	/** The objects whose gate its activation's opener waits at now: its wait edges for reload cycles. */
	gateWaits: Set<ChordObject> | undefined;
	/** Resolves at its next change of state, for calls waiting at the gate; made by the first one. */
	changed: PromiseWithResolvers<void> | undefined;
	/** What its lists keep across its attempts (slice 14 §4), by list name; made by the first list. */
	lists: Map<string, { memory: ListMemory }> | undefined;
	/** Its holders' demand of its followed members (ERNDL-1242), made by the first holder with some. */
	demand: MemberDemand | undefined;
	/**
	 * Its sealed attempts whose calls a readmission spared (they committed) and whose answers have not settled: its end
	 * ends those calls as it ends the ones on its current attempt (`#endSpared`), a reload once their drain is over.
	 */
	spared: Set<Attempt> | undefined;
	/** The holds reloads keep for its next attempt until it took its own (`#handOver`); made by the first. */
	handovers: readonly Handover[] | undefined;
};

/**
 * Holds a reload keeps for an object's next attempt (F-a, M§3.9): a restart's old attempt's references and its
 * readiness bindings, or a replaced parked attempt's references. Released (`release`) once what they belong to ended
 * (`ended`) and the object's current attempt took its own requests or the object ended (`taken`): a successor replaced
 * before it bound (a second reload) passes them on to the next, so a dependency held only by them never ends.
 */
type Handover = { readonly release: () => void; ended: boolean; taken: boolean };

/**
 * One object. Each attempt is a fresh `Attempt`; the documents, the line, the job runs and the holders outlive it. An
 * attempt parked on its dependencies waits for them without a timer; a transient failure (its own) is retried after its
 * backoff window, or at once when a reference asks (`retry`); a broken one stays failed until a reference asks.
 * The object ends with its last reference, a live one after its type's `linger` (never, for a host-lifetime object),
 * or when the host closes.
 */
export class ChordObject implements Target {
	/** An object on this host (a reference's target that is not held over a link). */
	readonly kind = "local";
	readonly host: AnyHost;
	/** Its served type: replaced by a reload that restarts or retries it. */
	served: Served;
	readonly params: ParamsOf<Contract>;
	/** Its params' identity key (empty for empty params). */
	readonly key: string;
	/** The principal in a remote object's identity, which its factory gets; `undefined` for a local object. */
	readonly principal: Principal | undefined;
	readonly identity: string;
	/** The object in errors, reports and cycles: its type, and its params key when it has params. */
	readonly label: string;
	/**
	 * The activation chain it was created for (Q5): the instance ids of the activations waiting for it, from the hold
	 * that created it (a trusted link's) or the activation here that declared it; empty otherwise.
	 */
	readonly chain: readonly string[];
	/** Its documents and line, across its attempts. */
	readonly documents: Documents;
	/**
	 * The context of every attempt: its creator's, without the creator's cancellation, until its first activation ended
	 * or it ended; then only the creator's telemetry (`CreatorContext`).
	 */
	readonly #context: CreatorContext;
	/**
	 * What its next attempt's activation span links to: its first trigger (the span that created it, a hold's carrier),
	 * then the last attempt's span (a retry's trigger).
	 */
	#trigger: TelemetryContext;
	/** Its attempts so far (the activation span's `attempt`). */
	#attempts = 0;
	/** What it has only for features few objects use (`ObjectExtras`), made by the first of them. */
	#extras: ObjectExtras | undefined;
	/** This instance's id (uuidv7), minted at its first attempt: a restarted object is a new instance (D4). */
	#instance: string | undefined;
	#state: ObjectState = WAITING;
	/** References and holds of this object (most have one: no `Set` for it). */
	readonly #holders = new SmallSet<Holder>();
	/** The dependencies its parked attempt waits for; their objects are followed to find cycles (Q5). */
	#waitingFor: readonly Dependency[] = NO_DEPENDENCIES;
	#hasFirstOutcome = false;
	/** The error of the last failed attempt, or the last cause a parked attempt showed, until one goes live. */
	#lastFailure: ChordError | undefined;
	/** Ends the object when its type's `linger` passed after its last reference; cleared by a new one. */
	#lingering: ReturnType<typeof setTimeout> | undefined;
	/** Its running and finishing job runs: they keep it alive like references (D4), without being references. */
	#runs = 0;
	/**
	 * The instance its references follow (`followed`): the live one, or the last one that went live while it still
	 * changes after a failure or during a restart (references take their last values from it when it stops);
	 * `undefined` before the first went live and once it stopped changing.
	 */
	#exposed: Attempt | undefined;
	/**
	 * Whether references still follow `#exposed`, which may still change: while it is live, while a restart keeps it
	 * open for old work, or failed live until the commits admitted before it published (every member, its own and
	 * re-exposed ones: audit A10); not once it stopped changing.
	 */
	#following = false;
	/**
	 * The attempts whose admission holds its requests, in the order they bound them (slice 14 §2.2, rule 4): a sealed
	 * one's are released once a later one bound its own, so a source held only by admissions never ends across a
	 * rebuild. Made by the first (admitted types only).
	 */
	#admissions: readonly Attempt[] | undefined;
	/**
	 * Whether presence lists show an admitted object's holders (§19): from its first allow until a denial. Always true
	 * for a type without an admission.
	 */
	#allowed: boolean;
	/** What its last live attempt was granted (slice 15 §1.4): kept while it loads or failed, none once denied. */
	#granted: ReadonlySet<string> = NO_GRANTS;

	constructor(
		host: AnyHost,
		served: Served,
		params: ParamsOf<Contract>,
		principal: Principal | undefined,
		key: string,
		identity: string,
		trigger: TelemetryContext,
		context: Context,
		chain: readonly string[],
	) {
		this.host = host;
		this.served = served;
		this.params = params;
		this.principal = principal;
		this.key = key;
		this.identity = identity;
		// Joined: one flat string (a template's result is kept as the tree of its parts, three times its size).
		this.label = key === "" ? served.contract.name : [served.contract.name, "(", key, ")"].join("");
		this.chain = chain;
		this.#trigger = trigger;
		this.#context = new CreatorContext(context);
		this.#allowed = served.kind !== "remote" || served.admission === undefined;
		this.documents = new Documents(new ObjectDocuments(this, this.#context));
	}

	/** A document of the live object the code cannot read fails it `broken` (slice 6a §1.4); ignored when not live. */
	documentFailed(error: ChordError): void {
		if (this.#state.kind === "live") this.failLive(this.#state.attempt, { kind: "broken", error });
	}

	/** The object's state as its references show it. */
	get state(): RefState {
		const state = this.#state;
		if (state.kind === "failed") return state.failure;
		if (state.kind === "live") return LIVE;
		if (state.kind === "ended") return state.ended;
		return state.kind === "activating" ? state.shown : LOADING;
	}

	/**
	 * Whether its state members have values for a holder of `version` and `fingerprint` whose hold declared `declared`:
	 * once live (a local object stays live until it ends), and while a restart's old attempt is open (its consumers
	 * check their version through `stateFor`); for a version that has a member plain which the instance's has followed,
	 * once that member has its first outcome too (ERNDL-1242: its holders are told then); and when the holder binds the
	 * live instance at the object's own version and fingerprint, once each declared member has one too (ERNDL-1476,
	 * design §7: elsewhere it binds as without a follow set).
	 */
	hydratedFor(version: number, fingerprint: string, declared: readonly string[]): boolean {
		const instance = this.instance;
		if (instance === undefined) return false;
		const { contract } = this.served;
		const promised =
			this.#state.kind === "live" && version === contract.version && fingerprint === contract.fingerprint;
		// A holder that declared members follows them (its lease): its demand exists.
		return this.#extras?.demand?.hydratedFor(version, instance, promised ? declared : NO_ITEMS) ?? true;
	}

	/**
	 * The state a same-host consumer of `version` and `fingerprint` sees (rule 5): `live` while a restart's open old
	 * attempt binds that version and its successor is not parked on a failure; otherwise `state`.
	 */
	stateFor(version: number, fingerprint: string): RefState {
		const state = this.#state;
		if (state.kind === "activating" && state.shown.kind !== "failed" && this.oldServes(version, fingerprint)) {
			return LIVE;
		}
		return this.state;
	}

	/**
	 * The served type whose instance a holder of `version` and `fingerprint` binds (the `binds` rule, version and
	 * fingerprint): a restart's open old attempt's while it serves them (`oldServes`: `stateFor` shows them live, its
	 * `instance` is that attempt), else the object's own when its provider binds them (its live attempt's, or its next
	 * one's); `undefined` when neither does (such a holder leaves unfit).
	 */
	bindingServed(version: number, fingerprint: string): Served | undefined {
		if (this.oldServes(version, fingerprint)) return this.openOldAttempt!.served;
		return binds(this.served.provider, version, fingerprint) ? this.served : undefined;
	}

	/** Whether a restart's open old attempt binds `version` and `fingerprint`: its consumers of that version may use it. */
	oldServes(version: number, fingerprint: string): boolean {
		const old = this.openOldAttempt;
		// One that refuses the version a member serves it nothing (its mapping would throw, N1).
		return (
			old !== undefined && binds(old.served.provider, version, fingerprint) && old.refusalAt(version) === undefined
		);
	}

	/**
	 * A restart's old attempt while it is open (draining, not sealed yet): old work runs on it, and consumers whose
	 * version it binds see it as the live instance; `undefined` otherwise.
	 */
	get openOldAttempt(): Attempt | undefined {
		return this.#openOld()?.attempt;
	}

	/** Its restart's old attempt while it is open, as `#serving` gives it. */
	#openOld(): OldAttempt | undefined {
		const old = this.#extras?.old;
		return old?.attempt.draining === true ? old : undefined;
	}

	/** Resolves at its first outcome (the start barrier waits for it); never rejects. */
	get firstOutcome(): Promise<void> {
		if (this.#hasFirstOutcome) return Promise.resolve();
		this.#more().firstOutcome ??= Promise.withResolvers<void>();
		return this.#extras!.firstOutcome!.promise;
	}

	/**
	 * Whether an activation is under way: waiting for its previous instance's teardown, or activating and showing
	 * `loading` (its factory, its natives' opens, a dependency still loading); a parked wait (`failed { waiting }`) is not.
	 */
	get activating(): boolean {
		const state = this.#state;
		return state.kind === "waiting" || (state.kind === "activating" && state.shown.kind === "loading");
	}

	/** Whether it holds up the start barrier: it has no first outcome yet. */
	get blocksFirstPass(): boolean {
		return !this.#hasFirstOutcome;
	}

	/**
	 * The error of its last failure while none went live since: a failed attempt's, or the cause its parked attempt
	 * showed last (kept when the dependency falls back to `loading`, so a getter's deadline names it).
	 */
	get lastFailure(): ChordError | undefined {
		return this.#lastFailure;
	}

	/** The span of the activation under way, when one runs and is recorded (getters waiting for it link to it). */
	get activationSpan(): TelemetryContext | undefined {
		return this.#state.kind === "activating" ? this.#state.attempt.activationSpan : undefined;
	}

	/** Its instance id while an attempt activates; `undefined` otherwise (a hold's chain names only activations). */
	get activationId(): string | undefined {
		return this.#state.kind === "activating" ? this.#instance : undefined;
	}

	/**
	 * The chain a hold this object's activation makes over a link carries (Q5): its own chain and its instance id, the
	 * last 32; `undefined` when it is not activating.
	 */
	activationChain(): string[] | undefined {
		const id = this.activationId;
		if (id === undefined) return undefined;
		const { chain } = this;
		return [...(chain.length < CHAIN ? chain : chain.slice(chain.length - CHAIN + 1)), id];
	}

	/** Its holders, for a presence list made after they took it: none while an admitted object is not allowed. */
	get holders(): Iterable<Holder> {
		return this.#allowed ? this.#holders : NO_HOLDERS;
	}

	/**
	 * What its live attempt's admission allowed, with the fingerprint of the admission schema it was decided under: a
	 * reload's staging rehearses its new factory with it (slice 14 §2.5); `undefined` without one.
	 */
	get admitted(): { readonly allowed: Allowed; readonly fingerprint: string } | undefined {
		const state = this.#state;
		if (state.kind !== "live") return undefined;
		const { admitted, served } = state.attempt;
		if (admitted === undefined || served.kind !== "remote" || served.admission === undefined) return undefined;
		return { allowed: admitted, fingerprint: served.admission.fingerprint };
	}

	/**
	 * The names its last live attempt's admission granted (slice 15 §1.2: a restart's open old attempt's while its
	 * successor loads), kept while it loads or failed; none for a local object, before it is live and while denied.
	 */
	get granted(): ReadonlySet<string> {
		return this.#granted;
	}

	/**
	 * `granted` as a binding of `version` has it: older versions' names through the history of the instance shown (the
	 * attempt that granted it, live or a restart's open old one), which binds `version` whenever a binding is live; no
	 * contract of its own is kept, so a retired one goes with its attempt.
	 */
	grantedFor(version: number): ReadonlySet<string> {
		const attempt = this.instance;
		return attempt === undefined ? this.#granted : grantedAt(attempt.served.contract, version, this.#granted);
	}

	/** The live object's state members, as Chord follows them. */
	get stateMembers(): ReadonlyMap<string, DeriveSource> {
		return this.#live().stateMembers;
	}

	/**
	 * Starts an attempt when waiting or failed and returns it; a trigger while an attempt runs (or once live) is ignored.
	 * After a failure the holders are told: their references are loading again.
	 */
	attempt(): Attempt | undefined {
		const state = this.#state;
		if (state.kind !== "waiting" && state.kind !== "failed") return undefined;
		this.#instance ??= uuidv7();
		const attempt = this.#newAttempt();
		this.#state = { kind: "activating", attempt, shown: LOADING };
		if (state.kind === "failed") this.#notify();
		// A holder's callback may have ended it: its end abandoned the attempt, which runs nothing.
		if (this.#current(attempt)) void this.#run(attempt, this.host.endingOf(this.identity));
		return attempt;
	}

	/**
	 * `ref.retry()` and a `retry` message, as a step of `walk` (handled once per walk: a diamond reaches it twice): an
	 * attempt now when failed (a broken one too) or waiting, its backoff window skipped; passed on to the failed
	 * dependencies while parked `failed { waiting }`; ignored otherwise (an attempt runs, or it is live).
	 */
	retry(walk: RetryWalk = retryWalk()): void {
		if (walk.visited.has(this)) return;
		walk.visited.add(this);
		const state = this.#state;
		if (state.kind === "activating") {
			if (state.shown.kind === "failed") state.attempt.retryDependencies(walk);
			return;
		}
		if (state.kind !== "waiting" && state.kind !== "failed") return;
		this.host.backoff.skip(this.identity);
		this.attempt();
	}

	/**
	 * Follows `sources` as its wake signals instead of the last attempt's (`self.retryOn`, right after a factory
	 * returned): a new value retries it while failed, as `ref.retry()` does; one while it activates retries it at once
	 * if that attempt fails; one while live does nothing.
	 */
	retryOn(sources: readonly RetrySource[]): void {
		if (this.#extras?.wakes === undefined && sources.length === 0) return;
		this.#more().wakes ??= new RetryWakes();
		this.#extras!.wakes!.replace(sources, () => this.#wake());
	}

	/** Calls a method of the live object for a reference's `binding`: as its caller, at its version (`callAs`). */
	call(method: string, args: unknown, binding: Binding, context: Context): Promise<unknown> {
		return this.callAs(method, args, context, binding.caller, binding.contract.version);
	}

	/** Members on this host are no replicas (decision "References share one wire hold"). */
	generationOf(): undefined {
		return undefined;
	}

	/**
	 * Calls a method of the live object for `caller`, bound at `version` (an older one maps its arguments and result,
	 * Q10), its `chord.method` span under `parent` (the caller's span on this host, a call's carrier over a link). While
	 * an attempt activates (a reload's restart, a retry), new work waits for its outcome (the gate); old work runs on a
	 * restart's open old attempt.
	 */
	async callAs(
		method: string,
		args: unknown,
		context: Context,
		caller: Caller,
		version: number,
		parent?: TelemetryContext,
	): Promise<unknown> {
		if (this.#state.kind === "activating") {
			// Old work runs on the open old attempt (rule 2): work begun before the reload finishes on old code, and a
			// restart's drain never waits on itself. The old attempt checks the call's version against its own contract.
			const old = this.openOldAttempt;
			if (old !== undefined && this.host.oldWork.of(context)) {
				return old.call(method, args, context, caller, version, parent ?? context.telemetry);
			}
			// Old work here found no open old attempt (else it was routed above): any version cycles through the gate.
			await this.host.waitAsOldWork(this.#openerGate(context), this, this.served.contract, context);
			// The attempt it waited for may refuse its version a member: nothing of it runs (its holder waits unbound).
			const refused = refusal(this.served, version);
			if (refused !== undefined) throw refused;
		}
		return this.#live().call(method, args, context, caller, version, parent ?? context.telemetry);
	}

	/** Whether a consumer of `contract`'s version and fingerprint binds to this object's provider now (R6, Q10). */
	binds(contract: Contract): boolean {
		return binds(this.served.provider, contract.version, contract.fingerprint);
	}

	/** Its params as checked, with their identity key. */
	get checkedParams(): CheckedParams {
		return { params: this.params, key: this.key };
	}

	/**
	 * What a reference of `version` follows for state member `member` now (decision "References are the only
	 * indirection"): the shown instance's member (its mapping at an older version) while that instance is live, while a
	 * restart keeps it open, and after a live failure until its admitted commits published; else nothing:
	 * `failed` with the cause's error, or `loading`, with that member to take a last value from.
	 */
	followed(member: string, version: number): Followed {
		const exposed = this.#exposed;
		let shown: DeriveSource | undefined;
		let lacking: ChordError | undefined;
		if (exposed !== undefined) {
			try {
				shown = exposed.memberAt(member, version);
			} catch (error) {
				const failure = asChordError(error, this.label);
				// The shown instance does not serve this version (a restart's old one, while a reload brings it): nothing yet.
				if (failure.code !== "contract_mismatch") lacking = failure;
			}
		}
		if (exposed !== undefined && this.#following) {
			if (shown !== undefined) return { kind: "live", source: shown, instance: exposed };
			if (lacking !== undefined) return { kind: "lacking", error: lacking };
			return { kind: "loading", last: undefined, instance: undefined };
		}
		const state = this.#state;
		const failure =
			state.kind === "failed"
				? state.failure
				: state.kind === "activating" && state.shown.kind === "failed"
					? state.shown
					: undefined;
		if (failure === undefined) return { kind: "loading", last: shown, instance: exposed };
		// A denial too: its references keep their last values (sync reads keep the last state), their calls reject.
		return { kind: "failed", error: failure.cause.error, last: shown, instance: exposed };
	}

	/**
	 * The instance its references follow now (they attach to it; they take last values only from an instance they
	 * attached to); `undefined` once it stopped changing.
	 */
	get attachable(): Attempt | undefined {
		return this.#following ? this.#exposed : undefined;
	}

	/**
	 * The live instance, which references pin their keys on (a new one: they pin again), or a restart's open old
	 * attempt; `undefined` otherwise.
	 */
	get instance(): Attempt | undefined {
		return this.#state.kind === "live" ? this.#state.attempt : this.openOldAttempt;
	}

	/** A holder's hydration holds for the instance shown (`instance`). */
	get hydrationScope(): Attempt | undefined {
		return this.instance;
	}

	/** How a consumer of `version` reads keyed member `member`'s documents: mapped back when older (`undefined`: as they are). */
	keyedMapping(member: string, version: number): ((current: JsonValue) => JsonValue) | undefined {
		return this.#live().keyMapping(member, version);
	}

	/**
	 * The gate, with an activation's opener waiting here recorded as an edge of its object (a wait of old work on that
	 * object then sees it), the waits of old work checked again when one starts.
	 */
	async #openerGate(context: Context): Promise<void> {
		const opener = context.value(OPENING);
		if (opener === undefined) return this.#gate(context);
		opener.#more().gateWaits ??= new Set();
		const waits = opener.#extras!.gateWaits!;
		waits.add(this);
		this.host.reloadCycles.recheck();
		try {
			await this.#gate(context);
		} finally {
			waits.delete(this);
		}
	}

	/**
	 * What its activation waits for now (reload cycles, rule 6): the objects its parked attempt's dependencies are bound
	 * to, and those whose gate its opener waits at.
	 */
	waitEdges(): ChordObject[] {
		const edges = [...(this.#extras?.gateWaits ?? [])];
		for (const dependency of this.#waitingFor) {
			const target = dependency.kind === "reference" ? dependency.binding.target : undefined;
			if (target instanceof ChordObject) edges.push(target);
		}
		return edges;
	}

	/**
	 * Waits while an attempt activates until the object is live, failed or ended (`#live` then calls or throws);
	 * rejects with the cause once the attempt parks on a failed dependency (`failed { waiting }`), and with
	 * `unavailable/park_timeout` after `readyTimeout`, as a call parked on a reference. A hold over a link stays bound
	 * while a restart's old attempt is open, so its consumer sees `live` and sends calls that arrive here: new work
	 * waits for the new attempt, never `not_ready`.
	 */
	async #gate(context: Context): Promise<void> {
		const { ready } = this.host.timeouts;
		const due = Date.now() + ready;
		for (;;) {
			const state = this.#state;
			if (state.kind !== "activating") return;
			if (state.shown.kind === "failed") throw state.shown.cause.error;
			const left = due - Date.now();
			if (left <= 0) {
				const message = `${this.label}: a call waited ${ready} ms for its object to go live`;
				throw new ChordError({ code: "unavailable", reason: "park_timeout", message });
			}
			this.#more().changed ??= Promise.withResolvers();
			const timer = Promise.withResolvers<void>();
			const timeout = setTimeout(timer.resolve, left);
			try {
				await awaitWithContext(Promise.race([this.#extras!.changed!.promise, timer.promise]), context);
			} finally {
				clearTimeout(timeout);
			}
		}
	}

	/** The keyed member `member` of the live object: its ultimate slot (slice 6a §12). */
	keyedMember(member: string): KeyedSlot {
		return this.#live().keyedMember(member);
	}

	/**
	 * What its list `name` keeps across its attempts: its end, so a reload's successor opens the window the list had.
	 * It goes with the object.
	 */
	listMemory(name: string): { memory: ListMemory } {
		this.#more().lists ??= new Map();
		let kept = this.#extras!.lists!.get(name);
		if (kept === undefined) {
			kept = { memory: NO_LIST_MEMORY };
			this.#extras!.lists!.set(name, kept);
		}
		return kept;
	}

	/**
	 * Where the named query `name` of `queries` member `member` stands for a consumer of `contract`: the serving
	 * instance's (`#serving`), loading or failed by this object's state.
	 */
	resolveQuery(member: string, name: string, contract: Contract): ResolvedQuery {
		// A restart's old attempt serves no query to a version it does not serve (`stateFor`): it waits for the successor.
		if (this.#state.kind === "activating" && !this.oldServes(contract.version, contract.fingerprint)) {
			return { kind: "loading", error: this.#notLiveYet() };
		}
		const serving = this.#serving();
		return serving.kind === "loading" || serving.kind === "failed"
			? serving
			: serving.attempt.resolveQuery(member, name);
	}

	/**
	 * Where ordered member `member` stands for a consumer of `contract` (ERNDL-1317): the serving instance's source,
	 * loading or failed by this object's state (as `resolveQuery`).
	 */
	resolveOrdered(member: string, contract: Contract): ResolvedOrdered {
		if (this.#state.kind === "activating" && !this.oldServes(contract.version, contract.fingerprint)) {
			return { kind: "loading", error: this.#notLiveYet() };
		}
		const serving = this.#serving();
		return serving.kind === "loading" || serving.kind === "failed" ? serving : serving.attempt.resolveOrdered(member);
	}

	/**
	 * Where `cached` member `member` stands for a consumer of `contract` (ERNDL-1354): the serving instance's caches,
	 * loading or failed by this object's state (as `resolveQuery`).
	 */
	resolveCached(member: string, contract: Contract): ResolvedCached {
		if (this.#state.kind === "activating" && !this.oldServes(contract.version, contract.fingerprint)) {
			return { kind: "loading", error: this.#notLiveYet() };
		}
		const serving = this.#serving();
		return serving.kind === "loading" || serving.kind === "failed" ? serving : serving.attempt.resolveCached(member);
	}

	/** Pins `key` of keyed member `member` on the live instance, as a consumer of `version` reads it (`Attempt.pinKey`). */
	pinKey(member: string, key: string, version: number, context: Context): Promise<PinnedKey> {
		return this.#live().pinKey(member, key, version, context);
	}

	/** Tells each holder that some of its re-exposed `queries` members moved or stopped serving (a facade, D115). */
	queriesChanged(change: MembersChange): void {
		for (const holder of this.#holders.snapshot()) holder.queriesChanged(change);
	}

	/**
	 * Counts `holder` as a reference to this object (the holder reads `state` itself), listed in its type's presence; a
	 * lingering object stays.
	 */
	hold(holder: Holder): void {
		// A version it binds whose member its provider refuses (an older consumer): it waits unbound for a publication,
		// also on a failed or denied object. Not live, a version only a restart's old attempt binds waits for it.
		const unfit = this.#state.kind === "live" ? this.#unfit(holder) : this.#refusedBy(holder);
		if (unfit !== undefined) {
			this.#unbound(holder, unfit);
			// It may hold nothing else: it ends as at a release, once the caller's bind is over.
			queueMicrotask(() => this.#idle());
			return;
		}
		this.#holders.add(holder);
		this.#countDemand(holder);
		this.#stopLingering();
		// Last: a derive over the presence list may close a link synchronously, which may release this holder again.
		if (this.#allowed) this.host.referenced(this, holder, this.#context);
	}

	/**
	 * A holder of it follows followed member `member` now, or no longer (ERNDL-1242): counted, so whichever attempt it
	 * runs follows the member while a holder does (a restart's successor opens what its holders read, and lets go when
	 * the last left).
	 */
	memberFollowed(member: string, followed: boolean): void {
		this.#demand().followed(member, followed);
	}

	/** Its holders' demand of its followed members (ERNDL-1242); `undefined` until a holder had some. */
	get memberDemand(): MemberDemand | undefined {
		return this.#extras?.demand;
	}

	/** Its holders' demand of its followed members, made by the first that has one. */
	#demand(): MemberDemand {
		const extras = this.#more();
		if (extras.demand !== undefined) return extras.demand;
		const object = this;
		extras.demand = new MemberDemand({
			get contract() {
				return object.served.contract;
			},
			get demanding() {
				const state = object.#state;
				return state.kind === "activating" || state.kind === "live" ? state.attempt : undefined;
			},
			holdersMoved: () => this.#holdersMoved(),
		});
		return extras.demand;
	}

	/** Counts what `holder` demands of its followed members (none, for most holders: no demand is made). */
	#countDemand(holder: Holder): void {
		const demand = this.#extras?.demand;
		if (demand !== undefined) demand.held(holder);
		else if (
			holder.followedMembers().length > 0 ||
			impliedMembers(this.served.contract, holder.contract.version).length > 0
		)
			this.#demand().held(holder);
	}

	/**
	 * Its contract changed: what its holders of older versions demand is counted anew against it (a version that has a
	 * member plain the new one has followed demands it from now on).
	 */
	#reloadDemand(): void {
		const holders = this.#holders.snapshot();
		const demand = this.#extras?.demand;
		if (demand !== undefined) demand.reloaded(holders);
		else if (holders.some((holder) => impliedMembers(this.served.contract, holder.contract.version).length > 0))
			this.#demand().reloaded(holders);
	}

	/** Tells every holder to check the state again (a member a holder waited for has its first outcome). */
	#holdersMoved(): void {
		for (const holder of this.#holders.snapshot()) holder.moved();
	}

	/** `holder` was released: the object may end (`#idle`). */
	unhold(holder: Holder): void {
		if (!this.#holders.delete(holder)) return;
		this.#extras?.demand?.released(holder);
		this.#dropUnheld(holder.contract.version);
		this.#idle();
		// Last: a derive over the presence list may close a link synchronously, which releases other holders again.
		this.host.unreferenced(this, [holder], this.#context);
	}

	/**
	 * The records of job `definition`'s runs, made by its first declaration. A later declaration (a new attempt's, after a
	 * reload) at another version takes the records over (each run keeps its version, slice 7b §8); one at the same
	 * version with another fingerprint is refused (`checkJob`).
	 */
	jobRecords(definition: JobDefinition<unknown, unknown, unknown>): JobRecords {
		this.#more().jobs ??= new Map();
		const records = this.#extras!.jobs!.get(definition.name);
		if (records === undefined) {
			const { store } = this.host;
			const owner = {
				label: this.label,
				host: this.host,
				context: this.#context,
				documents: this.documents,
				store: store === undefined ? undefined : { store, owner: this.served.contract.name },
				countRuns: (delta: number) => this.countRuns(delta),
				held: (deadline: number) => this.#heldUntil(deadline),
			};
			const made = new JobRecords(definition, owner);
			this.#extras!.jobs!.set(definition.name, made);
			return made;
		}
		this.checkJob(definition);
		records.redefine(definition);
		return records;
	}

	/** Refuses a declaration of a job its records cannot take (`JobRecords.check`); a reload's staging checks it too. */
	checkJob(definition: JobDefinition<unknown, unknown, unknown>): void {
		this.#extras?.jobs?.get(definition.name)?.check(definition);
	}

	/**
	 * Claims table `table` (its SQL name) in the host's store for this object, until its end (slice 6b claims); held by
	 * another owner: `invalid/args`, which fails the declaring factory.
	 */
	claimTable(table: string): void {
		this.host.store!.claims.table(table, this);
	}

	/** Its type's name: the owner of its documents and tables in the store (R2). */
	get owner(): string {
		return this.served.contract.name;
	}

	/** The live instance's declaration of table `table` (SQL name), if it has one (a host data import's history). */
	declaredTable(table: string): TableDefinition | undefined {
		return this.instance?.declaredTable(table);
	}

	/** Claims this object's documents in `namespace` of the host's store, as `claimTable`. */
	claimDocuments(namespace: string): void {
		this.host.store!.claims.documents(this.served.contract.name, namespace, this);
	}

	/**
	 * A runtime failure of the live attempt `attempt`: `broken` (a `migrate` failing on access, a stored version newer
	 * than the code, a refused commit) or `transient` (a followed runtime failed, R4): the attempt is sealed and the
	 * object `failed` with `cause`; calls reject with it, holders are told, its references keep their last values once the
	 * admitted commits adopted (`followed`), the natives close in the background (then its references are released),
	 * `onError` gets `object_failed` once. Documents and job runs stay. Recovery: a broken failure by `ref.retry()`, a
	 * transient one after its identity's backoff too (a new attempt, whose members its references follow once live). A
	 * failure of a sealed attempt is ignored, so several at once fail it once.
	 */
	failLive(attempt: Attempt, cause: FailureCause): void {
		const state = this.#state;
		if (state.kind !== "live" || state.attempt !== attempt) return;
		if (cause.kind === "transient") this.host.backoff.failed(this.identity);
		else this.host.backoff.delete(this.identity);
		// Kept as its state as an inert copy; `onError`, its calls and its contexts get the original.
		const kept = keptCause(cause);
		const failure: Failed = { kind: "failed", cause: kept, retryAt: this.host.backoff.until(this.identity) };
		this.#state = { kind: "failed", failure };
		this.#lastFailure = kept.error;
		this.#withdraw(attempt);
		// Its calls and contexts get the error itself now; its stores the one copy.
		attempt.seal(cause.error, "restart", kept.error);
		// Its references follow every member on until the commits admitted before the seal adopted and published once
		// (frames included), then stop. A retry's factory and hydration wait for both (its ending), so no old commit
		// lands in a new attempt.
		const frozen = this.documents.settled().then(() => this.#stopFollowing(attempt));
		const closing = Promise.all([attempt.close(END), frozen]).then(([failures]) => {
			attempt.detach();
			attempt.releaseReferences();
			return failures;
		});
		this.host.ending(this.identity, this.#reported(closing));
		this.host.report({ kind: "object_failed", object: this.label, failure: cause });
		this.#notify();
		this.#idle();
	}

	/** A held state change must be stored by `deadline`: the timer is set for the earliest one. */
	#heldUntil(deadline: number): void {
		const flush = this.#extras?.flush;
		if (flush !== undefined && flush.deadline <= deadline) return;
		if (flush !== undefined) clearTimeout(flush.timer);
		// A foreground timer: what is held is stored before the process may exit.
		const timer = setTimeout(() => void this.#flushHeld(), Math.max(0, deadline - Date.now()));
		this.#more().flush = { deadline, timer };
	}

	/** The timer fired: every held change past its deadline is stored, and the timer set for the next one. */
	async #flushHeld(): Promise<void> {
		if (this.#extras !== undefined) this.#extras.flush = undefined;
		if (this.#state.kind === "ended") return;
		const now = Date.now();
		const jobs = [...(this.#extras?.jobs?.values() ?? NO_JOBS)];
		await Promise.all(jobs.map((records) => records.flushHeld(now)));
		const next = Math.min(...jobs.map((records) => records.nextDeadline()));
		if (Number.isFinite(next)) this.#heldUntil(next);
	}

	/**
	 * Adds `delta` to its running and finishing job runs (and `host.activity.jobs`). A new run keeps a lingering object;
	 * the last one settling on an object without references ends it as its last release would (`#idle`).
	 */
	countRuns(delta: number): void {
		this.#runs += delta;
		this.host.count("jobs", delta);
		// A run started while the object lingers keeps it, like a new reference.
		if (delta > 0) this.#stopLingering();
		if (this.#runs === 0) this.#idle();
	}

	/**
	 * Throws `invalid/cycle` when waiting for `dependency` closes a chain of waits back to this object (Q5). Every other
	 * object on the chain fails broken with the same error, so no part of a cycle waits for a retry. Counts the objects
	 * it visits (`chord.cycle.visits`). Otherwise, a dependency whose activation is in this object's chain closes a
	 * cycle through other hosts (they fail through their dependency on this one).
	 */
	assertNoCycle(dependency: Target, context: Context): void {
		const visited = new Set<Target>();
		const cycle = dependency.pathTo(this, visited);
		chordMetrics(context.telemetry.metrics).counter("chord.cycle.visits").add(visited.size);
		if (cycle === undefined) {
			const across = dependency.activationId;
			if (across === undefined || !this.chain.includes(across)) return;
			throw this.host.cycle(this.chain, across, [this.label, dependency.label]);
		}
		const error = invalid("cycle", `dependency cycle: ${[this, ...cycle].map(({ label }) => label).join(" → ")}`);
		for (const object of cycle) {
			const state = object.#state;
			if (object !== this && state.kind === "activating") {
				state.attempt.abandon({ kind: "failed", cause: { kind: "broken", error } });
			}
		}
		throw error;
	}

	/**
	 * `attempt`'s admission bound its requests: the admissions of the sealed attempts before it are let go (slice 14
	 * §2.2, rule 4).
	 */
	admitting(attempt: Attempt): void {
		this.#admissions = appended(this.#admissions ?? NO_ITEMS, attempt);
		this.#releaseSuperseded();
	}

	/**
	 * Releases the admission of every sealed attempt a later one's followed (its requests are bound: a source held only
	 * by them stays held). The last one's stays, sealed or not, until a later attempt's binds or the object ends.
	 */
	#releaseSuperseded(): void {
		const admissions = this.#admissions;
		if (admissions === undefined) return;
		const last = admissions.at(-1);
		// The list as it is now: each release takes its attempt out by replacing the list.
		for (const attempt of admissions) {
			if (attempt === last || !attempt.sealed) continue;
			attempt.releaseAdmission();
			const left = this.#admissions ?? NO_ITEMS;
			const at = left.indexOf(attempt);
			if (at !== -1) this.#admissions = left.slice(0, at).concat(left.slice(at + 1));
		}
	}

	/**
	 * The admission of `attempt` no longer says what it allowed (slice 14 §2.2, "Watch"): `verdict` is another value,
	 * a denial, or no decision (a source that failed or ended). What follows depends on where the attempt stands: the
	 * object's current attempt is sealed and a new one admits (`#rebuild`); a restart's old attempt that still drains
	 * is sealed (`#sealDraining`); the last attempt of a failed object makes the object follow a denial without
	 * running its failed factory again (`#followFailed`). An attempt a later one replaced tells nothing.
	 */
	readmit(attempt: Attempt, verdict: Verdict): void {
		const denial = verdict.kind === "deny" ? verdict.error : undefined;
		const state = this.#state;
		if ((state.kind === "live" || state.kind === "activating") && state.attempt === attempt) {
			this.#rebuild(attempt, denial);
		} else if (this.#extras?.old?.attempt === attempt && attempt.draining) {
			this.#sealDraining(attempt, denial);
		} else if (state.kind === "failed" && this.#admissions?.at(-1) === attempt) {
			this.#followFailed(attempt, verdict);
		}
	}

	/**
	 * Seals the object's attempt `attempt` at once, with no drain, and admits afresh: its running calls are rejected
	 * (`#sealAdmission`: a call that committed answers on, a denial included), nothing of it is published from here on
	 * (its holders stop following it in this flush, keeping their last values, with one failure for a denial, which the
	 * object shows at once), and it is torn down in the background. A new attempt admits, one microtask later, and a call
	 * that crossed the seal waits for it at the gate. A lingering object without holders ends instead.
	 */
	#rebuild(attempt: Attempt, denial: ChordError | undefined): void {
		if (this.#lingering !== undefined) {
			this.end();
			return;
		}
		this.#sealAdmission(attempt, denial);
		const next = this.#newAttempt();
		this.#state = { kind: "activating", attempt: next, shown: LOADING };
		if (denial !== undefined) this.#showDenied(denial);
		this.#cut(attempt);
		const closing = attempt.close(END).then((failures) => {
			attempt.detach();
			attempt.releaseReferences();
			return failures;
		});
		this.host.ending(this.identity, this.#reported(closing));
		void this.#run(next, this.host.endingOf(this.identity));
	}

	/**
	 * A restart's old attempt `attempt`, still draining, is sealed at once (its successor admits by itself): the old
	 * work on it is rejected as `#rebuild` rejects calls, and its holders leave it in this flush; a denial is shown
	 * now, not when the successor's own admission finds it. Its end (`#endOld`) goes on from here: it closes the
	 * attempt and lets its admission's requests go (never here: a reference is not released inside a batch).
	 */
	#sealDraining(attempt: Attempt, denial: ChordError | undefined): void {
		this.#sealAdmission(attempt, denial);
		if (denial !== undefined) this.#showDenied(denial);
		this.#cut(attempt);
	}

	/**
	 * A failed object follows its last attempt's admission (the factory of `attempt` broke, or it failed live): a
	 * denial is shown at once, `failed { denied }` in place of its failure, its holders keeping their last values and out
	 * of presence, and the failed factory is not run for it; another allowed value retries the object, as a wake signal
	 * does; a source that failed changes nothing.
	 */
	#followFailed(attempt: Attempt, verdict: Verdict): void {
		if (verdict.kind === "allow") {
			this.retry();
			return;
		}
		if (verdict.kind !== "deny") return;
		// Denied: no backoff, woken by the decision.
		this.host.backoff.delete(this.identity);
		this.#showDenied(verdict.error);
		this.#cut(attempt);
	}

	/**
	 * Seals `attempt` for a change of its admission: it rejects only the calls that did not commit, `forbidden/revoked`
	 * for a denial (`denial`, its `forbidden` error), `unavailable` for another value or no decision, as a provider
	 * rejects the hold's calls over a link. One whose write passed the seal fence answers with its result, whatever the
	 * change, and the new admission holds from the next call on. The attempt stays with the object while such answers
	 * are owed, so a later terminal transition (`#endSpared`) still reaches them. One whose code a reload replaced
	 * already (app code inside the reload's fate readmitted it: a routine's stop, an opener's abort) is retired at
	 * once, as the reload's commit retired the attempts spared before it.
	 */
	#sealAdmission(attempt: Attempt, denial: ChordError | undefined): void {
		attempt.sealReadmitted(
			denial === undefined
				? stackless({ code: "unavailable", message: `${this.label}: its admission changed` })
				: revoked(this.label, denial),
		);
		if (!attempt.answering) return;
		const more = this.#more();
		more.spared ??= new Set();
		more.spared.add(attempt);
		if (attempt.served !== this.served) attempt.retire(this.#reloaded());
	}

	/**
	 * Its end reaches the calls a readmission spared on its earlier attempts: those still unanswered end with `error`, as
	 * the ones on its current attempt do. A reload retires them instead (`Attempt.retire`): they end once their
	 * attempt's drain is over.
	 */
	#endSpared(error: ChordError): void {
		const spared = this.#extras?.spared;
		if (spared === undefined) return;
		this.#extras!.spared = undefined;
		for (const attempt of spared) attempt.seal(error);
	}

	/** The last answer that sealed `attempt` still owed settled: a later seal has nothing of it to end. */
	answered(attempt: Attempt): void {
		this.#extras?.spared?.delete(attempt);
	}

	/**
	 * The object shows `failed { denied }` with `denial` from now on, in place of what it shows while it activates or
	 * of its failure, and presence lists its holders no more. Its caller tells the holders (`#cut`).
	 */
	#showDenied(denial: ChordError): void {
		const error = keptError(denial);
		const shown: Failed = { kind: "failed", cause: { kind: "denied", error }, retryAt: undefined };
		const state = this.#state;
		if (state.kind === "activating") this.#state = { kind: "activating", attempt: state.attempt, shown };
		else if (state.kind === "failed") this.#state = { kind: "failed", failure: shown };
		else return;
		this.#lastFailure = error;
		this.#disallow();
	}

	/**
	 * Nothing of `attempt` is published from here on: the references that follow it leave it now, taking what the
	 * object shows (their last values, with one failure for a denial), and every holder is told.
	 */
	#cut(attempt: Attempt): void {
		const exposed = this.#exposed === attempt;
		if (exposed) this.#following = false;
		this.#notify();
		if (exposed) this.#exposed = undefined;
	}

	/**
	 * An admitted object is denied, the one place every denial it shows passes (a rebuild's, a parked successor's, a
	 * failed object's): presence lists its holders no more, until its next allow (§19). The calls a readmission spared
	 * answer on: they committed.
	 */
	#disallow(): void {
		this.#granted = NO_GRANTS;
		// A holder of a version its provider no longer binds or refuses a member waits for one that serves it: the denial
		// is no answer for it (F3, G1). Its last holders gone, it ends as at their release, once the caller told the rest.
		if (this.#unbindUnfit((holder) => this.#unfit(holder))) queueMicrotask(() => this.#idle());
		if (!this.#allowed) return;
		this.host.unreferenced(this, this.#holders, this.#context);
		this.#allowed = false;
	}

	/** Its parked attempt waits for `dependencies` (none once it leaves parking): the waits a cycle check follows. */
	waitsFor(dependencies: readonly Dependency[]): void {
		this.#waitingFor = dependencies;
	}

	/**
	 * A dependency of its current attempt changed (its state, or its first outcome): a parked attempt checks again; an
	 * attempt past its dependency check ignores it (R18 after live), and so does any other state.
	 */
	dependencyMoved(): void {
		const state = this.#state;
		if (state.kind === "activating") state.attempt.dependencyMoved();
	}

	/**
	 * Its attempt `attempt` is parked showing `shown` (`loading` or `failed { waiting }`): holders are told when that
	 * changed (a cause compared by value). `firstPass`: no blocker here is still without its first outcome, so this
	 * object has its first outcome now.
	 */
	parked(attempt: Attempt, shown: RefState, firstPass: boolean): void {
		const state = this.#state;
		if (state.kind !== "activating" || state.attempt !== attempt) return;
		if (!sameState(state.shown, shown)) {
			const kept = keptState(shown);
			this.#state = { kind: "activating", attempt, shown: kept };
			if (kept.kind === "failed") {
				this.#lastFailure = kept.cause.error;
				// A restart's successor parked on a failure: the old attempt's kept contributions leave (F-c).
				this.#dropKept();
				if (kept.cause.kind === "denied") this.#disallow();
			}
			this.#notify();
		}
		if (firstPass) this.#settleFirstOutcome();
		// A park may close a cycle with a wait of old work (rule 6).
		this.host.reloadCycles.recheck();
	}

	/** Its attempt `attempt` left parking for its own steps: it shows `loading` until its outcome. */
	unparked(attempt: Attempt): void {
		const state = this.#state;
		if (state.kind !== "activating" || state.attempt !== attempt) return;
		if (!sameState(state.shown, LOADING)) this.parked(attempt, LOADING, false);
	}

	/** The contributions a restart kept for its successor leave the tables (F-c): it will not take them over now. */
	#dropKept(): void {
		const kept = this.#extras?.kept;
		if (kept === undefined) return;
		if (this.#extras !== undefined) this.#extras.kept = undefined;
		this.#withdraw(kept);
	}

	/**
	 * Ends the object (once): sealed now, its holders and running calls told `error` (`released` by default), torn down
	 * in the background with reason `end`, close failures reported.
	 */
	end(error: ChordError = this.ended()): void {
		const teardown = this.#seal({ kind: "end", error });
		if (teardown.kind !== "none") this.host.ending(this.identity, this.#reported(this.#tearDown(teardown, END)));
	}

	/**
	 * Ends the object for `host.close`: sealed now; returns its teardown (reason `close`), which the host runs once every
	 * object is sealed, so no reference it releases starts an ending in the background.
	 */
	stop(): () => Promise<CloseFailed[]> {
		const teardown = this.#seal({ kind: "end", error: this.ended() });
		return () => this.#tearDown(teardown, CLOSE);
	}

	/**
	 * Ends the object because a reload removed its type (slice 7b §4): as `end` (natives close with reason `end`,
	 * running calls' callers rejected `released`, handlers drained), but its holders' requests are not ended: they wait
	 * unbound with `cause` (`not_served`), references with their last values, until the next object of its identity
	 * binds them (`Removal`).
	 */
	remove(cause: FailureCause): void {
		const teardown = this.#seal({ kind: "removed", error: this.ended(), cause });
		// Sealed, it owns its teardown whatever dropping its column sets does.
		try {
			this.unbindSets();
		} finally {
			if (teardown.kind !== "none") this.host.ending(this.identity, this.#reported(this.#tearDown(teardown, END)));
		}
	}

	/**
	 * The column sets its tables exposed are served no more (slice 14 §5): reads over them fail `unavailable`. A
	 * table's owner has empty params, so it lives as long as its host serves its type; it leaves in two ways. An
	 * object whose type a reload removed drops its sets at its seal, so another object may bind the name at once (a
	 * reload moving a set to another plugin's table ends this object and starts that one in one commit; this object's
	 * teardown runs later). A closing host drops them when every object is torn down: the readers end with their
	 * objects, not on a read that failed because its publisher was torn down first.
	 */
	unbindSets(): void {
		const reads = this.host.store?.reads;
		for (const set of reads?.boundBy(this) ?? []) reads!.unbind(set, this);
	}

	/**
	 * Takes its reload fate with its new served type (after the reload's commit), decided from where it stands now, not
	 * at staging: the fates before it may have moved it (an `end` fate that removed its admission's source rebuilds it,
	 * or ends it while it lingers). A live object restarts with `requests`, its new factory's as staging recorded them; an
	 * object that ended has nothing to start (the next object of its identity starts on the new code); any other is
	 * retried. Returns what it did, with the new attempt, whose first dependency check the reload's report waits for (a
	 * retry's).
	 */
	reload(served: Served, requests: readonly Request[]): ReloadStart {
		if (this.#state.kind === "ended") return ENDED_START;
		// Its members per version stay: the previous version's are mapped once the new attempt goes live.
		this.served = served;
		this.#reloadDemand();
		// New code replaces the code the calls a readmission spared run on: each ends once its sealed attempt's drain is
		// over (at once when it is), so one that finishes within it still answers. A call a readmission spares on a
		// restart's old attempt later drains with it and ends at its seal (`#endOld`).
		if (this.#extras?.spared !== undefined) {
			const reloaded = this.#reloaded();
			for (const attempt of this.#extras.spared) attempt.retire(reloaded);
		}
		const start = this.#takeFate(requests, this.#attempts);
		if (start.kind !== "ended") start.attempt.startedByReload();
		return start;
	}

	/**
	 * Restarts or retries it as it stands now; `made` is its attempt count when the fate started. App code runs inside
	 * (a routine's abort listener when the routines stop, an opener's when an attempt is sealed, a holder's when it is
	 * told) and may move it: release its last hold (it ends), or readmit it (a rebuild). Whatever moved it owns what it
	 * moved (the ownership table, design §21), and the fate is taken again from where it stands, never over it: an ended
	 * object starts nothing, and an attempt made since the fate started is on the new code already, its retry.
	 */
	#takeFate(requests: readonly Request[], made: number): ReloadStart {
		const state = this.#state;
		switch (state.kind) {
			case "ended":
				return ENDED_START;
			case "live":
				return this.#restart(state, requests, made);
			case "activating":
				if (this.#attempts > made) return { kind: "retried", attempt: state.attempt };
				return this.#retryActivating(state, requests, made);
			default: {
				this.host.backoff.skip(this.identity);
				// Waiting or failed: `attempt()` starts one.
				const attempt = this.attempt()!;
				return this.#current(attempt) ? { kind: "retried", attempt } : this.#takeFate(requests, made);
			}
		}
	}

	/**
	 * A restart (decision "Reload restarts every affected object; old work finishes on old code") of its live attempt:
	 * its routines stop, new calls wait at the gate, old work runs on the old attempt, and consumers whose version it
	 * binds see it live; its contributions stay (until its seal with natives, F-b; until its successor is live without,
	 * F-c). It is sealed once its successor's recorded requests are ready and its calls, routed old work included,
	 * drained, bounded by the reload drain bound; then its natives close with reason `reload` and the successor, a new
	 * instance (D4), runs its factory. Readiness and successor start once every fate of the reload started
	 * (`startSuccessor`). The routines stop while the live object still owns everything; the old attempt's end
	 * (`#endOld`) and the hold of its references for the successor (`#handOver`) are owned before any holder is told.
	 */
	#restart(
		live: Extract<ObjectState, { readonly kind: "live" }>,
		requests: readonly Request[],
		made: number,
	): ReloadStart {
		const old = live.attempt;
		old.stopRoutines();
		if (this.#state !== live) return this.#takeFate(requests, made);
		this.#more().old = { kind: "old", attempt: old };
		old.beginDrain();
		if (!old.opensNatives) this.#more().kept = old;
		this.#instance = uuidv7();
		const attempt = this.#replace();
		const shows = (cause: FailureCause | undefined): void => this.#readinessShown(attempt, cause);
		const readiness = new Readiness(this.host, this.#caller(), requests, shows, this.#context);
		this.#more().readiness = readiness;
		const due = Date.now() + this.host.timeouts.reload;
		const ended = this.#endOld(old, readiness, due);
		this.host.ending(this.identity, this.#reported(ended));
		const ending = this.host.endingOf(this.identity);
		this.#handOver(ended, () => {
			old.releaseReferences();
			readiness.release();
			if (this.#extras?.readiness === readiness) this.#extras.readiness = undefined;
		});
		this.#more().startSuccessor = () => this.#startRestarted(attempt, readiness, ended, ending);
		this.#notify();
		return this.#current(attempt) ? { kind: "restarted", attempt } : this.#takeFate(requests, made);
	}

	/** Whether `attempt` is still its current attempt, activating (app code it ran since may have moved it). */
	#current(attempt: Attempt): boolean {
		const state = this.#state;
		return state.kind === "activating" && state.attempt === attempt;
	}

	/**
	 * Keeps holds for its next attempt (`Handover`): `release` runs once `ended` settled and its current attempt took its
	 * own requests (`dependenciesTaken`) or it ended.
	 */
	#handOver(ended: Promise<unknown>, release: () => void): void {
		const handover: Handover = { release, ended: false, taken: false };
		const more = this.#more();
		more.handovers = appended(more.handovers ?? NO_HANDOVERS, handover);
		void ended.then(() => {
			handover.ended = true;
			this.#releaseHandovers();
		});
	}

	/**
	 * Its attempt `attempt` bound its factory's requests, or it was denied or failed (it takes nothing more): the holds
	 * kept for it may go.
	 */
	dependenciesTaken(attempt: Attempt): void {
		if (!this.#current(attempt)) return;
		const handovers = this.#extras?.handovers;
		if (handovers === undefined) return;
		for (const handover of handovers) handover.taken = true;
		this.#releaseHandovers();
	}

	/** Releases the holds kept whose owner ended and whose next attempt took its own. */
	#releaseHandovers(): void {
		const handovers = this.#extras?.handovers;
		if (handovers === undefined) return;
		const due = handovers.filter((handover) => handover.ended && handover.taken);
		if (due.length === 0) return;
		const left = handovers.filter((handover) => !due.includes(handover));
		this.#extras!.handovers = left.length === 0 ? undefined : left;
		// A release may end a dependency, whose end reaches back here: the list is settled first.
		for (const handover of due) handover.release();
	}

	/**
	 * Ends a restart's old attempt: once its successor's requests are ready and its calls drained (routed old work joins
	 * while the drain runs; a call a readmission spared on it drains with them and ends at its seal), by `due`; sealed
	 * (in-memory job runs end `aborted { reload }`), its references take their last values once its admitted commits
	 * published (a store write is not a running call's promise), its natives close with reason `reload`.
	 */
	async #endOld(old: Attempt, readiness: Readiness, due: number): Promise<CloseFailed[]> {
		await readiness.ready(due);
		await old.drainCalls(due);
		// With natives its contributions leave at the seal (F-b); without, they stay for its successor (F-c), unless a
		// failure dropped them already.
		if (old.opensNatives) this.#withdraw(old);
		old.seal(this.#reloaded(), "reload");
		this.#releaseSuperseded();
		// Sealed, it is no longer the instance its holders bind (`instance`, `stateFor`): a hold waiting for a window
		// slot unbinds now, before an `ack` could bind it to nothing; bound holds and references follow it on until it
		// stopped changing.
		this.#notify();
		await this.documents.settled();
		this.#stopFollowing(old);
		const failures = await old.close(RELOAD);
		old.detach();
		return failures;
	}

	/** Starts a restart's readiness and its successor, once every fate of the reload started (its served types are new). */
	startSuccessor(): void {
		const start = this.#extras?.startSuccessor;
		if (this.#extras !== undefined) this.#extras.startSuccessor = undefined;
		start?.();
	}

	/**
	 * Binds the readiness, whose failures the successor shows until the old attempt ended (`#readinessShown`), and runs
	 * the successor after `ending` (the old attempt's references go with the restart's handover: `#handOver`).
	 */
	#startRestarted(
		attempt: Attempt,
		readiness: Readiness,
		ended: Promise<unknown>,
		ending: Promise<void> | undefined,
	): void {
		this.#more().showsReadiness = attempt;
		// Before the successor's own steps (`ending` settles after `ended`): its own checks show what it waits for then.
		void ended.then(() => {
			if (this.#extras?.showsReadiness === attempt) this.#extras.showsReadiness = undefined;
		});
		readiness.start();
		void this.#run(attempt, ending);
	}

	/** What a restart's readiness finds now: a failed request the successor waits for, if any (the report's). */
	get readinessCause(): FailureCause | undefined {
		return this.#extras?.readiness?.cause;
	}

	/**
	 * A restart's readiness found `cause` (a failed request), or none any more: while the old attempt has not ended, the
	 * successor `attempt` shows it (new calls get the cause, consumers see the failure; old work still runs on the old
	 * attempt), and shows `loading` again once the request recovered. Its kept contributions stay: only the successor's
	 * own failure or park drops them (F-c).
	 */
	#readinessShown(attempt: Attempt, cause: FailureCause | undefined): void {
		const state = this.#state;
		if (this.#extras?.showsReadiness !== attempt || state.kind !== "activating" || state.attempt !== attempt) return;
		const shown: RefState = cause === undefined ? LOADING : { kind: "failed", cause, retryAt: undefined };
		if (sameState(state.shown, shown)) return;
		const kept = keptState(shown);
		this.#state = { kind: "activating", attempt, shown: kept };
		if (kept.kind === "failed") this.#lastFailure = kept.cause.error;
		this.#notify();
		this.host.reloadCycles.recheck();
	}

	/** Whom its own requests act as: the host for a local object, its principal for a remote one. */
	#caller(): Caller {
		const { host, served, principal } = this;
		return { principal: served.kind === "remote" ? principal : host.principal, incarnation: host.incarnation };
	}

	/**
	 * A reload retries an object whose attempt `state` activates (slice 7b §9, decision 1): the attempt is sealed (its
	 * natives close with reason `reload`), and a new one runs on the new code. A parked attempt is replaced in one
	 * handover (it opened nothing: the new attempt runs at once, and its references go once the next attempt took its
	 * own, M§3.9); an attempt in its own steps is closed first, the new one activating after that teardown. The seal
	 * runs app code (its openers' abort listeners): what moved the object then owns the old attempt, and the fate is
	 * taken again.
	 */
	#retryActivating(
		state: Extract<ObjectState, { readonly kind: "activating" }>,
		requests: readonly Request[],
		made: number,
	): ReloadStart {
		const { attempt: old } = state;
		const parked = old.isParked;
		const ending = this.host.endingOf(this.identity);
		old.seal(this.#reloaded(), "reload");
		if (!this.#current(old)) return this.#takeFate(requests, made);
		const attempt = this.#replace();
		const closed = this.#closeReplaced(old);
		// A parked attempt's close is the identity's ending, its references are not: they go with the handover, once the
		// next attempt took its own, and an attempt waits for the endings, so an ending that waited for them would wait
		// for itself. Any other attempt's references go with its close.
		if (parked) this.#handOver(closed, () => old.releaseReferences());
		const closing = parked
			? closed
			: closed.then((failures) => {
					old.releaseReferences();
					return failures;
				});
		this.host.ending(this.identity, this.#reported(closing));
		// A parked attempt's successor waits for no teardown of it; any other's waits for its close.
		const before = parked ? ending : this.host.endingOf(this.identity);
		this.#notify();
		if (!this.#current(attempt)) return this.#takeFate(requests, made);
		void this.#run(attempt, before);
		return { kind: "retried", attempt };
	}

	/** Closes an attempt a reload replaced (reason `reload`) and detaches it; its references are its caller's. */
	async #closeReplaced(old: Attempt): Promise<CloseFailed[]> {
		const failures = await old.close(RELOAD);
		old.detach();
		return failures;
	}

	/**
	 * A new attempt replacing the current one, its holders not told yet: its caller owns the old attempt's end first,
	 * then tells them (`#notify`), then starts it (`#run`) after what it waits for.
	 */
	#replace(): Attempt {
		const attempt = this.#newAttempt();
		this.#state = { kind: "activating", attempt, shown: LOADING };
		return attempt;
	}

	/** Its next attempt, its activation span linked to the trigger of the last (or its first trigger). */
	#newAttempt(): Attempt {
		return new Attempt(this, this.#context, { trigger: this.#trigger, attempt: ++this.#attempts });
	}

	/** The `released` error of an attempt a reload replaced. */
	#reloaded(): ChordError {
		return stackless({ code: "released", reason: "ended", message: `${this.label}: replaced by a reload` });
	}

	/** Its extras, made by the first feature that needs one (all of them start undefined). */
	#more(): ObjectExtras {
		this.#extras ??= {
			jobs: undefined,
			firstOutcome: undefined,
			flush: undefined,
			wakes: undefined,
			old: undefined,
			kept: undefined,
			readiness: undefined,
			showsReadiness: undefined,
			startSuccessor: undefined,
			gateWaits: undefined,
			changed: undefined,
			lists: undefined,
			demand: undefined,
			spared: undefined,
			handovers: undefined,
		};
		return this.#extras;
	}

	/** The `released` error of this object. */
	ended(): ChordError {
		return stackless({ code: "released", reason: "ended", message: `${this.label}: ended` });
	}

	/** Runs `attempt`'s activation once `ending` (its predecessors' teardowns, if any) finished; takes its outcome. */
	async #run(attempt: Attempt, ending: Promise<void> | undefined): Promise<void> {
		const outcome = await attempt.activate(ending);
		// Its first activation was its creator's work; nothing after it is (§8): it keeps no more of its creator.
		this.#context.cut();
		this.#trigger = attempt.activationSpan ?? this.#trigger;
		// The object may have ended after the activation's last step.
		if (this.#state.kind !== "activating" || this.#state.attempt !== attempt) {
			attempt.activated({ kind: "ended" });
			return;
		}
		switch (outcome.kind) {
			case "live":
				this.#wentLive(attempt);
				attempt.activated(outcome);
				return;
			case "failed":
				// Its own (the identity checked above): it takes nothing more, also at its ready timeout (an abandonment), so
				// the holds a reload kept for it go; a superseded attempt never gets here.
				this.dependenciesTaken(attempt);
				this.#failed(attempt, outcome.cause);
				attempt.activated({ ...outcome, retryAt: this.host.backoff.until(this.identity) });
				return;
			case "ended":
				attempt.activated(outcome);
		}
	}

	#wentLive(attempt: Attempt): void {
		if (this.#extras?.wakes !== undefined) this.#extras.wakes.during = undefined;
		// Before the new instance is shown: holders of a version its provider does not bind leave with their last values,
		// which their references take from the instance shown so far.
		const unbound = this.#unbindUnfit((holder) => this.#unfit(holder));
		this.#state = { kind: "live", attempt };
		this.#granted = attempt.granted;
		this.#exposed = attempt;
		this.#following = true;
		if (!this.#allowed) {
			// An admitted object's first allow, or its first since a denial: presence lists its holders from now on (§19).
			this.#allowed = true;
			this.#holders.forEach((holder) => {
				this.host.referenced(this, holder, this.#context);
			});
		}
		const { contributions } = attempt;
		// A restart's kept contributions leave in the batch the new ones enter (F-c), so no reader sees a gap.
		const leaving = this.#extras?.kept?.contributions ?? NO_CONTRIBUTIONS;
		if (this.#extras !== undefined) this.#extras.kept = undefined;
		// In the registries' tables before anyone sees it live (a getter released now reads them recomposed).
		if (contributions.length > 0 || leaving.length > 0) {
			this.host.batch.within(() => {
				for (const contribution of leaving) contribution.record.remove(contribution);
				for (const contribution of contributions) contribution.record.add(contribution);
			}, this.#context);
			// Contributions entering a registry nobody serves are reported as at a publication.
			for (const contribution of contributions) contribution.record.reportUndeclared();
		}
		this.#lastFailure = undefined;
		this.host.wentLive(this);
		// Its references move to the new instance (one frame each); holds get a fresh `bound`.
		this.#notify();
		this.#settleFirstOutcome();
		attempt.live();
		this.#takeJobs(attempt);
		// Its last holders may have left for their version: it ends as at their release.
		if (unbound) this.#idle();
	}

	/**
	 * After `attempt` went live: the jobs it does not declare block their runs (slice 7b §8); after a reload, the blocked
	 * runs of the jobs it declares are retried.
	 */
	#takeJobs(attempt: Attempt): void {
		const jobs = this.#extras?.jobs;
		if (jobs === undefined || jobs.size === 0) return;
		const reloaded = attempt.reloadStarted;
		for (const [name, records] of jobs) {
			if (!attempt.declaresJob(name)) records.undeclare();
			else if (reloaded) void records.retryBlocked(this.#context);
		}
	}

	/**
	 * Its holders `check` finds unfit (`#unfit`: a version its provider does not bind, a reload dropped it, slice 7b §6,
	 * or of which it refuses a member, `contract_mismatch`) leave it: they wait unbound `version` (`failed { waiting }`),
	 * references with their last values, until a publication serves their version again. The object and its other
	 * holders stay.
	 */
	#unbindUnfit(check: (holder: Holder) => ChordError | undefined): boolean {
		let unfit: [Holder, ChordError][] | undefined;
		this.#holders.forEach((holder) => {
			const error = check(holder);
			if (error === undefined) return;
			unfit ??= [];
			unfit.push([holder, error]);
		});
		if (unfit === undefined) return false;
		for (const [holder] of unfit) {
			this.#holders.delete(holder);
			this.#extras?.demand?.released(holder);
		}
		this.host.unreferenced(
			this,
			unfit.map(([holder]) => holder),
			this.#context,
		);
		for (const [holder, error] of unfit) this.#unbound(holder, error);
		return true;
	}

	/** Whether a holder of `version` holds it. */
	#heldAt(version: number): boolean {
		return this.#holders.some((holder) => holder.contract.version === version);
	}

	/**
	 * Why `holder` cannot bind to its served provider: its version is not one the provider binds, or the provider
	 * refuses a member of it (`contract_mismatch`); `undefined` when it binds.
	 */
	#unfit(holder: Holder): ChordError | undefined {
		const { contract, provider } = this.served;
		const { version, fingerprint } = holder.contract;
		if (binds(provider, version, fingerprint)) return refusal(this.served, version);
		return new ChordError({ code: "contract_mismatch", message: `${contract.name} v${version} is not served here` });
	}

	/**
	 * The member of `holder`'s older version that its served provider, binding it, refuses (`contract_mismatch`); none
	 * while a restart's open old attempt serves that version (old work's getters use it, as consumers of it do).
	 */
	#refusedBy(holder: Holder): ChordError | undefined {
		const { version, fingerprint } = holder.contract;
		if (!binds(this.served.provider, version, fingerprint) || this.oldServes(version, fingerprint)) return undefined;
		return refusal(this.served, version);
	}

	/**
	 * `holder` (no longer held) waits unbound with `error` (`failed { waiting }`) until a publication fits it.
	 */
	#unbound(holder: Holder, error: ChordError): void {
		const cause: FailureCause = { kind: "waiting", error };
		holder.removed({ cause, host: this.host, params: this.checkedParams, context: this.#context });
	}

	/**
	 * Records a failed attempt: reported, torn down in the background (reason `end`), its references released once its
	 * natives closed, its holders told. Transient: a backoff window, whose end is the failure's `retryAt`; broken: no
	 * automatic retry.
	 */
	#failed(attempt: Attempt, cause: FailureCause): void {
		this.#dropKept();
		const wokenBy = this.#extras?.wakes?.during === attempt;
		if (this.#extras?.wakes !== undefined) this.#extras.wakes.during = undefined;
		if (cause.kind === "transient") this.host.backoff.failed(this.identity);
		else this.host.backoff.delete(this.identity);
		// Kept as its state as an inert copy; `onError` gets the original.
		const kept = keptCause(cause);
		const failure: Failed = { kind: "failed", cause: kept, retryAt: this.host.backoff.until(this.identity) };
		this.#state = { kind: "failed", failure };
		this.#lastFailure = kept.error;
		attempt.seal(this.ended());
		const closing = attempt.close(END).then((failures) => {
			attempt.detach();
			// Released once its natives closed (a close may use them, §6, §13).
			attempt.releaseReferences();
			return failures;
		});
		this.host.ending(this.identity, this.#reported(closing));
		this.host.report({ kind: "activation_failed", object: this.label, failure: cause });
		// A holder of a version its provider refuses a member waits for a publication, as a fresh hold does (`hold`); one
		// of a version it no longer binds sees the failure, as on main.
		this.#unbindUnfit((holder) => this.#refusedBy(holder));
		this.#notify();
		this.#settleFirstOutcome();
		// Job runs kept it while it activated; failed, they keep it no longer.
		this.#idle();
		// A wake signal arrived while it activated: it retries it now.
		if (wokenBy) this.retry();
	}

	/**
	 * A wake signal's new value (inside its batch): retries a failed object (after the batch: a factory may not run in
	 * one), remembered while it activates, ignored while live and when its own contributions' leaving made it.
	 */
	#wake(): void {
		const state = this.#state;
		// Called by its wakes only.
		const wakes = this.#extras!.wakes!;
		if (state.kind === "activating") {
			// While parked its dependencies decide (dependency model §3.8).
			if (!state.attempt.isParked) wakes.during = state.attempt;
			return;
		}
		if (state.kind !== "failed" || wakes.leaving) return;
		queueMicrotask(() => this.retry());
	}

	/**
	 * The live attempt `attempt` leaves the registries' tables (it fails or ends), inside a batch; a composition this
	 * leaving makes wakes no wake signal of this object.
	 */
	#withdraw(attempt: Attempt): void {
		const { contributions } = attempt;
		if (contributions.length === 0) return;
		const { batch } = this.host;
		const wakes = this.#extras?.wakes;
		batch.within(() => {
			if (wakes !== undefined) {
				wakes.leaving = true;
				batch.flushing(() => {
					wakes.leaving = false;
				});
			}
			for (const contribution of contributions) contribution.record.remove(contribution);
		}, this.#context);
	}

	/**
	 * `attempt`, the instance shown, stopped changing (a live failure's admitted commits published, a restart's old
	 * attempt sealed): its references take their last values from it, holds leave it, and the object lets it go (a
	 * reference made later never attached to it: it takes nothing from it).
	 */
	#stopFollowing(attempt: Attempt): void {
		if (this.#extras?.old?.attempt === attempt) this.#extras.old = undefined;
		if (this.#exposed !== attempt || !this.#following) return;
		this.#following = false;
		this.#notify();
		// Its references took their values (`#notify` retargets them at once): a failed object keeps no ended instance.
		this.#exposed = undefined;
	}

	/** Tells every holder that the state changed: references first follow what it shows now (`followed`). */
	#notify(): void {
		this.#wakeGate();
		const holders = this.#holders.snapshot();
		// In one batch when some reference's members move (one frame each, a diamond over several sees one change); no
		// commit at all for references that used none (activation churn).
		const retarget = (): void => {
			for (const holder of holders) holder.retarget();
		};
		if (holders.some((holder) => holder.following)) this.host.batch.within(retarget, this.#context);
		else retarget();
		for (const holder of holders) holder.moved();
	}

	/** Calls waiting at the gate check the state again. */
	#wakeGate(): void {
		this.#extras?.changed?.resolve();
		if (this.#extras !== undefined) this.#extras.changed = undefined;
	}

	/**
	 * Marks the object ended: forgotten by the host, waits rejected, references to it ended with `error` (and gone from
	 * its type's presence), its job runs ended (signals fired, waiters rejected), its transactions refused, its attempt
	 * sealed. Returns what is left to tear down; it releases nothing itself.
	 */
	#seal(ending: Ending): Teardown {
		const { error } = ending;
		const state = this.#state;
		if (state.kind === "ended") return { kind: "none" };
		// Kept for its holders and late callers, its attempts' abandonment and their jobs' seal: one inert copy.
		const kept = keptError(error);
		// A restart's teardown (its old attempt's end) finishes before this one (they share its documents).
		const previous = this.host.endingOf(this.identity);
		// Its ending rejects the callers of a restart's old attempt too, at once, and of calls a readmission spared; that
		// attempt's end closes it.
		this.#extras?.old?.attempt.seal(error, "restart", kept);
		this.#endSpared(error);
		this.#dropKept();
		this.#extras?.readiness?.release();
		// Ended: no attempt of it takes anything any more; the holds kept for one go once what they belong to ended.
		for (const handover of this.#extras?.handovers ?? NO_HANDOVERS) handover.taken = true;
		this.#releaseHandovers();
		if (this.#extras !== undefined) this.#extras.readiness = undefined;
		if (this.#extras !== undefined) this.#extras.showsReadiness = undefined;
		if (this.#extras !== undefined) this.#extras.startSuccessor = undefined;
		this.#state = { kind: "ended", ended: { kind: "ended", error: kept } };
		this.#context.cut();
		this.#wakeGate();
		for (const records of this.#extras?.jobs?.values() ?? NO_JOBS) records.end(error);
		const flush = this.#extras?.flush;
		if (flush !== undefined) clearTimeout(flush.timer);
		if (this.#extras !== undefined) this.#extras.flush = undefined;
		this.documents.seal();
		this.#stopLingering();
		this.#extras?.wakes?.stop();
		this.host.forget(this);
		// An object of the start barrier's cohort that ends before its first outcome settles it as ended.
		this.#settleFirstOutcome();
		// Sealed: its instance stops changing; its references take their last values from it.
		this.#following = false;
		// Its attempt's contexts abort before its references end: a call's context links both, and a transaction its
		// end cancels then finds the attempt's end as what aborted it, not its caller's (ERNDL-1190). The seal below
		// finishes the attempt's end.
		if (state.kind === "activating" || state.kind === "live")
			state.attempt.abandon({ kind: "ended", error }, { kind: "ended", error: kept });
		const holders = this.#holders.snapshot();
		this.#holders.clear();
		this.host.unreferenced(this, holders, this.#context);
		// Its type removed: its references wait with their last values, which they take from the instance shown (still
		// here); otherwise they end with it.
		const removal: Removal | undefined =
			ending.kind === "removed"
				? { cause: ending.cause, host: this.host, params: this.checkedParams, context: this.#context }
				: undefined;
		for (const holder of holders) {
			if (removal === undefined) holder.end(error);
			else holder.removed(removal);
		}
		this.#exposed = undefined;
		// A failed attempt is closed (or closing) since it failed.
		if (state.kind === "waiting" || state.kind === "failed") return { kind: "end", previous };
		if (state.kind === "live") this.#withdraw(state.attempt);
		state.attempt.seal(error, "restart", kept);
		return { kind: "close", attempt: state.attempt, previous };
	}

	/**
	 * The last holder of `version` left: the shown instance's shared mapping for it goes (Opus F2), so a long-lived
	 * object keeps no mapped value nobody reads.
	 */
	#dropUnheld(version: number): void {
		if (this.#heldAt(version)) return;
		this.#exposed?.dropVersion(version);
	}

	/**
	 * A remote object or a local one with params ends once it has no references and no running or finishing job runs:
	 * a live one once its type's `linger` passed without a new reference, any other at once.
	 */
	#idle(): void {
		const kind = this.#state.kind;
		// A run waiting for a live attempt keeps its object only while one is live or activating.
		const running = this.#runs > 0 && (kind === "live" || kind === "activating");
		const kept = this.#holders.size > 0 || running || (this.served.kind === "local" && this.served.hostLifetime);
		if (kept || this.#state.kind === "ended" || this.#lingering !== undefined) return;
		if (this.#state.kind !== "live" || this.served.linger === 0) {
			this.end();
			return;
		}
		// A new holder clears the timer (`hold`), so an expiry finds none.
		this.#lingering = setTimeout(() => {
			this.#stopLingering();
			this.end();
		}, this.served.linger);
		this.host.count("lingering", 1);
	}

	/** Its linger timer stops (a new holder, its expiry, its end): no longer counted as lingering. */
	#stopLingering(): void {
		if (this.#lingering === undefined) return;
		clearTimeout(this.#lingering);
		this.#lingering = undefined;
		this.host.count("lingering", -1);
	}

	/**
	 * Once the previous teardowns finished (a failed attempt's closes may read the documents): drains and closes a
	 * sealed attempt, then releases its references (after the closes, which may use them), then waits for an admitted
	 * commit step to adopt and drops the documents and job runs. Resolves with the closes that threw.
	 */
	async #tearDown(teardown: Teardown, reason: NativeCloseReason): Promise<CloseFailed[]> {
		if (teardown.kind === "none") return [];
		await teardown.previous;
		const failures = teardown.kind === "close" ? await teardown.attempt.close(reason) : [];
		if (teardown.kind === "close") {
			teardown.attempt.detach();
			teardown.attempt.releaseReferences();
		}
		// Last, as its references: nothing of it is admitted any more.
		const admissions = this.#admissions ?? NO_ITEMS;
		this.#admissions = undefined;
		for (const attempt of admissions) attempt.releaseAdmission();
		await this.documents.settled();
		this.documents.end();
		this.host.store?.claims.release(this);
		for (const records of this.#extras?.jobs?.values() ?? NO_JOBS) records.drop();
		if (this.#extras !== undefined) this.#extras.jobs = undefined;
		return failures;
	}

	/** Reports the close failures of a teardown nobody waits for. */
	async #reported(closing: Promise<CloseFailed[]>): Promise<void> {
		for (const failure of await closing) this.host.report(failure);
	}

	/**
	 * The live attempt, or a restart's open old attempt (its consumers saw it live); `not_ready` before the object went
	 * live and while it activates again, the cause while failed, `released` once it ended.
	 */
	#live(): Attempt {
		const serving = this.#serving();
		if (serving.kind === "live" || serving.kind === "old") return serving.attempt;
		throw serving.error;
	}

	/**
	 * The attempt serving its members, by its state: the live one, or a restart's open old attempt while its successor
	 * activates; `failed` (ended, or failed with its cause) or `loading` (waiting, activating) when none serves.
	 */
	#serving(): Serving {
		const state = this.#state;
		// The live state itself, or the old attempt's record: calls reach their attempt through here, with nothing made
		// per call.
		if (state.kind === "live") return state;
		const old = this.#openOld();
		if (old !== undefined && state.kind === "activating") return old;
		if (state.kind === "ended") return { kind: "failed", error: this.ended() };
		if (state.kind === "failed") return { kind: "failed", error: state.failure.cause.error };
		return { kind: "loading", error: this.#notLiveYet() };
	}

	#notLiveYet(): ChordError {
		return new ChordError({ code: "not_ready", message: `${this.label}: not live yet` });
	}

	/** The settlement of its first outcome (once): dependents parked on it check their first pass again. */
	#settleFirstOutcome(): void {
		if (this.#hasFirstOutcome) return;
		this.#hasFirstOutcome = true;
		this.#extras?.firstOutcome?.resolve();
		if (this.#extras !== undefined) this.#extras.firstOutcome = undefined;
		this.#holders.forEach((holder) => {
			holder.dependent?.dependencyMoved();
		});
	}

	/** The chain of waits from this activation to `target` (see `Target`), through its parked attempt's dependencies. */
	pathTo(target: ChordObject, visited: Set<Target>): ChordObject[] | undefined {
		if (this === target) return [this];
		visited.add(this);
		for (const dependency of this.#waitingFor) {
			const next = dependency.kind === "reference" ? dependency.binding.target : undefined;
			if (next === undefined || visited.has(next)) continue;
			const rest = next.pathTo(target, visited);
			if (rest !== undefined) return [this, ...rest];
		}
		return undefined;
	}
}

/** Whether two states of a reference say the same: the same object, or failures with the same cause (by value). */
function sameState(a: RefState, b: RefState): boolean {
	if (a === b) return true;
	return a.kind === "failed" && b.kind === "failed" && a.retryAt === b.retryAt && sameCause(a.cause, b.cause);
}
