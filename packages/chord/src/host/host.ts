// Hosts (§3): `createHost`, loading facets and the start barrier, links to children, the parent (connected again after
// a drop) and routes, the origins it relays holds for, getting and holding references as a principal, the heartbeat
// of every link, revocation (§4), presence (§19) and keep-alive counts, registries and root scopes (slice 8), reloads
// (staging, the commit, each object's fate, the report; old work and its reload cycles), closing; one batch per host,
// the backoff map and the endings new instances wait for.

import {
	NOOP_TELEMETRY_CONTEXT,
	type SpanAttributes,
	type TelemetryContext,
	type TelemetrySpan,
} from "@earendil-works/pi-telemetry";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	withAbortSignal,
	withoutAbortSignal,
	withTelemetry,
} from "../context/index.ts";
import type { Address, Contract, FollowedName, HostKind, ParamsOf } from "../contracts/index.ts";
import { contractData, joinKey, type Params } from "../contracts/internal.ts";
import { ChordError, type FailureCause, type Principal, type PrincipalKeyFunction } from "../data/index.ts";
import {
	asChordError,
	binds,
	canonicalJson,
	checkParams,
	handedOut,
	identityKey,
	invalid,
	keptError,
	principalJson,
	principalKey,
	stackless,
} from "../data/internal.ts";
import type { TransactionCancelled } from "../documents/internal.ts";
import type { JsonValue } from "../json.ts";
import { binaryCodec, type Codec, type Compression, type Link, type PartLimits } from "../link/index.ts";
import { linkLimits, type WireAddress } from "../link/internal.ts";
import type { Registry, RegistryValue } from "../registries/index.ts";
import type { RegistryValueSource } from "../registries/internal.ts";
import { type RegistryContribution, type RegistryError, RegistryRecord, usable } from "../registries/internal.ts";
import {
	type HoldRequest,
	HostLink,
	type LinkRole,
	Path,
	type ProviderSide,
	RemoteObject,
	type Upstream,
} from "../remote/internal.ts";
import { Batch, type BatchError } from "../state/internal.ts";
import type { ArchivePart } from "../store/archive.ts";
import { exportHostData, type HostDataCounts, type HostImportOptions } from "../store/host-data.ts";
import type { ChordStore, Store } from "../store/store.ts";
import {
	type ChordMetrics,
	capped,
	chordMetrics,
	chordSpans,
	countingOnly,
	ended,
	hostAttribute,
	parentOf,
	untraced,
} from "../telemetry.ts";
import type { Watchable } from "../watch.ts";
import { Activity, type ActivityCounts } from "./activity.ts";
import { type Attempt, notLive } from "./attempt.ts";
import { Backoff } from "./backoff.ts";
import { type Caller, type Ctx, withLinkedAbortSignal } from "./ctx.ts";
import { Destination, type Placed } from "./destination.ts";
import { HostEvents } from "./events.ts";
import type { Facet } from "./facet.ts";
import { deleteFrom, HostDataGate, type HostDataSite, importInto } from "./host-data.ts";
import { contributionOf } from "./members.ts";
import type { CloseFailed } from "./native.ts";
import { ChordObject, type Holder, type Removal, type Served } from "./object.ts";
import { chainAttempts, OldWork } from "./old-work.ts";
import { type Presence, References } from "./presence.ts";
import { Binding, type CheckedParams, type Reference, type Target } from "./reference.ts";
import { ReloadCycles } from "./reload-cycle.ts";
import { RevocationKeys, type RevokedBy } from "./revocation.ts";
import { type RootOptions, RootScopes } from "./root.ts";
import { Route, type RouteHandle, type RouteOptions } from "./route.ts";
import {
	addStaged,
	checkPluginNames,
	emptyStaged,
	type PluginFacet,
	type Recorded,
	type Request,
	recordFactory,
	type Staged,
	type StagedPlugin,
	type StagedRegistry,
	type StagingHost,
	stagePlugin,
} from "./staging.ts";
import { UnboundIndex, type UnboundRequest } from "./unbound.ts";
import { UnboundClock, type UnboundLong } from "./unbound-clock.ts";
import { uuidv7 } from "./uuid.ts";

/** What `createHost` takes; `R` is the app's revocation type (JSON). */
export type HostOptions<P extends Principal = Principal, R extends JsonValue = JsonValue> = {
	/** This host's address (`Session({ id })`): it serves only objects placed there. Without one, a client. */
	readonly address?: Address;
	/** Who this host acts as for its own requests; a host without one (a client) has none. */
	readonly principal?: P;
	/** The key of a principal in identities; L1's canonical JSON by default. The same function on every host. */
	readonly principalKey?: PrincipalKeyFunction<P>;
	/**
	 * The telemetry adapter (§29): this host's root spans (activations, closes, resolves, routines, methods called over
	 * links) and metrics, and the carriers its links extract; NOOP by default, which records nothing and costs one call
	 * per span site.
	 */
	readonly telemetry?: TelemetryContext;
	/**
	 * Who a span was for (decision "Who a span was for"): the attributes its method and call spans record for a
	 * principal, in place of the default `chord.principal` (its principal key, capped at 256 characters). Called for
	 * every span recorded with a principal: synchronous and cheap; caching, if any, is the hook's own. The same
	 * function on every host.
	 */
	readonly principalAttributes?: PrincipalAttributes<P>;
	/** Everything that fails in the background; every app handles it. */
	readonly onError: (error: HostError) => void;
	/** How long a native's close, and an ending object's running calls, are waited for; 30 s by default. */
	readonly closeTimeout?: number;
	/** How long an activation attempt, and a `get`, may take until the object is live; 60 s by default. */
	readonly readyTimeout?: number;
	/**
	 * How long a reload's restart keeps its old attempt open for old work (its calls, routed calls, its successor's
	 * readiness) before it is sealed and anything still running is cut off (`released`); 5 s by default, at most
	 * `closeTimeout`. Ends in seconds the waits Chord cannot see (a root opened without the method's `ctx`).
	 */
	readonly reloadDrainTimeout?: number;
	/**
	 * The heartbeat of every link: a link silent for `ping` ms (15 s by default) sends a `ping`; one silent for `close`
	 * ms (30 s by default), its handshake included, is closed.
	 */
	readonly heartbeat?: { readonly ping?: number; readonly close?: number };
	/**
	 * How many concurrent calls of one origin this host accepts on a link it was not given as trusted (its call window,
	 * announced in `hello`); 10,000 by default, a positive integer. On a trusted link it announces none (decision "Call
	 * windows only for untrusted links"): the app's own hosts never queue calls behind each other.
	 */
	readonly callWindow?: number;
	/**
	 * How many `event` messages of its own this host leaves unacknowledged per link and origin (decision "Events:
	 * fire-and-forget members"); 32 by default. A flush finding the window full drops that origin's events (counted):
	 * nothing waits for a slow consumer.
	 */
	readonly eventWindow?: number;
	/**
	 * What revokes a principal (§4): `host.revoke(r)` ends the objects and closes the child links of every principal
	 * `p` whose `revokedBy(p)` holds `r` (compared as canonical JSON). The same function on every host.
	 */
	readonly revokedBy?: RevokedBy<P, R>;
	/**
	 * A synchronous compressor (`nodeCompression` for Node): JSON parts above 16 KiB this host originates are deflated
	 * once, and deflated parts it owns inflated in place. Without one (a browser), nothing is compressed and deflated
	 * parts are inflated asynchronously, later messages of their link waiting in order.
	 */
	readonly compression?: Compression;
	/**
	 * The store persisted documents and tables live in (`openStore`); the app owns it and closes it after the host.
	 * One open host per store. A `storage_failed` of the store is reported once and closes the host.
	 */
	readonly store?: Store;
};

/** The span attributes recorded for a principal (`HostOptions.principalAttributes`): none, its key, or more. */
export type PrincipalAttributes<P extends Principal = Principal> = (principal: P) => Readonly<SpanAttributes>;

/** Where a reported part sits on its object: a routine (`on`, `onLive`) or a native, by kind, from 1 in declaration order. */
export type Position = { readonly kind: "on" | "onLive" | "native"; readonly position: number };

/**
 * What `onError` gets, by kind. `object` is the object's type, with its params key when it has params; `failure` is a
 * `FailureCause`, `error` the plain error.
 */
export type HostError =
	| BatchError
	| RegistryError
	| UnboundLong
	| TransactionCancelled
	| { readonly kind: "activation_failed"; readonly object: string; readonly failure: FailureCause }
	/**
	 * A step of a reload after its commit threw on `name` (a fault in Chord): reporting the undeclared registry `name`,
	 * or waking a request waiting for `name` (it ends with the error). The reload went on with the rest. (A new
	 * host-lifetime object whose start threw reports `object_failed`, as a contained fate does.)
	 */
	| {
			readonly kind: "reload_step_failed";
			readonly step: ReloadStep;
			readonly name: string;
			readonly error: ChordError;
	  }
	/**
	 * A live object failed at runtime (a `migrate` failing on access, a stored version newer than the code), or a
	 * reload's start of its fate or of a new host-lifetime object threw (`broken`: a fault in Chord; the object was
	 * removed, the reload went on).
	 */
	| { readonly kind: "object_failed"; readonly object: string; readonly failure: FailureCause }
	/** The host's store stopped after a backend error: the host closes itself (once). */
	| { readonly kind: "storage_failed"; readonly error: unknown }
	| { readonly kind: "close_failed"; readonly object: string; readonly native: Position; readonly error: unknown }
	| { readonly kind: "close_timeout"; readonly object: string; readonly native: Position }
	| { readonly kind: "drain_timeout"; readonly object: string }
	/**
	 * An event mapping for an older consumer threw (decision "Events: fire-and-forget members"): that emit is dropped for
	 * that version only; once per failure episode (the next mapped emit ends it).
	 */
	| {
			readonly kind: "event_mapping_failed";
			readonly object: string;
			readonly member: string;
			readonly version: number;
			readonly error: unknown;
	  }
	| { readonly kind: "protocol_error"; readonly error: unknown }
	/**
	 * The heartbeat closed a link whose peer stayed silent past `close` (slice 15 §4): a stalled or gone peer. Its
	 * holders here are `loading` until another link holds them again; once per closed link.
	 */
	| { readonly kind: "link_closed"; readonly reason: "heartbeat"; readonly role: LinkRole }
	| { readonly kind: "resolve_failed"; readonly address: string; readonly error: unknown }
	/**
	 * A derive's compute threw (its owner's, once per failure episode: the first failure after a value or after its
	 * creation; a value ends the episode); `member` when it is an exposed state member.
	 */
	| { readonly kind: "derive_failed"; readonly object: string; readonly member?: string; readonly error: unknown }
	/**
	 * A live read's run failed after its object went live (a row its code cannot read, a set nobody serves), once per
	 * failure episode (a good run ends it): the member is failed until then. `query` is the table's name for
	 * `self.query`, the named query's label for `self.liveQuery`, `self.count` and `self.list`. A list over an ordered
	 * member reports here only a failure of its path (its provider failed or ended), `query` the member's label
	 * (`app.source(g): ordered "rows"`); its source's own failures are `follow_failed`, once per source.
	 */
	| { readonly kind: "query_failed"; readonly object: string; readonly query: string; readonly error: unknown }
	/**
	 * A source followed over a changing source (`self.follow(over, attach)`) failed while live: the attach to the
	 * value given rejected, or its runtime failed its observer. Once per failure episode (its next attachment ends
	 * it): the member is failed until then, the object stays live. Also an ordered source (`self.ordered`, ERNDL-1317)
	 * that failed: its runtime's failure, or an attachment that rejected, was absent or was ended `failed`; once per
	 * episode for the source (its next value ends it), its lists failing quietly. Also a runtime's detach of an
	 * observation that threw (each time).
	 */
	| { readonly kind: "follow_failed"; readonly object: string; readonly error: unknown }
	/** A routine's call threw, or its source failed for good; `routine` is its kind and position. */
	| { readonly kind: "routine_failed"; readonly object: string; readonly routine: Position; readonly error: unknown }
	/** A job's `run` threw (not after an abort): its outcome is `failed { threw }`. */
	| {
			readonly kind: "job_failed";
			readonly object: string;
			readonly job: string;
			readonly id: string;
			readonly error: unknown;
	  }
	/** A job's `finish` threw: retried with backoff, blocked after five failures in a row. */
	| {
			readonly kind: "job_finish_failed";
			readonly object: string;
			readonly job: string;
			readonly id: string;
			readonly error: unknown;
	  }
	/** A persisted run was cut off five times in a row by crashes (D6): it ends `failed { restart_limit }`, `finish` runs. */
	| {
			readonly kind: "job_interrupted";
			readonly object: string;
			readonly job: string;
			readonly id: string;
			readonly restarts: number;
	  }
	/** A blocked run was dropped without `finish`: aborted, or its object ended. */
	| { readonly kind: "job_dropped"; readonly object: string; readonly job: string; readonly id: string }
	/**
	 * An attempt parked longer than `readyTimeout` (since `since`, `Date.now()` time), whatever its blocker: once per
	 * parking episode, naming the first blocker in declaration order (`waitingFor`, a reference's label or `registry
	 * <name>`) and its `state`; a diagnostic of a ring across hosts started at the same moment or a long wait (nothing
	 * fails).
	 */
	| {
			readonly kind: "parked_long";
			readonly object: string;
			readonly waitingFor: string;
			readonly state: "loading" | "failed";
			readonly since: number;
	  };

/**
 * What `accept` and `connect` take: the principal of the host at the other end, as this host stamps it; `trusted` skips
 * the message check on the link (IPC to the host's own processes; never grants the principal fields); the codec both
 * ends of the link use (`binaryCodec` by default); and the limits per part of what arrives on it (Q2: none on a
 * trusted link, 16 MiB on the wire and 64 MiB decoded otherwise, unless set).
 */
export type LinkOptions<P extends Principal = Principal> = {
	readonly principal: P;
	readonly trusted?: boolean;
	readonly codec?: Codec;
	readonly limits?: PartLimits;
};

/**
 * What `accept` takes: `LinkOptions`, and the web origin the entry point admitted the link from (`admittedOrigin`: the
 * HTTP component's links endpoint gives its upgrade's `request.origin`), which every call arriving on the link reads as
 * `ctx.admittedOrigin`; none: a link no entry point admitted (IPC, memory).
 */
export type AcceptOptions<P extends Principal = Principal> = LinkOptions<P> & { readonly admittedOrigin?: string };

/** What `host.get` and `host.hold` take besides the type, the params and the context. */
export type GetOptions = {
	/**
	 * A getter's deadline for its whole wait, and how long a call made while the reference is loading waits (the park
	 * deadline); the host's `readyTimeout` by default.
	 */
	readonly readyTimeout?: number;
};

/**
 * What `host.get` and `host.hold` take: `GetOptions`, and the followed members (`listOf`, `whileFollowed`) the holder
 * reads, or `"all"`: the hold names them (`hold.follows` over a link) and they are followed for the reference's life;
 * when it binds the object's live instance at its own version and fingerprint it is live only once each has its first
 * outcome, so its first live state carries them (elsewhere, a drain or a mapping, they come by their own start: on the
 * object's host the reference is live at once, over a link it stays loading until they arrive; design §7).
 */
export type HoldOptions<C extends Contract> = GetOptions & { readonly follow?: readonly FollowedName<C>[] | "all" };

/** `HoldOptions` as the host reads them for any contract: the follow set by name. */
type FollowedHold = GetOptions & { readonly follow?: readonly string[] | "all" };

/**
 * A host whatever its principal type, as Chord's own parts use it: `ChordHost<P>` is invariant in `P` (`load` takes
 * facets typed for exactly `P`).
 */
export type AnyHost = Omit<ChordHost, "load" | "reload" | "accept" | "connect" | "route" | "references" | "root">;

/** A host. `P` is the app's principal type, `R` its revocation type. */
export interface Host<P extends Principal = Principal, R extends JsonValue = JsonValue> {
	/** This host's address (`HostOptions.address`); `undefined` on a client. */
	readonly address: Address | undefined;
	/** This run of the host, sent in every handshake (R20): a link's peer sees it as its calls' `ctx.incarnation`. */
	readonly incarnation: string;
	/**
	 * The attributes this host's spans record for `principal`: its `principalAttributes` hook's, else `chord.principal`,
	 * its principal key; none without a principal.
	 */
	principalAttributes(principal: P | undefined, context: Context): Readonly<SpanAttributes>;
	/**
	 * Runs every facet's setup and publishes what they declared in one batch (the types and registries served, the
	 * registries composed once, the contributions); holds that waited for the publication are placed after that batch,
	 * and a registry with contributions and no provider is reported (`registry_undeclared`). Then activates every
	 * served type with empty params and resolves when each has had its first outcome (the start barrier, decision (a)):
	 * live, failed by its own cause, parked with no blocker here still without its first outcome, or ended (failures go
	 * to `onError`). A plugin whose setup throws or is refused at declaration (a name given twice, a type or registry
	 * another plugin serves, a remote type here without principal or address, `checkAccepts`) is left out and reported
	 * (`failed`); it never closes the host. A name that is no plugin name throws before anything changes. Runs once.
	 */
	load(facets: readonly PluginFacet<P>[], context: Context): Promise<LoadReport>;
	/**
	 * Reloads this host's plugins (slice 7b): `facets` is its complete new plugin set; a plugin in it and not loaded
	 * is added, one loaded with another facet value is changed (the same facet object is unchanged: untouched), one
	 * loaded and not in it is removed. Staging runs every new setup and every affected object's new factory against a
	 * recording `self`, per plugin: a plugin whose new code fails there keeps its old code (an added one is left out),
	 * and so does a changed plugin whose recorded requests would not bind because of it (the closure rule); both are
	 * reported (`failed`); `options.failed` names plugins the caller passes as their loaded facet because their new
	 * code failed before (a build, an evaluation): the same for the closure rule and the report. Then it commits in one
	 * batch (types, registries, contributions; a publication waking the requests for the names it serves) and every
	 * object of a changed or removed plugin takes its fate: restarted (its old attempt finishing old work first),
	 * retried, or ended (its type removed). Resolves with the report once every fate started (retries checked their
	 * dependencies; a restart reports what its readiness found at once; it does not wait for objects to go live).
	 * Reloads run one after another. Throws before `load` resolved and for a name that is no plugin name (before anything
	 * changes); rejects `released/closed` after `close`; `context`'s abort before the commit rejects `aborted` and
	 * changes nothing, after it only ends the wait (`aborted`, its `details.committed` naming what the commit applied:
	 * `CommittedReload`).
	 */
	reload(facets: readonly PluginFacet<P>[], context: Context, options?: ReloadOptions): Promise<ReloadReport>;
	/**
	 * A reference once its object is live (and hydrated). It acts as the host's principal and goes where its type's host
	 * address puts it: here, over a route, or over the parent link (`Destination`). It waits while the reference is
	 * `loading`, `failed { transient }` or `failed { waiting }` until its `readyTimeout`, then rejects with the last
	 * cause and releases the reference; a broken failure rejects at once, and so does a get before `load` (`not_ready`).
	 */
	get<C extends Contract>(
		Type: C,
		params: ParamsOf<C>,
		context: Context,
		options?: HoldOptions<C>,
	): Promise<Reference<C>>;
	/**
	 * A reference at once, following its object until released: loading, live, failed (retried as its object is) and
	 * loading again while its link is down; it never rejects. Throws at once only for invalid params and before `load`
	 * (`not_ready`). A type not served where it goes is `failed { waiting }` (bound when a publication serves it;
	 * reported `unbound_long` after 5 s); a `hostAddress` or route that refuses fails it broken. Its grantable members
	 * are `undefined` and `granted` empty until its first binding. A `follow` naming no followed member of `Type` throws
	 * `invalid/member` at once.
	 */
	hold<C extends Contract>(Type: C, params: ParamsOf<C>, context: Context, options?: HoldOptions<C>): Reference<C>;
	/**
	 * A link from a child: this host serves its remote types over it, every hold and call arriving on it acting as
	 * `principal`, its calls seeing `admittedOrigin` as `ctx.admittedOrigin`. `context` is the parent of the work arriving
	 * on it (its cancellation is dropped).
	 */
	accept(link: Link, options: AcceptOptions<P>, context: Context): void;
	/**
	 * This host's parent link: remote types not served here and not routed are held over it, every such reference held
	 * again on a new one; holds arriving on it may name whom they act for. Throws while the previous one is open; once
	 * it closed (a drop), `connect` takes the next. `principal` is who the parent is.
	 */
	connect(link: Link, options: LinkOptions<P>, context: Context): void;
	/**
	 * How this host reaches hosts of `Kind` (called before `load`, once per kind): `authorize` admits every hold routed
	 * over it, `resolve` makes the link of an address, for a new hold, on `retry`, or once after a link that completed
	 * its handshake dropped while held (no timer). A rejected `resolve`, or a link closed before its handshake, fails the
	 * address's holders `failed { waiting }` (they stay on its path). With `admit` (slice 14 §2.3) nothing is resolved
	 * or forwarded for a principal before the route's decision allows it. `context` is the parent of the route's work
	 * (its `resolve`s, the holds and calls on its links, its admission's references), aborted for it when this host
	 * closes. Returns the address controls.
	 */
	route<N extends string, Q extends Params>(
		Kind: HostKind<N, Q>,
		options: RouteOptions<P, HostKind<N, Q>>,
		context: Context,
	): RouteHandle<HostKind<N, Q>>;
	/**
	 * Revokes `revocation` (§4, R10, R11), synchronously: every remote object whose principal it revokes (`revokedBy`)
	 * ends at once, whatever references remain (holders get `forbidden`, running calls are aborted, an activation is
	 * abandoned); every child link whose principal it revokes closes (never the parent, never this host's own
	 * principal); and every route link is sent `revoke`, which the host there applies with its own `revokedBy`. Nothing
	 * is replayed to links made later.
	 */
	revoke(revocation: R, context: Context): void;
	/**
	 * What the principals of open links are now, for what the principal key leaves out (design §4, "Principal updates": a
	 * renamed person's name). `update` is asked for the principal of every open child and route link (never the parent
	 * link's, never this host's own), which it only reads: what it answers replaces it there, `undefined` leaves it. No
	 * link closes and nothing binds again: calls on the links' holds that start after it, here and at the hosts behind
	 * this one's routes, see the new principal; one under way keeps its own, for its references too. Throws
	 * `invalid/args`, with nothing updated, for an answer of another kind or principal key: nobody becomes someone else on
	 * an open link. An object keeps the principal it was made with, as its factory got it, for its own work: what the key
	 * leaves out is read from `ctx.principal`.
	 */
	updatePrincipal(update: (principal: P) => P | undefined, context: Context): void;
	/**
	 * The references to objects of `Type` on this host (§19), one entry per reference: the object's params, the
	 * principal it acts as (remote types) and its origin, the incarnation of the host it was made for (two tabs are two
	 * origins). Changes in the batch where a reference binds or ends; a link drop is a departure.
	 */
	references<C extends Contract>(Type: C): Watchable<readonly Presence<C, P>[]>;
	/**
	 * The work keeping this host busy, for the app's supervisor: holds arriving over links and served here, method
	 * calls running, running jobs and lingering objects; published at most once per microtask turn with changes.
	 */
	readonly activity: Watchable<ActivityCounts>;
	/**
	 * Registry `R`'s composed value as `R`'s version sees it, for code outside objects, once it is usable: waits while it
	 * has no value (`unavailable/undeclared` without a provider, a first `compose` that threw, a version not served
	 * here: `contract_mismatch`) until its `readyTimeout`, then rejects with the last error; before `load` it rejects
	 * `not_ready` at once.
	 */
	registry<C, V>(R: Registry<C, V>, context: Context, options?: GetOptions): Promise<RegistryValue<V>>;
	/**
	 * Registry `R`'s composed value as `R`'s version sees it, synchronously, for code outside objects: the value
	 * `host.registry` would resolve with at this moment when it is usable, else `undefined` (before the publication, also
	 * before `load`; without a provider; before a first good `compose`; a version not served here; after `close`). It
	 * waits for nothing: a component's first render reads it.
	 */
	usableRegistry<C, V>(R: Registry<C, V>): RegistryValue<V> | undefined;
	/**
	 * Runs `fn` with a call context for code outside objects (a Durable tool, a CLI): the host's principal (or
	 * `options.principal`; an explicit `undefined` runs anonymous), this host's incarnation, `context`'s telemetry and signal, `ctx.get`. When `fn` settles or
	 * `context` aborts, the context is sealed: its signal aborted, `ctx.get` refused `released`, every reference it took
	 * released; an abort rejects at once. `host.close` seals the open ones; after it, `root` rejects `released`.
	 */
	root<T>(fn: (ctx: Ctx<P>) => Promise<T>, context: Context, options?: RootOptions<P>): Promise<T>;
	/**
	 * The records and rows of this host's store belonging to `address` (host-keyed documents, `host(...)` cells) as a
	 * store archive with `host` in its manifest, holding the store's commit queue while it is read. Throws
	 * `invalid/args` without a store.
	 */
	exportHostData(address: Address, context: Context): AsyncIterableIterator<ArchivePart>;
	/**
	 * Imports a host's data archive (`exportHostData`'s) into this host's store in one commit,
	 * under `options.address` (a copy) or the archive's; data of that address refused, or replaced with `existing:
	 * "replace"`; older tables' rows migrated through their owners' histories. One operation at a time; activations
	 * wait while one runs; the live owners' lines are held and what they hold of the address is adopted in one batch
	 * (spec `docs/host-keyed/spec.md` §5). Rejects `invalid/args` without a store, for a refused archive or existing
	 * data; `released` once `context` aborted before the commit was admitted.
	 */
	importHostData(
		parts: AsyncIterable<unknown> | Iterable<unknown>,
		context: Context,
		options?: HostImportOptions,
	): Promise<HostDataCounts>;
	/**
	 * Deletes the records and rows belonging to `address` in one commit, coordinated as `importHostData`. With
	 * `options.plugin` (slice 14 §6), only what that plugin's objects own: the documents and tables of the types it
	 * serves here now (a session moving to another app drops the old app's data of it). Data under a type the plugin
	 * served before and serves no more (a renamed type) is not its any more and stays; a plugin not loaded here is
	 * `invalid/args`.
	 */
	deleteHostData(address: Address, context: Context, options?: HostDeleteOptions): Promise<HostDataCounts>;
	/**
	 * Closes its links, seals its root scopes, then ends every object at once, then drains and closes them one by one,
	 * the last to go live first (reason `close`). Rejects with an `AggregateError` of the closes that threw.
	 */
	close(context: Context): Promise<void>;
}

/** What `host.deleteHostData` takes besides the address: the one plugin whose data of it is deleted. */
export type HostDeleteOptions = { readonly plugin?: string };

/** A plugin left out at `load`, or whose new code failed at a reload (it kept its old code, if it had any), and why. */
export type PluginFailure = { readonly plugin: string; readonly error: unknown };

/**
 * What a reload's commit applied, by plugin name: the `details.committed` of the `aborted` error of a reload whose
 * context aborted after its commit (the commit stands; only the wait for the report ended).
 */
export type CommittedReload = {
	readonly added: readonly string[];
	readonly changed: readonly string[];
	readonly removed: readonly string[];
	/** The plugins whose new code failed: they kept their old code (an added one was left out). */
	readonly failed: readonly string[];
};

/** What `host.reload` takes besides the plugin set: the plugins whose new code failed before it (a build, an evaluation). */
export type ReloadOptions = { readonly failed?: readonly PluginFailure[] };

/** A step of a reload after its commit, as `reload_step_failed` names it. */
export type ReloadStep = "undeclared" | "wake";

/** What `load` did (decision "Per plugin at startup and reload"): the plugins it left out. */
export type LoadReport = { readonly failed: readonly PluginFailure[] };

/**
 * What a reload did (slice 7b §1): its plugins by change (those applied), the plugins whose new code failed, and what
 * every affected object did.
 */
export type ReloadReport = {
	readonly plugins: {
		readonly added: readonly string[];
		readonly changed: readonly string[];
		readonly removed: readonly string[];
	};
	readonly failed: readonly PluginFailure[];
	/** Every live, activating, parked or failed object of a changed or removed plugin, by its label. */
	readonly objects: readonly ReloadedObject[];
};

/**
 * One object's fate in a reload: `restarted` (its old attempt drained, sealed and closed with reason `reload`, a new
 * attempt on the new code), `ended` (its type is gone, or it ended before its fate started, or its fate's start threw
 * and it was removed: the next object of its identity starts on the new code), `parked` (its new code waits for a
 * failed dependency, `cause`), or `retried` (it was failed, parked or activating: a new attempt runs on the new code).
 */
export type ReloadedObject = { readonly object: string } & (
	| { readonly kind: "restarted" }
	| { readonly kind: "ended" }
	| { readonly kind: "parked"; readonly cause: FailureCause }
	| { readonly kind: "retried" }
);

/**
 * What a hold placed here binds to (`serving`): its object, or why it waits unbound (`failed { waiting }`: not served,
 * another version, or placed elsewhere by the provider's code).
 */
export type Serving =
	| { readonly kind: "object"; readonly object: ChordObject }
	| { readonly kind: "waiting"; readonly cause: FailureCause };

/**
 * A published plugin: its facet (an unchanged reload passes the same object), what its setup staged (a reload that
 * keeps it uses it again, its setup not run) and its contributions in the registries' tables.
 */
type LoadedPlugin<P extends Principal> = {
	readonly facet: Facet<P>;
	readonly staged: StagedPlugin;
	readonly contributions: readonly RegistryContribution[];
};

/**
 * What a reload staged: the staged set, the facets of the plugins it applies, the plugins by change, those that failed,
 * and each affected object's fate.
 */
type ReloadPlan<P extends Principal> = {
	readonly staged: Staged;
	readonly facets: ReadonlyMap<string, Facet<P>>;
	readonly added: readonly string[];
	readonly changed: readonly string[];
	readonly removed: readonly string[];
	readonly failed: readonly PluginFailure[];
	readonly fates: readonly PlannedFate[];
};

/** One staging pass of a reload: its plan, or the plugins it found failing (staging runs again without their new code). */
type StagingPass<P extends Principal> =
	| { readonly kind: "staged"; readonly plan: ReloadPlan<P>; readonly recorded: readonly RecordedFactory[] }
	| { readonly kind: "failed"; readonly failed: ReadonlyMap<string, unknown> };

/** A recorded new factory of an object staging planned a fate for: whose new code it is, and what it declared. */
type RecordedFactory = { readonly plugin: string; readonly recorded: Recorded };

/**
 * An affected object's fate as staging planned it: its end (its type is removed), or its reload on its new served type
 * with its new factory's requests as staging recorded them, a restart or a retry as the object stands when it starts.
 */
type PlannedFate =
	| { readonly kind: "end"; readonly object: ChordObject }
	| {
			readonly kind: "reload";
			readonly object: ChordObject;
			readonly served: Served;
			readonly requests: readonly Request[];
	  };

/**
 * A fate started by a reload's commit, for its report: a retry's new attempt is checked first, a restart reports what
 * its readiness found.
 */
type StartedFate =
	| { readonly object: string; readonly kind: "ended" }
	| {
			readonly object: string;
			readonly kind: "restarted" | "retried";
			readonly target: ChordObject;
			readonly attempt: Attempt;
	  };

/** Creates a host. */
export function createHost<P extends Principal = Principal, R extends JsonValue = JsonValue>(
	options: HostOptions<P, R>,
): Host<P, R> {
	return new ChordHost<P, R>(options);
}

/** No activation chain (Q5). */
const NO_CHAIN: readonly string[] = [];

/** The params of a type with empty params, as checked: nothing, and the empty key. */
const EMPTY_PARAMS: CheckedParams = { params: {}, key: "" };

/** What a span records for no principal. */
const NO_ATTRIBUTES: Readonly<SpanAttributes> = Object.freeze({});

/** The host: its served types, its objects by identity, its batch, backoff and endings. */
export class ChordHost<P extends Principal = Principal, R extends JsonValue = JsonValue> implements Host<P, R> {
	readonly batch: Batch;
	readonly timeouts: { readonly close: number; readonly ready: number; readonly reload: number };
	/** The call window it announces on links it was not given as trusted (`HostOptions.callWindow`). */
	readonly callWindow: number;
	/** Its own `event` messages unacknowledged per link and origin at most (`HostOptions.eventWindow`). */
	readonly eventWindow: number;
	/** Its events: the emit counter, the list waiting for the event flush, the flush. */
	readonly events: HostEvents;
	/** Its old work during reloads (whether a context runs under it): see `old-work.ts`. */
	readonly oldWork = new OldWork();
	/** The waits of old work on objects that are not live, cut at once when they cycle through their own drain. */
	readonly reloadCycles = new ReloadCycles();
	readonly backoff = new Backoff((identity) => this.#due(identity));
	readonly address: Address | undefined;
	readonly principal: P | undefined;
	/** This run of the host, sent in every handshake (R20). */
	readonly incarnation = uuidv7();
	readonly compression: Compression | undefined;
	/** The host's store, if it has one. */
	readonly store: ChordStore | undefined;
	/** Its host data gate: host data operations one at a time, activations' load phases kept out while one runs. */
	readonly hostData = new HostDataGate();
	/** The telemetry adapter: root spans start on it, carriers from links are extracted with it. */
	readonly telemetry: TelemetryContext;
	/** The `chord.host` attribute of this host's spans: its address key, `client` without an address. */
	readonly spanHost: string;
	/** Chord's instruments on the adapter's metrics: the host's own counts (links, holds, calls, commits). */
	readonly metrics: ChordMetrics;
	/** The telemetry of this host's work under a context without a span (`#counted`); none without an adapter. */
	readonly #counting: TelemetrySpan | undefined;
	readonly #activity: Activity;
	readonly #principalKey: PrincipalKeyFunction<P> | undefined;
	readonly #principalAttributes: PrincipalAttributes<P> | undefined;
	readonly #revocationKeys: RevocationKeys;
	/** The presence list of each type someone asked about (`references`), by type name. */
	readonly #references = new Map<string, References>();
	readonly #onError: (error: HostError) => void;
	/** The served types by name: the published plugin set's (a reload's commit replaces it). */
	#types = new Map<string, Served>();
	/** The published plugins by name: their facet (an unchanged one is the same object), registries and contributions. */
	readonly #plugins = new Map<string, LoadedPlugin<P>>();
	/** The reloads, one after another (slice 7b §1): the last one's end, which the next one waits for. */
	#reloading: Promise<void> = Promise.resolve();
	/** By identity, in the order they went live (the others where they were created). */
	readonly #objects = new Map<string, ChordObject>();
	/** Teardowns still running, by identity: the next instance of an identity waits for its previous ones. */
	readonly #endings = new Map<string, Promise<void>>();
	/** The requests waiting unbound after the publication (in the index, and registry readers), reported after 5 s. */
	readonly #clock = new UnboundClock((error) => this.report(error));
	/** The requests that cannot bind yet, by name: before the publication all of them, then those left unbound. */
	readonly #unbound = new UnboundIndex(this.#clock);
	/** Resolved at the host's first publication (`load`'s batch), or its close. */
	readonly #publication = Promise.withResolvers<void>();
	#published = false;
	/** Every open link: children, routes and the parent. */
	readonly #links = new Set<HostLink>();
	/** Where holds go that are not served here and not routed: the parent link, across reconnects. */
	readonly #parent = new Path(() => {});
	/**
	 * Remote references failed for a part past a link's limits: on no link's path (no reconnect holds them, no route
	 * resolves for them) until `ref.retry()` places them anew; ended at `close` like the others.
	 */
	readonly unplaced = new Path(() => {});
	/**
	 * The remote objects references of this host share, per path, by sharing key (decision "References share one wire
	 * hold"); each entry owned by its object, which takes it out (`#share`). A dropped route path takes its table.
	 */
	readonly #shared = new WeakMap<Path, Map<string, RemoteObject>>();
	readonly #routes = new Map<string, Route>();
	readonly #destination: Destination;
	/** The downstream origins this host relays holds for, by their number on upstream links (never reused). */
	readonly relays = new Map<number, ProviderSide>();
	#nextOrigin = 1;
	/** Aborted when the host closes: the context of every route's `resolve`, and the end of waiting `host.registry`s. */
	readonly #routing = new AbortController();
	readonly #heartbeat: { readonly ping: number; readonly close: number };
	/** Its registries by name, each made by its first use (a serve, a contribution or a reader). */
	readonly #registries = new Map<string, RegistryRecord>();
	readonly #roots = new RootScopes(this);
	/** The one heartbeat timer, running while the host has a link. */
	#ticking: ReturnType<typeof setInterval> | undefined;
	#state: "new" | "loading" | "loaded" | "closed" = "new";
	/** The one closing, which every `close` returns. */
	#closing: Promise<void> | undefined;

	constructor(options: HostOptions<P>) {
		this.address = options.address;
		this.principal = options.principal;
		this.#principalKey = options.principalKey;
		this.#principalAttributes = options.principalAttributes;
		this.#onError = options.onError;
		this.telemetry = options.telemetry ?? NOOP_TELEMETRY_CONTEXT;
		this.spanHost = hostAttribute(this.address);
		this.metrics = chordMetrics(this.telemetry.metrics);
		const metrics = this.telemetry.metrics;
		this.#counting = untraced(this.telemetry) || metrics === undefined ? undefined : countingOnly(metrics);
		this.batch = new Batch((error) => this.report(error), this.telemetry.metrics);
		this.compression = options.compression;
		this.#activity = new Activity(this.batch);
		// `revokedBy` is called with this host's principals only, the `P`s its links stamp.
		this.#revocationKeys = new RevocationKeys(options.revokedBy as RevokedBy<Principal, JsonValue> | undefined);
		const close = options.closeTimeout ?? 30_000;
		const reload = Math.min(close, options.reloadDrainTimeout ?? 5_000);
		this.timeouts = { close, ready: options.readyTimeout ?? 60_000, reload };
		this.#heartbeat = { ping: options.heartbeat?.ping ?? 15_000, close: options.heartbeat?.close ?? 30_000 };
		this.callWindow = options.callWindow ?? 10_000;
		this.eventWindow = options.eventWindow ?? 32;
		this.events = new HostEvents(this.metrics, (error) => this.report(error));
		this.#destination = new Destination(this.address, this.#routes, this.#parent);
		// Chord's own: `openStore` made it.
		this.store = options.store as ChordStore | undefined;
		this.store?.attach({ failed: (error) => this.#storageFailed(error), batch: this.batch });
	}

	async load(facets: readonly PluginFacet<P>[], context: Context): Promise<LoadReport> {
		this.batch.assertOutside("load");
		this.#assertOpen();
		if (this.#state !== "new") throw new Error("load runs once per host");
		checkPluginNames(facets);
		this.#state = "loading";
		const parent = context.telemetry;
		if (untraced(parent)) return this.#load(facets, context);
		return chordSpans(parent)("chord.load", { "chord.host": this.spanHost, plugins: facets.length }, async (span) => {
			try {
				const report = await this.#load(facets, withTelemetry(span, context));
				span.setAttributes({ failed: report.failed.length });
				return report;
			} catch (error) {
				ended(span, "load_failed", error, context.abortSignal);
				throw error;
			}
		});
	}

	/** `load`'s steps under its span: the setups, the publication, then the start barrier. */
	async #load(facets: readonly PluginFacet<P>[], context: Context): Promise<LoadReport> {
		const staged = emptyStaged();
		const loaded = new Map<string, Facet<P>>();
		const failed: PluginFailure[] = [];
		// A name given twice is refused the second time whether or not the first staged.
		const given = new Set<string>();
		// In the given order: of two plugins serving one name, the later is left out.
		for (const plugin of facets) {
			const twice = given.has(plugin.name);
			given.add(plugin.name);
			const error = twice ? loadedTwice(plugin.name) : this.#stageInto(staged, plugin);
			if (error === undefined) loaded.set(plugin.name, plugin.facet);
			// The report is the app's to keep: an inert copy (a setup's error keeps its rejected facet's code).
			else failed.push({ plugin: plugin.name, error: keptError(error) });
		}
		this.#types = staged.types;
		// The publication: the types and registries served, the facets' contributions and the first composition of
		// every served registry, in one batch, before any object activates.
		this.batch.commit(() => {
			this.#publish(staged, loaded);
			for (const record of this.#registries.values()) record.composeServed();
		}, context);
		// After the batch: what waited for the publication is placed (the gate lasted only for the setups).
		this.#published = true;
		this.#publication.resolve();
		// Every registry with contributions and no provider here is reported `registry_undeclared`, naming its
		// contributors; again only once they change.
		for (const record of this.#registries.values()) record.reportUndeclared();
		this.#unbound.wakeAll();
		const objects = [...this.#types.values()]
			.filter((served) => served.kind === "local" && served.hostLifetime)
			.map((served) => this.#object(served, EMPTY_PARAMS, undefined, context.telemetry, context));
		await Promise.all(objects.map(({ firstOutcome }) => firstOutcome));
		if (this.#state === "loading") this.#state = "loaded";
		return { failed };
	}

	/**
	 * Whether a request for `Type` with `params` binds to `served` as a real bind checks it (`bind`): its kind, version
	 * and fingerprint, and the provider's own host address; one whose `hostAddress` throws does not.
	 */
	#wouldBind(served: Served, Type: Contract, params: ParamsOf<Contract>): boolean {
		if (unboundCause(served, Type.kind, Type.name, Type.version, Type.fingerprint) !== undefined) return false;
		try {
			return this.#misplaced(Type, served, params) === undefined;
		} catch {
			return false;
		}
	}

	/** Whether a request for `Type` with `params` goes here; a `hostAddress` that throws: not here (it fails at bind). */
	#placedHere(Type: Contract, params: ParamsOf<Contract>): boolean {
		try {
			return this.#destination.placedHere(Type, params);
		} catch {
			return false;
		}
	}

	/** Stages `plugin`'s new code into `staged`: the error that refuses it (its setup, a declaration, a name served twice). */
	#stageInto(staged: Staged, plugin: PluginFacet<P>): unknown {
		try {
			return addStaged(staged, stagePlugin(plugin, this.#stagingHost()));
		} catch (error) {
			return error;
		}
	}

	reload(facets: readonly PluginFacet<P>[], context: Context, options: ReloadOptions = {}): Promise<ReloadReport> {
		this.batch.assertOutside("reload");
		if (this.#state === "closed") return Promise.reject(this.#closedError());
		if (this.#state !== "loaded") throw new Error("reload runs after load");
		checkPluginNames(facets);
		const reload = this.#reloading.then(() => this.#reload(facets, options.failed ?? [], context));
		// The tail settles to nothing: a report kept as its value would keep a rejected facet's closure (its error).
		this.#reloading = reload.then(
			() => {},
			() => {},
		);
		return reload;
	}

	/** One reload, after the previous one, in its span: each object's fate an event of it. */
	async #reload(
		facets: readonly PluginFacet<P>[],
		before: readonly PluginFailure[],
		context: Context,
	): Promise<ReloadReport> {
		const parent = context.telemetry;
		if (untraced(parent)) return this.#reloadSteps(facets, before, context);
		return chordSpans(parent)(
			"chord.reload",
			{ "chord.host": this.spanHost, plugins: facets.length },
			async (span) => {
				try {
					const report = await this.#reloadSteps(facets, before, withTelemetry(span, context));
					for (const { object, kind } of report.objects)
						span.addEvent("chord.reload.fate", { object: capped(object), fate: kind });
					const { added, changed, removed } = report.plugins;
					const counts = { added: added.length, changed: changed.length, removed: removed.length };
					span.setAttributes({ ...counts, failed: report.failed.length, fates: report.objects.length });
					return report;
				} catch (error) {
					ended(span, "reload_failed", error, context.abortSignal);
					throw error;
				}
			},
		);
	}

	/** One reload's steps: staging, the commit, the fates, the report. */
	async #reloadSteps(
		facets: readonly PluginFacet<P>[],
		before: readonly PluginFailure[],
		context: Context,
	): Promise<ReloadReport> {
		this.#assertOpen();
		if (context.abortSignal?.aborted) throw reloadAborted();
		const plan = this.#stageReload(facets, before, context);
		// Aborted while it staged (a setup may abort it synchronously): nothing changed.
		if (context.abortSignal?.aborted) throw reloadAborted();
		const started = this.#commit(plan, context);
		const { added, changed, removed, failed } = plan;
		const plugins = { added, changed, removed };
		const committed: CommittedReload = { ...plugins, failed: failed.map(({ plugin }) => plugin) };
		const objects = await this.#report(started, committed, context);
		return { plugins, failed, objects };
	}

	/**
	 * Staging (slice 7b §2), synchronous (no request or arriving hold meets it half done), per plugin (decision "Per
	 * plugin at startup and reload"): a pass stages the new code (`#stagePass`); a plugin whose new code fails there
	 * (or failed `before`, passed as its loaded facet) keeps its old code (an added one is left out) and staging runs
	 * again without it; then a changed plugin whose recorded requests would not bind because of such a plugin keeps its
	 * old code too (`#closure`), until nothing more fails. Bounded by the number of plugins with new code.
	 */
	#stageReload(facets: readonly PluginFacet<P>[], before: readonly PluginFailure[], context: Context): ReloadPlan<P> {
		const failed = new Map(before.map(({ plugin, error }) => [plugin, error]));
		const given = new Map<string, Facet<P>>();
		// A name given twice: the second is refused, the first staged.
		const twice: PluginFailure[] = [];
		for (const { name, facet } of facets) {
			if (given.has(name)) twice.push({ plugin: name, error: loadedTwice(name) });
			else given.set(name, facet);
		}
		for (;;) {
			const pass = this.#stagePass(given, failed, context);
			if (pass.kind === "failed") {
				for (const [name, error] of pass.failed) failed.set(name, error);
				continue;
			}
			const kept = this.#closure(pass.plan, pass.recorded, failed);
			if (kept.size > 0) {
				for (const [name, error] of kept) failed.set(name, error);
				continue;
			}
			// The report is the app's to keep: inert copies (a setup's error keeps its rejected facet's code).
			const failures = [...failed].map(([plugin, error]) => ({ plugin, error: keptError(error) }));
			return { ...pass.plan, failed: [...twice, ...failures] };
		}
	}

	/**
	 * One staging pass: the loaded entries of the plugins kept as they are (unchanged, or failed: their setups not run
	 * again) first, then every other plugin's new code in the given order (one refused by a name the table has already
	 * fails), then the new factory of every object of a changed or removed plugin whose type is still served (a throw
	 * fails the plugin serving it). Its plan, or the plugins that failed.
	 */
	#stagePass(
		given: ReadonlyMap<string, Facet<P>>,
		failed: ReadonlyMap<string, unknown>,
		context: Context,
	): StagingPass<P> {
		const staged = emptyStaged();
		const failing = new Map<string, unknown>();
		const fresh: PluginFacet<P>[] = [];
		for (const [name, facet] of given) {
			const loaded = this.#plugins.get(name);
			if (loaded !== undefined && (loaded.facet === facet || failed.has(name))) addStaged(staged, loaded.staged);
			else if (!failed.has(name)) fresh.push({ name, facet });
		}
		for (const plugin of fresh) {
			const error = this.#stageInto(staged, plugin);
			if (error !== undefined) failing.set(plugin.name, error);
		}
		if (failing.size > 0) return { kind: "failed", failed: failing };
		const applied = new Set(fresh.map(({ name }) => name));
		const removed = [...this.#plugins.keys()].filter((name) => !given.has(name));
		const reloaded = new Set([...applied, ...removed]);
		const fates: PlannedFate[] = [];
		const recorded: RecordedFactory[] = [];
		for (const object of this.#objects.values()) {
			if (!reloaded.has(object.served.plugin)) continue;
			const served = staged.types.get(object.served.contract.name);
			if (served === undefined || served.kind !== object.served.kind) {
				fates.push({ kind: "end", object });
				continue;
			}
			try {
				const declared = recordFactory(object, served, context);
				recorded.push({ plugin: served.plugin, recorded: declared });
				fates.push({ kind: "reload", object, served, requests: declared.requests });
			} catch (error) {
				if (!failing.has(served.plugin)) failing.set(served.plugin, error);
			}
		}
		if (failing.size > 0) return { kind: "failed", failed: failing };
		const facets = new Map(fresh.map(({ name, facet }) => [name, facet]));
		const added = fresh.filter(({ name }) => !this.#plugins.has(name)).map(({ name }) => name);
		const changed = fresh.filter(({ name }) => this.#plugins.has(name)).map(({ name }) => name);
		const plan = { staged, facets, added, changed, removed, failed: [], fates };
		return { kind: "staged", plan, recorded };
	}

	/**
	 * The closure rule: the changed plugins (new code applied) of `plan` with a recorded request that would not bind in
	 * the staged table because of a plugin that failed in this reload: its name served there by such a plugin's old code,
	 * or not served at all while some plugin failed (what a failed setup would have served is unknown). Requests to
	 * another host are not checked (a rollout's rules). Each such plugin with the error it keeps its old code for.
	 */
	#closure(
		plan: ReloadPlan<P>,
		recorded: readonly RecordedFactory[],
		failed: ReadonlyMap<string, unknown>,
	): Map<string, unknown> {
		const kept = new Map<string, unknown>();
		if (failed.size === 0) return kept;
		for (const { plugin, recorded: declared } of recorded) {
			if (kept.has(plugin) || !plan.facets.has(plugin)) continue;
			for (const request of declared.requests) {
				const unbound = this.#unboundRequest(plan.staged, request, failed);
				if (unbound === undefined) continue;
				kept.set(plugin, new Error(`plugin "${plugin}": ${unbound}`));
				break;
			}
		}
		return kept;
	}

	/**
	 * Why `request` (of a new factory) would not bind in `staged` because of a plugin in `failed`; `undefined`
	 * when it binds, is placed on another host, or does not bind for another reason (it waits as any request does).
	 */
	#unboundRequest(staged: Staged, request: Request, failed: ReadonlyMap<string, unknown>): string | undefined {
		const name = request.kind === "type" ? request.contract.name : request.registry.name;
		const provider = request.kind === "type" ? staged.types.get(name)?.plugin : staged.registries.get(name)?.plugin;
		if (provider !== undefined && !failed.has(provider)) return undefined;
		if (request.kind === "type") {
			const { contract, params } = request;
			// A remote type the object reaches on another host: placed by the rollout's rules, not this host's.
			if (!this.#placedHere(contract, params)) return undefined;
			const served = staged.types.get(name);
			if (served !== undefined && this.#wouldBind(served, contract, params)) return undefined;
			return provider === undefined
				? `needs ${name} v${contract.version}, which no plugin serves now (a plugin failed)`
				: `needs ${name} v${contract.version}, which plugin "${provider}" serves on its old code`;
		}
		const served = staged.registries.get(name);
		if (served !== undefined && registryServes(served, request.registry.version)) return undefined;
		return provider === undefined
			? `needs registry ${name} v${request.registry.version}, which no plugin serves now (a plugin failed)`
			: `needs registry ${name} v${request.registry.version}, which plugin "${provider}" serves on its old code`;
	}

	/**
	 * The commit (slice 7b §3), one batch: the served types become the staged ones (an unchanged plugin's stay as
	 * they were), the removed plugins' registry providers go and the reloaded ones' are replaced, their facet
	 * contributions replaced by plugin, every changed served registry composed once; a removed type's presence list
	 * goes. Then each object takes its fate (`#startFates`), host-lifetime objects of new types start, and the
	 * publication wakes the requests waiting for the names the reload serves. Every step after the batch is contained
	 * per item (`#containedStep`): the commit stands, so a reload never rejects halfway after it.
	 */
	#commit(plan: ReloadPlan<P>, context: Context): readonly StartedFate[] {
		const { staged, changed, removed } = plan;
		const published = new Set(plan.facets.keys());
		// A kept plugin's types are its loaded ones, as they are: its objects are untouched.
		const types = staged.types;
		this.batch.commit(() => {
			for (const name of [...changed, ...removed]) {
				const loaded = this.#plugins.get(name)!;
				for (const registry of loaded.staged.registries.keys()) {
					if (staged.registries.get(registry)?.plugin !== name) this.registryRecord(registry).unserve();
				}
				for (const contribution of loaded.contributions) contribution.record.remove(contribution);
				this.#plugins.delete(name);
			}
			this.#types = types;
			this.#publish(staged, plan.facets);
			for (const name of published) {
				for (const registry of staged.plugins.get(name)!.registries.keys()) {
					this.registryRecord(registry).composeServed();
				}
			}
		}, context);
		for (const record of this.#registries.values()) {
			const { name } = record;
			this.#containedStep(name, stepFailed("undeclared", name), () => record.reportUndeclared());
		}
		for (const name of this.#references.keys()) if (!types.has(name)) this.#references.delete(name);
		const names = new Set<string>();
		for (const [name, served] of types) if (published.has(served.plugin)) names.add(name);
		for (const [name, { plugin }] of staged.registries) if (published.has(plugin)) names.add(name);
		const started = this.#startFates(plan.fates);
		for (const type of types.values()) {
			// An `onError` may close the host meanwhile: a closing host starts nothing its close would not tear down.
			if (this.closing) break;
			if (type.kind === "local" && type.hostLifetime) this.#startHostLifetime(type, context);
		}
		for (const { name, request } of this.#unbound.take(names)) {
			this.#containedStep(
				name,
				stepFailed("wake", name),
				() => this.#unbound.wakeTaken(request),
				(error) => this.#unbound.endTaken(request, error),
			);
		}
		return started;
	}

	/**
	 * Starts the host-lifetime object of `type`, new in a reload, contained: a throw reports `object_failed` (broken),
	 * as a contained fate does (an object whose first attempt threw is already removed: `#object`). Nothing requests a
	 * host-lifetime object, so its contributions and routines stay absent until a request starts it afresh, the next
	 * reload starts it, or the process restarts.
	 */
	#startHostLifetime(type: Served, context: Context): void {
		// Its label: a host-lifetime object has empty params.
		const object = type.contract.name;
		this.#containedStep(
			object,
			(error) => ({ kind: "object_failed", object, failure: { kind: "broken", error } }),
			() => void this.#object(type, EMPTY_PARAMS, undefined, context.telemetry, context),
		);
	}

	/**
	 * Runs `run`, one item of a reload's step after its commit, on `name`. A throw that reaches it is a fault in Chord
	 * (the app code that runs inside, a principal key or a bind, is behind Chord's own catch), and it must not leave the
	 * rest undone: the commit stands. So it is reported (`failed` makes the report), `recover` leaves what the item
	 * touched in a state the host goes on from (a throw there is reported too), and the next item runs.
	 */
	#containedStep(
		name: string,
		failed: (error: ChordError) => HostError,
		run: () => void,
		recover?: (error: ChordError) => void,
	): void {
		try {
			run();
		} catch (thrown) {
			const error = asChordError(thrown, name);
			this.report(failed(error));
			if (recover === undefined) return;
			try {
				recover(error);
			} catch (again) {
				this.report(failed(asChordError(again, name)));
			}
		}
	}

	/**
	 * Starts `fates` and returns them in their order, for the report: the removals first (a dependent whose new code
	 * still needs a removed provider then parks, decision 4), then the restarts and retries; then the restarts'
	 * readiness and successors, once every object has its new served type (their requests bind against the new code).
	 * Each step is contained (`#contained`): a restart's old attempt closed its gate to new calls when it began, so
	 * every restart that began gets its successor whatever another fate's start did.
	 */
	#startFates(fates: readonly PlannedFate[]): StartedFate[] {
		const started = new Map<PlannedFate, StartedFate>();
		const start = (fate: PlannedFate) =>
			started.set(
				fate,
				this.#contained(fate, () => this.#startFate(fate)),
			);
		for (const fate of fates) if (fate.kind === "end") start(fate);
		for (const fate of fates) if (fate.kind !== "end") start(fate);
		for (const [fate, each] of started) {
			if (each.kind !== "restarted") continue;
			const successor = () => {
				each.target.startSuccessor();
				return each;
			};
			started.set(fate, this.#contained(fate, successor));
		}
		// Every fate started above.
		return fates.map((fate) => started.get(fate)!);
	}

	/**
	 * Starts one object's fate after the commit: a removed type's object ends, its holders waiting `not_served`; any
	 * other restarts or retries on its new served type, as it stands now (`ChordObject.reload`), or reports `ended` when
	 * it ended meanwhile.
	 */
	#startFate(fate: PlannedFate): StartedFate {
		const { object } = fate;
		if (fate.kind === "end") {
			const error = new ChordError({
				code: "unavailable",
				message: `${object.served.contract.name} is not served here`,
			});
			object.remove({ kind: "waiting", error });
			return { object: object.label, kind: "ended" };
		}
		const start = object.reload(fate.served, fate.requests);
		if (start.kind === "ended") return { object: object.label, kind: "ended" };
		return { object: object.label, kind: start.kind, target: object, attempt: start.attempt };
	}

	/**
	 * Runs `step` of `fate`. A throw that reaches it is a fault in Chord (the app code that runs inside, an admission's
	 * derive, an abort listener, a holder told, is behind Chord's own catch), and it must not stop the steps after it:
	 * the commit stands, and a restart that began without its successor would hold its new calls until the process
	 * restarts. So the throw is reported (`object_failed`, broken) and the fate reported `ended`. A restarted or retried
	 * object is removed, its holders binding the next object of its identity on the new code (the commit's wake places
	 * them); an end fate's removal is the step that threw, so it is not run again. What the throw left half done on the
	 * object is not undone, and a throw in that removal is reported too: the guarantee is the other fates and their
	 * successors, not a clean failing object.
	 */
	#contained(fate: PlannedFate, step: () => StartedFate): StartedFate {
		const { object } = fate;
		try {
			return step();
		} catch (thrown) {
			const error = this.#fault(object, thrown);
			if (fate.kind === "reload") {
				try {
					object.remove({ kind: "waiting", error });
				} catch (again) {
					this.#fault(object, again);
				}
			}
			return { object: object.label, kind: "ended" };
		}
	}

	/** Reports `thrown`, a fault in Chord while a reload fate of `object` started (`object_failed`, broken). */
	#fault(object: ChordObject, thrown: unknown): ChordError {
		const error = asChordError(thrown, object.label);
		this.report({ kind: "object_failed", object: object.label, failure: { kind: "broken", error } });
		return error;
	}

	/**
	 * The report, once every retry had its first dependency check (a parked one reports why); a restart reports at once
	 * what its readiness found (its successor's own check follows the old attempt's end). `context`'s abort ends only
	 * this wait (`aborted`, its `details` naming what the commit applied: `committed`).
	 */
	async #report(
		started: readonly StartedFate[],
		committed: CommittedReload,
		context: Context,
	): Promise<ReloadedObject[]> {
		const checks = started.map(async (fate): Promise<ReloadedObject> => {
			if (fate.kind === "ended") return { object: fate.object, kind: fate.kind };
			const cause = await this.#checked(fate);
			return cause === undefined
				? { object: fate.object, kind: fate.kind }
				: { object: fate.object, kind: "parked", cause };
		});
		try {
			return await awaitWithContext(Promise.all(checks), context);
		} catch {
			const { added, changed, removed, failed } = committed;
			const details = {
				committed: { added: [...added], changed: [...changed], removed: [...removed], failed: [...failed] },
			};
			throw new ChordError({ code: "aborted", message: "reload: aborted after its commit", details });
		}
	}

	/**
	 * Why a restarted or retried object's new attempt waits, for the report: what a restart's readiness found, at once
	 * (its new attempt's own check follows the old attempt's end), also for a retry of an attempt that still waits for
	 * an open old attempt; otherwise its new attempt's first dependency check.
	 */
	#checked(fate: Extract<StartedFate, { readonly kind: "restarted" | "retried" }>): Promise<FailureCause | undefined> {
		const { target, attempt } = fate;
		if (fate.kind === "restarted" || target.openOldAttempt !== undefined)
			return Promise.resolve(target.readinessCause);
		return attempt.checked;
	}

	/** This host as staging sees it: whom it acts as, its address, its presence lists and its principal keys. */
	#stagingHost(): StagingHost {
		// Setups get presence lists of this host's `P`; staging passes them on as they are.
		const references = (Type: Contract) => this.references(Type);
		return {
			principal: this.principal,
			address: this.address,
			references: references as StagingHost["references"],
			principalKey: (principal, context) => this.principalKeyOf(principal, context),
		};
	}

	async get<C extends Contract>(
		Type: C,
		params: ParamsOf<C>,
		context: Context,
		options: HoldOptions<C> = {},
	): Promise<Reference<C>> {
		const binding = await this.acquire(Type, params, this.#own(), context, options);
		// The binding was built from `Type`'s members.
		return binding.reference as Reference<C>;
	}

	hold<C extends Contract>(
		Type: C,
		params: ParamsOf<C>,
		context: Context,
		options: HoldOptions<C> = {},
	): Reference<C> {
		this.batch.assertOutside("hold");
		// The binding was built from `Type`'s members; unbound, its grantable members are `undefined`.
		return this.#hold(Type, params, this.#own(), context, options).reference as Reference<C>;
	}

	accept(link: Link, options: AcceptOptions<P>, context: Context): void {
		this.#assertOpen();
		this.#link(link, "child", options, context);
	}

	connect(link: Link, options: LinkOptions<P>, context: Context): void {
		this.#assertOpen();
		if (this.#parent.link !== undefined) throw new Error("connect: this host has an open parent link");
		const parent = this.#link(link, "parent", options, context);
		if (parent.open) this.#parent.connected(parent);
	}

	route<N extends string, Q extends Params>(
		Kind: HostKind<N, Q>,
		options: RouteOptions<P, HostKind<N, Q>>,
		context: Context,
	): RouteHandle<HostKind<N, Q>> {
		this.#assertOpen();
		if (this.#state !== "new") throw new Error("route: routes are declared before load");
		if (this.#routes.has(Kind.kind)) throw new Error(`route: ${Kind.kind} is routed already`);
		// The parent of the route's work: its `resolve`s and the holds and calls on its links, aborted when it closes.
		const routing = withAbortSignal(this.#routing.signal, context);
		// A route calls `authorize` with the principals of holds on this host, `P`s, and addresses of `Kind`.
		const route = new Route(
			Kind as unknown as HostKind,
			options as unknown as RouteOptions<Principal, HostKind>,
			this,
			routing,
		);
		this.#routes.set(Kind.kind, route);
		return {
			retry: (address) => route.retry(address.key),
			recover: (address) => route.recover(address.key),
			suspend: (address) => route.suspend(address.key),
		};
	}

	revoke(revocation: R, context: Context): void {
		const count = this.#revoke(revocation, context);
		const parent = context.telemetry;
		// Recorded after the work: a revocation is synchronous, its span only says what it ended.
		if (!untraced(parent)) {
			const attributes = { "chord.host": this.spanHost };
			void chordSpans(parent)("chord.revoke", attributes, (span) => span.setAttributes({ count }));
		}
	}

	/** `revoke`'s work; how many objects it ended and child links it closed. */
	#revoke(revocation: R, context: Context): number {
		let count = 0;
		const key = canonicalJson(revocation, context);
		const revoked = (principal: Principal): boolean =>
			!this.#isOwn(principal, context) && this.#revocationKeys.revokes(principal, key, context);
		// Made where something ends, for whoever still waits on it: no stack, inert as it is (an end copies nothing).
		const error = (label: string): ChordError =>
			stackless({ code: "forbidden", reason: "revoked", message: `${label}: revoked` });
		for (const object of [...this.#objects.values()]) {
			if (object.principal === undefined || !revoked(object.principal)) continue;
			object.end(error(object.label));
			count++;
		}
		// Requests not bound (waiting for the publication or a provider, refused, waiting for their link) end too: nothing
		// revives them.
		const unbound = error("an unbound request");
		this.#unbound.revoke(revoked, unbound);
		for (const link of this.#links) link.revokeUnbound(revoked, unbound);
		// This host's own requests over its paths, linked or not (a route still resolving, a link down): a later link
		// would hold them again (fix round 1).
		for (const holder of this.#pathHolders()) {
			if (holder.kind !== "remote") continue;
			const { principal } = holder.caller;
			if (principal !== undefined && revoked(principal)) holder.revoke(error(holder.label));
		}
		// Down the route links before the child links close: a worker ends the principal's objects with the revocation's
		// error before the closed origins release their holds.
		for (const link of this.#links) if (link.role === "route") link.send({ kind: "revoke", revocation });
		for (const link of [...this.#links]) {
			if (link.role !== "child" || !revoked(link.principal)) continue;
			link.close();
			count++;
		}
		return count;
	}

	updatePrincipal(update: (principal: P) => P | undefined, context: Context): void {
		// Every answer first: one that is refused leaves every link as it is.
		const updated: { readonly link: HostLink; readonly principal: P }[] = [];
		for (const link of this.#links) {
			if (link.role === "parent") continue;
			// Child and route links are stamped with `P`s. Who it is is read before the app's function runs.
			const before = link.principal as P;
			const { kind } = before;
			const key = this.#keyNow(before, context);
			const principal = update(before);
			if (principal === undefined) continue;
			if (principal.kind !== kind || this.#keyNow(principal, context) !== key) {
				throw invalid("args", `updatePrincipal: ${key} would become another party`);
			}
			updated.push({ link, principal });
		}
		if (updated.length === 0) return;
		for (const { link, principal } of updated) link.actAs(principal);
		this.callersReplaced(context);
	}

	/**
	 * The principal key of `principal` as it is now, not the one kept for its object: an app's function that changed the
	 * principal it was given and answers that very object is refused by it.
	 */
	#keyNow(principal: P, context: Context): string {
		return this.#principalKey?.(principal) ?? canonicalJson(principal, context);
	}

	/** Holds here act for other principals than before (`updatePrincipal`, a parent's `principal`): presence shows them. */
	callersReplaced(context: Context): void {
		for (const references of this.#references.values()) references.callersReplaced(context);
	}

	get activity(): Watchable<ActivityCounts> {
		// Its value is an `ActivityCounts`.
		return this.#activity as unknown as Watchable<ActivityCounts>;
	}

	references<C extends Contract>(Type: C): Watchable<readonly Presence<C, P>[]> {
		let references = this.#references.get(Type.name);
		if (references === undefined) {
			references = new References(this.batch);
			for (const object of this.#objects.values()) {
				if (object.served.contract.name !== Type.name) continue;
				for (const holder of object.holders) if (holder.listed) references.record(object, holder);
			}
			this.#references.set(Type.name, references);
		}
		// Entries of `Type`'s objects, acting as `P`s.
		return references as unknown as Watchable<readonly Presence<C, P>[]>;
	}

	async registry<C, V>(R: Registry<C, V>, context: Context, options: GetOptions = {}): Promise<RegistryValue<V>> {
		this.batch.assertOutside("registry");
		this.#assertOpen();
		this.#assertLoadCalled(`registry ${R.name}`);
		const timeout = options.readyTimeout ?? this.timeouts.ready;
		const expired = new AbortController();
		const waiting = withLinkedAbortSignal(expired.signal, context);
		let last: unknown;
		const deadline = setTimeout(() => expired.abort(last ?? notLive(`registry ${R.name}`, timeout)), timeout);
		// The host's close ends the wait at once, `released/closed` (its timer with it).
		const closing = (): void => expired.abort(this.#closedError());
		this.#routing.signal.addEventListener("abort", closing, { once: true });
		try {
			await awaitWithContext(this.#publication.promise, waiting.context);
			this.#assertOpen();
			const value = this.registryRecord(R.name).value(R.version);
			const check = (): boolean => {
				const start = value.start();
				if (usable(start)) return true;
				last = start.error;
				return false;
			};
			if (!check()) await untilUsable(value, check, waiting.context);
			// Its values are the composition as `R`'s version has it, `V`.
			return value as RegistryValue<V>;
		} finally {
			clearTimeout(deadline);
			this.#routing.signal.removeEventListener("abort", closing);
			waiting.release();
		}
	}

	usableRegistry<C, V>(R: Registry<C, V>): RegistryValue<V> | undefined {
		// What `registry` would answer now: nothing before its publication's wait ends, nor once the host closed.
		if (!this.#published || this.#state === "closed") return undefined;
		const value = this.registryRecord(R.name).value(R.version);
		// Its values are the composition as `R`'s version has it, `V`.
		return usable(value.start()) ? (value as RegistryValue<V>) : undefined;
	}

	exportHostData(address: Address, context: Context): AsyncIterableIterator<ArchivePart> {
		return exportHostData(this.#dataSite("exportHostData").store, address, context);
	}

	async importHostData(
		parts: AsyncIterable<unknown> | Iterable<unknown>,
		context: Context,
		options: HostImportOptions = {},
	): Promise<HostDataCounts> {
		return importInto(this.#dataSite("importHostData"), parts, context, options);
	}

	async deleteHostData(address: Address, context: Context, options: HostDeleteOptions = {}): Promise<HostDataCounts> {
		const site = this.#dataSite("deleteHostData");
		const { plugin } = options;
		if (plugin === undefined) return deleteFrom(site, address, context);
		if (!this.#plugins.has(plugin)) throw invalid("args", `deleteHostData: plugin "${plugin}" is not loaded here`);
		// A plugin's data is what the types it serves own: their names are the owners in the store.
		const owners = new Set<string>();
		for (const [name, served] of this.#types) if (served.plugin === plugin) owners.add(name);
		return deleteFrom(site, address, context, owners);
	}

	/** What a host data operation needs of this host; `invalid/args` without a store. */
	#dataSite(what: string): HostDataSite {
		this.batch.assertOutside(what);
		const { store } = this;
		if (store === undefined) throw invalid("args", `${what}: the host has no store`);
		return {
			store,
			batch: this.batch,
			gate: this.hostData,
			objects: () => this.#objects.values(),
			activate: async (owner, context) => {
				const served = this.#types.get(owner);
				if (served === undefined || served.kind !== "local") return undefined;
				const reference = await this.get(served.contract, {}, context);
				return () => reference.release();
			},
		};
	}

	async root<T>(fn: (ctx: Ctx<P>) => Promise<T>, context: Context, options: RootOptions<P> = {}): Promise<T> {
		this.batch.assertOutside("root");
		this.#assertOpen();
		// The scope's ctx acts as `principal`, a `P`: an explicit `undefined` runs anonymous (an HTTP request nobody
		// authenticated), only an omitted one takes the host's.
		const principal = "principal" in options ? options.principal : this.principal;
		const run = fn as (ctx: Ctx) => Promise<T>;
		const trace = options.trace;
		if (trace === undefined || untraced(this.telemetry))
			return this.#roots.run(run, principal, this.#counted(context));
		const attributes = { "chord.host": this.spanHost, ...trace.attributes };
		return this.telemetry.startSpan({ name: trace.name, attributes }, async (span) => {
			try {
				return await this.#roots.run(run, principal, withTelemetry(span, context));
			} catch (error) {
				ended(span, "trace_failed", error, context.abortSignal);
				throw error;
			}
		});
	}

	principalAttributes(principal: P | undefined, context: Context): Readonly<SpanAttributes> {
		if (principal === undefined) return NO_ATTRIBUTES;
		if (this.#principalAttributes !== undefined) return this.#principalAttributes(principal);
		return { "chord.principal": capped(principalKey(principal, context, this.#principalKey)) };
	}

	/**
	 * The names requests here wait for unbound that no plugin here serves (types and registries: `not_served`), sorted;
	 * a name served at another version (`version`) is not among them.
	 */
	unservedNames(): string[] {
		return this.#unbound
			.names()
			.filter((name) => !this.#types.has(name) && this.#registries.get(name)?.providedVersion === undefined);
	}

	/** How many objects here have an activation under way (`ChordObject.activating`). */
	activationsUnderWay(): number {
		let count = 0;
		for (const object of this.#objects.values()) if (object.activating) count++;
		return count;
	}

	/** The registries with contributions here and no provider, each with the newest version contributed, by name. */
	undeclaredRegistries(): { readonly name: string; readonly version: number }[] {
		const found: { readonly name: string; readonly version: number }[] = [];
		for (const record of this.#registries.values()) {
			const version = record.newestContribution;
			if (version !== undefined && record.providedVersion === undefined) found.push({ name: record.name, version });
		}
		return found.sort((a, b) => (a.name < b.name ? -1 : 1));
	}

	/** The record of registry `name` on this host, made by its first use. */
	registryRecord(name: string): RegistryRecord {
		let record = this.#registries.get(name);
		if (record === undefined) {
			record = new RegistryRecord(name, this.batch, (error) => this.report(error), this.#clock);
			this.#registries.set(name, record);
		}
		return record;
	}

	async close(_context: Context): Promise<void> {
		this.batch.assertOutside("close");
		this.#closing ??= this.#close();
		return this.#closing;
	}

	/**
	 * Whether the host published its setups (`load`'s batch): until then requests made here and holds arriving wait in
	 * the unbound index, placed by the publication.
	 */
	get published(): boolean {
		return this.#published;
	}

	/**
	 * `request` cannot bind yet: indexed under `name` (the type or registry it waits for) until woken or ended, waiting
	 * for the publication (no `cause`) or for a provider that fits (`cause`).
	 */
	index(name: string, request: UnboundRequest, cause: FailureCause | undefined): void {
		this.#unbound.add(name, request, cause);
	}

	/**
	 * `binding`, whose object left it (its type removed, its version no longer bound or refused a member: slice 7b §6),
	 * waits unbound with `removal`'s cause under its type's name; a publication places it again.
	 */
	rewait(binding: Binding, Type: Contract, { params, cause, context }: Removal): void {
		this.#wait(binding, Type.name, cause, () => this.#place(binding, Type, params, context));
	}

	/** `request` left the unbound index's wait for `name` (it ended, or a retry checks it again). */
	unindex(name: string, request: UnboundRequest): void {
		this.#unbound.delete(name, request);
	}

	/** Whether the host closes: its objects end through `close`, not through its links. */
	get closing(): boolean {
		return this.#state === "closed";
	}

	/**
	 * A reference to `Type` made by `caller` (its principal, its origin's incarnation), once it is live (`host.get`,
	 * `ctx.get`): a hold, waited for up to the getter's one deadline, across reconnects and through `loading`,
	 * `failed { transient }` and `failed { waiting }`; a broken failure rejects at once, the deadline with the last
	 * failure's error. A getter that gives up releases its reference.
	 */
	async acquire(
		Type: Contract,
		params: unknown,
		caller: Caller,
		context: Context,
		options: FollowedHold,
	): Promise<Binding> {
		this.batch.assertOutside("get");
		const binding = this.#hold(Type, params, caller, context, options);
		const timeout = options.readyTimeout ?? this.timeouts.ready;
		const expired = new AbortController();
		const waiting = withLinkedAbortSignal(expired.signal, context);
		const deadline = setTimeout(() => expired.abort(binding.lastFailure ?? notLive(binding.label, timeout)), timeout);
		try {
			// Old work's getter whose target's activation waits on that work's own drain fails at once (rule 6).
			const target = binding.target;
			const live = binding.live(waiting.context);
			await (target instanceof ChordObject ? this.waitAsOldWork(live, target, Type, context) : live);
			return binding;
		} catch (error) {
			binding.release();
			throw error;
		} finally {
			clearTimeout(deadline);
			waiting.release();
		}
	}

	/**
	 * `waiting` (a getter's or a gate's wait on `target`, for `contract`'s version) as `context` makes it: as old work it
	 * is cut at once with `unavailable/reload_cycle` when it cycles through that work's own drain (`ReloadCycles`);
	 * otherwise as it is.
	 */
	waitAsOldWork<T>(waiting: Promise<T>, target: ChordObject, contract: Contract, context: Context): Promise<T> {
		if (!this.oldWork.of(context)) return waiting;
		const chain = chainAttempts(context);
		return chain.size === 0 ? waiting : this.reloadCycles.wait(waiting, target, contract, chain);
	}

	/** Adds `delta` to the keep-alive count of `kind` (`host.activity`), where the work happens. */
	count(kind: keyof ActivityCounts, delta: number): void {
		this.#activity.count(kind, delta);
	}

	/** `holder` references `object`: listed in its type's presence, if someone asked for it and it is listed. */
	referenced(object: ChordObject, holder: Holder, context: Context): void {
		if (holder.listed) this.#references.get(object.served.contract.name)?.add(object, holder, context);
	}

	/** `holders` of `object` ended: gone from its type's presence. */
	unreferenced(object: ChordObject, holders: Iterable<Holder>, context: Context): void {
		this.#references.get(object.served.contract.name)?.remove(holders, context);
	}

	/**
	 * Reports a background failure to `onError`, its error's stack (and its causes') made text first: an app may keep
	 * what it is told (a log, a queue), and the frames would keep the code that ran when it was raised. A throwing
	 * `onError` has nowhere left to report to.
	 */
	report(error: HostError): void {
		handedOut(reportedError(error));
		try {
			this.#onError(error);
		} catch {
			// Nothing to do: teardowns and attempts go on.
		}
	}

	/**
	 * An unbound reference to an object of `Type` made by `caller`, declared by `dependent` (`undefined` for
	 * `host.get`, `host.hold` and `ctx.get`).
	 */
	reference(Type: Contract, dependent: ChordObject | undefined, caller: Caller, options: GetOptions): Binding {
		this.#assertOpen();
		return this.#binding(Type, dependent, caller, options);
	}

	/**
	 * Binds `binding` to the object for (Type, params) as its principal where its host address puts it (`Destination`):
	 * the object here, created with its first attempt if there is none, or a remote object held over its path. Placed
	 * here, the check is only against the type served here: not served (or of the other kind) or not at the caller's
	 * version and fingerprint, the reference waits unbound, `failed { waiting }`, indexed under the type's name. Returns
	 * the object it bound to; throws as `Destination.reference` does (a broken refusal).
	 */
	bind(binding: Binding, Type: Contract, params: CheckedParams, context: Context): Target | undefined {
		const { principal } = binding.caller;
		const placed = this.#destination.reference(Type, params.params, principal, context);
		if (placed.kind === "path") return this.#bindRemote(binding, Type, params, placed.path, placed.address, context);
		const served = this.#types.get(Type.name);
		const unbound =
			unboundCause(served, Type.kind, Type.name, Type.version, Type.fingerprint) ??
			this.#misplaced(Type, served!, params.params);
		if (unbound !== undefined) {
			// Old work never waits for a code update (rule 2): a version the new code dropped binds the object while its
			// open old attempt still serves it, and fails at once otherwise.
			if (unbound.error.code === "contract_mismatch" && this.oldWork.of(context)) {
				const object = this.#objects.get(this.#identity(served!, params, principal, context));
				if (object === undefined || !object.oldServes(Type.version, Type.fingerprint)) throw unbound.error;
				binding.bind(object);
				return object;
			}
			this.#wait(binding, Type.name, unbound, () => this.#place(binding, Type, params, context));
			return undefined;
		}
		// An anonymous scope (an HTTP request nobody authenticated) is no principal a remote type's factory can serve
		// (Opus's build review F5): refused, never bound as the host.
		if (served!.kind !== "local" && principal === undefined) {
			throw new ChordError({
				code: "forbidden",
				message: `${Type.name}: an anonymous caller gets no remote object`,
			});
		}
		// Checked above: served here at the caller's version.
		const object = this.#object(served!, params, principal, context.telemetry, context, NO_CHAIN, binding.dependent);
		binding.bind(object);
		// A getter waiting for a shared activation links to it (decision "Shared work").
		const activation = object.activationSpan;
		if (activation !== undefined && !untraced(context.telemetry)) context.telemetry.addLink({ context: activation });
		return object;
	}

	/**
	 * Binds `binding` to a remote object over `path` (decision "References share one wire hold"): the one this host
	 * holds for its sharing key, joined with no message (on a path whose route failed to resolve here, a join is a new
	 * request: `path.requested`), or a new one, stored and bound before it attaches (a resolver re-entering `bind` finds
	 * it, and a reference it makes and releases there is not its last). A `self.get` reference (its hold carries its
	 * dependent's chain, Q5), one on a suspended path, and one whose key's object a provider or relay left failed
	 * `waiting` (a new hold is a new request there: a relay's failed route resolves again for it) hold on their own, as
	 * before.
	 */
	#bindRemote(
		binding: Binding,
		Type: Contract,
		params: CheckedParams,
		path: Path,
		address: WireAddress,
		context: Context,
	): RemoteObject {
		const { caller, dependent } = binding;
		const shared = dependent === undefined && !path.suspended;
		const key = shared ? this.#sharingKey(Type, params, address, caller, context) : undefined;
		const found = key === undefined ? undefined : this.#shared.get(path)?.get(key);
		const waiting = found?.state.kind === "failed" && found.state.cause.kind === "waiting";
		if (found !== undefined && !(waiting && path.link !== undefined)) {
			binding.bind(found);
			if (waiting) path.requested(found);
			// A joining getter links to the hold while it is open (decision "Shared work").
			const span = found.span;
			if (span !== undefined && !untraced(context.telemetry)) context.telemetry.addLink({ context: span });
			return found;
		}
		// Owned entries: only the object an entry maps to takes it out, so an ended object never removes a newer one.
		const table = key !== undefined && found === undefined ? this.#tableOf(path) : undefined;
		const unindex =
			table === undefined || key === undefined
				? undefined
				: () => {
						if (table.get(key) === remote) table.delete(key);
					};
		const remote = new RemoteObject(this, Type, params, address, caller, path, dependent, context.telemetry, unindex);
		if (table !== undefined && key !== undefined) table.set(key, remote);
		binding.bind(remote);
		path.attach(remote);
		return remote;
	}

	/** The sharing table of `path`, made by its first shared object. */
	#tableOf(path: Path): Map<string, RemoteObject> {
		let table = this.#shared.get(path);
		if (table === undefined) {
			table = new Map();
			this.#shared.set(path, table);
		}
		return table;
	}

	/**
	 * The key under which references of this host share a remote object: its type, version and fingerprint, its params'
	 * identity key, the address its placement computed (`hostAddress` is not in the fingerprint), and its caller (its
	 * principal's JSON as the wire carries it, and the incarnation it acts with); every part escaped (`joinKey`).
	 */
	#sharingKey(Type: Contract, params: CheckedParams, address: WireAddress, caller: Caller, context: Context): string {
		const { principal, incarnation } = caller;
		// A `hostAddress` returns JSON params (checked where the address is routed or served).
		const placed = joinKey([address.kind, canonicalJson(address.params as JsonValue, context)]);
		return joinKey([
			Type.name,
			String(Type.version),
			Type.fingerprint,
			params.key,
			placed,
			principal === undefined ? "-" : `+${principalJson(principal, context)}`,
			incarnation,
		]);
	}

	/** Where a hold arriving on `link` goes (`Destination.hold`: by the address it names); `released` once the host closed. */
	place(request: HoldRequest, link: HostLink, caller: Caller, context: Context): Placed {
		this.#assertOpen();
		return this.#destination.hold(request, link, caller.principal, context);
	}

	/**
	 * What a hold placed here binds to, acting as `principal`: the object, or why it waits unbound (`failed
	 * { waiting }`): a remote type not served here (`not_served`), not at the hold's version and fingerprint, or whose
	 * params put it on another host (code skew: `version`). Throws for a broken refusal: invalid params, an activation
	 * the hold's chain waits for (`invalid/cycle`, Q5). A new object keeps the hold's chain.
	 */
	serving(request: HoldRequest, params: unknown, principal: Principal, context: Context): Serving {
		const { type, version, fingerprint, chain = NO_CHAIN } = request;
		const served = this.#types.get(type);
		const unbound = unboundCause(served, "remote", type, version, fingerprint);
		if (unbound !== undefined) return { kind: "waiting", cause: unbound };
		// Checked above: a remote type served here.
		const remote = served as Extract<Served, { readonly kind: "remote" }>;
		const checked = checkParams(remote.contract, params, context);
		const misplaced = this.#destination.misplaced(remote.contract, checked.params);
		if (misplaced !== undefined) return { kind: "waiting", cause: { kind: "waiting", error: misplaced } };
		// The hold's carrier with this host's adapter: the first trigger of an object it creates.
		const trigger = parentOf(request.trace, this.telemetry);
		const object = this.#object(remote, checked, principal, trigger, context, chain);
		const activation = object.activationId;
		if (activation !== undefined && chain.includes(activation)) throw this.cycle(chain, activation, [object.label]);
		return { kind: "object", object };
	}

	/**
	 * Where a remote reference of `Type` with `params` acting as `principal` goes now, its path and the address its
	 * holds name, both from one placement: `ref.retry()` places a reference failed for a part past the limits anew
	 * with its own contract (a route may have forgotten its old path, its `hostAddress` may compute another address).
	 * Throws as `Destination.reference` does, and `unavailable` for a type placed here now.
	 */
	placementOf(
		Type: Contract,
		params: ParamsOf<Contract>,
		principal: Principal | undefined,
	): Extract<Placed, { readonly kind: "path" }> {
		// A retry has no context of its own: its admission checks count on none.
		const placed = this.#destination.reference(Type, params, principal, BACKGROUND_CONTEXT);
		if (placed.kind === "path") return placed;
		throw new ChordError({ code: "unavailable", message: `${Type.name} is placed here now` });
	}

	/**
	 * The `invalid/cycle` error of a cycle through `chain` (Q5): its entries from the activation `id` on, by label
	 * where the object is on this host ("…" for other hosts'), then `closing`.
	 */
	cycle(chain: readonly string[], id: string, closing: readonly string[]): ChordError {
		const labels = new Map([...this.#objects.values()].map((each) => [each.activationId, each.label]));
		const cycle = chain.slice(chain.indexOf(id)).map((entry) => labels.get(entry) ?? "…");
		return invalid("cycle", `dependency cycle: ${[...cycle, ...closing].join(" → ")}`);
	}

	/**
	 * The principal key of `principal` (`HostOptions.principalKey`): a route's admission keeps one decision per key, a
	 * facet keeps data per principal by it (`FacetHost.principalKey`).
	 */
	principalKeyOf(principal: Principal, context: Context): string {
		// Principals on this host are `P`s: its own, and the ones its links stamp.
		return principalKey(principal as P, context, this.#principalKey);
	}

	/** A new origin number for `side`, which relays holds upstream; registered in `relays` until it closes. */
	relayOrigin(side: ProviderSide): number {
		const origin = this.#nextOrigin++;
		this.relays.set(origin, side);
		return origin;
	}

	/**
	 * A route's link, its work under the route's `context`: registered with the host and its heartbeat; one closed
	 * already is returned closed. `opened` is told the peer's incarnation once its `hello` arrived.
	 */
	routeLink(
		link: Link,
		options: LinkOptions<Principal>,
		context: Context,
		opened?: (incarnation: string) => void,
	): HostLink {
		return this.#link(link, "route", options, context, opened);
	}

	/** A link completed its handshake: a route's address resolves again once if it drops. */
	linkOpened(link: HostLink): void {
		if (link.role !== "route") return;
		for (const route of this.#routes.values()) route.opened(link);
	}

	/**
	 * Forgets a link once it closed: the origins relaying to it, then the parent's path or its route's address are
	 * told; the heartbeat may stop.
	 */
	unlink(link: HostLink): void {
		this.#links.delete(link);
		for (const relay of this.relays.values()) relay.unlinked(link);
		if (this.#links.size === 0) {
			clearInterval(this.#ticking);
			this.#ticking = undefined;
		}
		if (link.role === "parent") this.#parent.disconnected(link);
		if (link.role === "route") for (const route of this.#routes.values()) if (route.closed(link)) break;
	}

	/** Moves `object` behind every object that went live before it (close ends in reverse); its backoff is over. */
	wentLive(object: ChordObject): void {
		this.#objects.delete(object.identity);
		this.#objects.set(object.identity, object);
		this.backoff.delete(object.identity);
	}

	/** Drops an ended object (once, before a next instance of its identity exists). */
	forget(object: ChordObject): void {
		this.#objects.delete(object.identity);
		this.backoff.ended(object.identity);
	}

	/** Records a teardown for `identity`: its next attempt waits for it and for every earlier one still running. */
	ending(identity: string, teardown: Promise<void>): void {
		const previous = this.#endings.get(identity);
		const ending = previous === undefined ? teardown : Promise.all([previous, teardown]).then(() => {});
		this.#endings.set(identity, ending);
		void ending.then(() => {
			if (this.#endings.get(identity) === ending) this.#endings.delete(identity);
		});
	}

	/** What the next attempt for `identity` waits for: its previous instances' teardowns, if any still run. */
	endingOf(identity: string): Promise<void> | undefined {
		return this.#endings.get(identity);
	}

	/**
	 * A reference to `Type` made by `caller` for `host.hold` and getters: params checked at once (`invalid/params`,
	 * also before `load`), its follow set declared (`invalid/member` at once: before it is placed, so a hold names it),
	 * then placed (`#place`); before the host's publication it waits in the unbound index, `loading`, and the
	 * publication places it.
	 */
	#hold(Type: Contract, params: unknown, caller: Caller, context: Context, options: FollowedHold): Binding {
		this.#assertOpen();
		this.#assertLoadCalled(Type.name);
		const checked = checkParams(Type, params, context);
		const binding = this.#binding(Type, undefined, caller, options);
		if (options.follow !== undefined) binding.declareFollows(options.follow);
		const place = (): void => this.#place(binding, Type, checked, context);
		if (this.#published) place();
		else this.#wait(binding, Type.name, undefined, place);
		return binding;
	}

	/**
	 * Places a reference (`bind`); where it cannot go (a `hostAddress` or `authorize` that throws or refuses) fails it
	 * broken, until `ref.retry()` places it again. One woken after the host closed ends as the close ended the others.
	 */
	#place(binding: Binding, Type: Contract, checked: CheckedParams, context: Context): void {
		if (this.#state === "closed") {
			binding.end(this.#closedError());
			return;
		}
		try {
			this.bind(binding, Type, checked, context);
		} catch (error) {
			const again = (): void => this.#place(binding, Type, checked, context);
			binding.refuse({ kind: "broken", error: asChordError(error, Type.name) }, again);
		}
	}

	/**
	 * The provider's own host-address check of a remote `Type` placed here by the consumer's contract, against the one
	 * served (`invalid/host_address`, `waiting`: code skew); none when both have the same `hostAddress` (the consumer
	 * computed it with the provider's function) or the type is local. A provider's `hostAddress` that throws throws.
	 */
	#misplaced(Type: Contract, served: Served, params: ParamsOf<Contract>): FailureCause | undefined {
		if (served.kind !== "remote" || contractData(Type).hostAddress === contractData(served.contract).hostAddress) {
			return undefined;
		}
		const error = this.#destination.misplaced(served.contract, params);
		return error === undefined ? undefined : { kind: "waiting", error };
	}

	/** Leaves `binding` unbound in the index under `name`: `cause` (`waiting`), or none before the publication. */
	#wait(binding: Binding, name: string, cause: FailureCause | undefined, place: () => void): void {
		binding.wait(cause, place, () => this.#unbound.delete(name, binding));
		this.#unbound.add(name, binding, cause);
	}

	/** A new reference's binding made by `caller`; its parked calls wait its `readyTimeout`. */
	#binding(Type: Contract, dependent: ChordObject | undefined, caller: Caller, options: GetOptions): Binding {
		const timeout = options.readyTimeout ?? this.timeouts.ready;
		return new Binding(Type, this.batch, dependent, caller, timeout, this.events);
	}

	/** This host as the maker of its own references: its principal and incarnation. */
	#own(): Caller {
		return { principal: this.principal, incarnation: this.incarnation };
	}

	/** Whether `principal` is this host's own (by principal key): revocation never touches it. */
	#isOwn(principal: Principal, context: Context): boolean {
		const own = this.principal;
		if (own === undefined) return false;
		// Principals on this host are `P`s: its own, and the ones its links stamp.
		return (
			principalKey(own, context, this.#principalKey) === principalKey(principal as P, context, this.#principalKey)
		);
	}

	/**
	 * `context` for work this host does under it (a link's, a root scope's): one without a span carries this host's
	 * adapter's metrics (`countingOnly`), so the cost counters of that work reach the adapter (review L6).
	 */
	#counted(context: Context): Context {
		const counting = this.#counting;
		if (counting === undefined || context.telemetry !== NOOP_TELEMETRY_CONTEXT) return context;
		return withTelemetry(counting, context);
	}

	/** A new link of `role`, registered with the heartbeat while open. */
	#link(
		link: Link,
		role: LinkRole,
		options: AcceptOptions<Principal>,
		context: Context,
		opened?: (incarnation: string) => void,
	): HostLink {
		const { principal, trusted = false, codec = binaryCodec, admittedOrigin } = options;
		const limits = linkLimits(trusted, options.limits);
		const made = new HostLink(
			this,
			link,
			{ role, principal, admittedOrigin, trusted, codec, limits, ...(opened === undefined ? {} : { opened }) },
			this.#counted(withoutAbortSignal(context)),
		);
		if (!made.open) return made;
		this.#links.add(made);
		if (this.#ticking === undefined) {
			const { ping, close } = this.#heartbeat;
			const every = Math.min(ping, close) / 10;
			let last = Date.now();
			this.#ticking = setInterval(() => {
				const now = Date.now();
				// A tick a whole interval late is time this process did not run (a sleeping laptop, a blocked event loop).
				const late = now - last - every;
				const paused = late >= every ? late : 0;
				last = now;
				for (const each of [...this.#links]) each.tick(now, paused, ping, close);
			}, every);
		}
		return made;
	}

	/** The identity of `served`'s object for `params` and `principal` (a remote type's includes its principal key). */
	#identity(served: Served, params: CheckedParams, principal: Principal | undefined, context: Context): string {
		if (served.kind === "local") return identityKey(served.contract, params.key);
		// A host serving remote types has a principal, which its references act as unless a link stamped its own (only
		// `P`s).
		return identityKey(served.contract, params.key, principalKey(principal as P, context, this.#principalKey));
	}

	/**
	 * The object for `params` (checked by L1) and, for a remote type, `principal` (its key is part of the identity),
	 * created if there is none; its first attempt starts at once, or when its identity's backoff window ends. A new one
	 * keeps the activation chain it is created for (Q5): `chain` (a hold's), or that of `dependent`'s activation when
	 * an activation declared it, so its own holds over links carry that chain on. A new one's first activation span
	 * links to `trigger` (decision "Shared work").
	 */
	#object(
		served: Served,
		params: CheckedParams,
		principal: Principal | undefined,
		trigger: TelemetryContext,
		context: Context,
		chain: readonly string[] = NO_CHAIN,
		dependent?: ChordObject,
	): ChordObject {
		const { params: checked, key } = params;
		const identity = this.#identity(served, params, principal, context);
		let object = this.#objects.get(identity);
		if (object === undefined) {
			// Shared by every getter: one getter's cancellation does not cancel it (its context drops the signal, and keeps
			// the rest of the creator's only for its first activation: `CreatorContext`).
			const owner = served.kind === "local" ? undefined : principal;
			const created = dependent?.activationChain() ?? chain;
			object = new ChordObject(this, served, checked, owner, key, identity, trigger, context, created);
			this.#objects.set(identity, object);
			try {
				if (!this.backoff.waiting(identity)) object.attempt();
			} catch (fault) {
				// Its first attempt threw (a fault in Chord): this instance leaves, so no object waits without an attempt
				// and the next request for the identity starts afresh; the caller gets the fault as before.
				try {
					object.remove({ kind: "waiting", error: asChordError(fault, object.label) });
				} catch (again) {
					// Reported apart: the caller gets the first attempt's fault, the reason it was removed.
					this.#fault(object, again);
				}
				throw fault;
			}
		}
		return object;
	}

	/**
	 * Closes the links, then ends every object at once and tears them down one by one, the last to go live first, after
	 * the endings already running.
	 */
	async #close(): Promise<void> {
		this.#state = "closed";
		this.#routing.abort(this.#closedError());
		// Links first, children, routes, then the parent: no `gone` goes out for the objects ending below.
		const links = [...this.#links];
		for (const role of ["child", "route", "parent"]) for (const link of links) if (link.role === role) link.close();
		// Remote references end now: their parked calls reject `released`, no later link holds them.
		const closed = this.#closedError();
		// Code outside objects stops at its next use of Chord: an `fn` waiting in `sleep(ms, ctx)` ends.
		this.#roots.close(closed);
		for (const holder of this.#pathHolders()) if (holder.kind === "remote") holder.lost(closed);
		// At the fence too: requests still waiting for a publication or a provider end as the others did, and gets
		// waiting for a publication that will not come fail now, not after the slow closes below (fix round 1).
		this.#unbound.close(closed);
		this.#clock.close();
		this.#publication.resolve();
		this.backoff.clear();
		// Every object is sealed before any teardown releases a reference, so none ends in the background.
		const objects = [...this.#objects.values()].reverse();
		const teardowns = objects.map((object) => object.stop());
		await Promise.all(this.#endings.values());
		const failures: CloseFailed[] = [];
		for (const tearDown of teardowns) failures.push(...(await tearDown()));
		for (const object of objects) object.unbindSets();
		this.#types.clear();
		// Their facets keep their factories' closures (which may keep objects' handles).
		this.#plugins.clear();
		for (const record of this.#registries.values()) record.close();
		this.#registries.clear();
		this.store?.detach();
		if (failures.length > 0) {
			const message = `host.close: ${failures.length} native close(s) threw`;
			throw new AggregateError(
				failures.map(({ error }) => error),
				message,
			);
		}
	}

	/** Every holder of the parent path, the unplaced one and every route's paths: this host's requests over links. */
	#pathHolders(): Upstream[] {
		const routed = [...this.#routes.values()].flatMap((route) => route.holders());
		return [...this.#parent.holders(), ...this.unplaced.holders(), ...routed];
	}

	/** The store stopped after a backend error (it tells the host once): reported, and the host closes. */
	#storageFailed(error: unknown): void {
		this.report({ kind: "storage_failed", error });
		this.#closing ??= this.#close();
		// The app's own `close` returns this closing and gets its failures.
		this.#closing.catch(() => {});
	}

	/** A backoff window ended: the identity's object is retried; without one the entry goes. */
	#due(identity: string): void {
		const object = this.#objects.get(identity);
		if (object === undefined) this.backoff.delete(identity);
		else object.attempt();
	}

	/**
	 * Publishes the staged plugins of `facets` (by name), inside the publication's batch: the registries they serve
	 * served, their facet contributions entered into the tables (the types are the staged table's, set by the caller).
	 */
	#publish(staged: Staged, facets: ReadonlyMap<string, Facet<P>>): void {
		for (const [name, facet] of facets) {
			const plugin = staged.plugins.get(name)!;
			for (const [registry, { registry: token, provider }] of plugin.registries) {
				this.registryRecord(registry).serve(token.version, provider);
			}
			const contributions = plugin.contributions.map(({ registry, value }) =>
				contributionOf(
					this.registryRecord(registry.name),
					{ plugin: name, type: undefined },
					registry.version,
					value,
				),
			);
			for (const contribution of contributions) contribution.record.add(contribution);
			this.#plugins.set(name, { facet, staged: plugin, contributions });
		}
	}

	#assertOpen(): void {
		if (this.#state === "closed") throw this.#closedError();
	}

	/**
	 * A request of this host's own (`get`, `hold`, `registry`, a root's `ctx.get`) for `name` before its first `load`
	 * would wait for a publication nobody started: it throws `not_ready` at once (decision "Mistakes that wait are
	 * reported at once" (a)). Holds arriving on its links before `load` still wait for the publication (a worker
	 * connects first, W6).
	 */
	#assertLoadCalled(name: string): void {
		if (this.#state !== "new") return;
		const fix = "call host.load first (a host with nothing to load calls load([]))";
		throw new ChordError({ code: "not_ready", message: `${name}: the host has not loaded; ${fix}` });
	}

	#closedError(): ChordError {
		return new ChordError({ code: "released", reason: "closed", message: "the host is closed" });
	}
}

/**
 * Why a reference to a type of `kind` at `version` and `fingerprint`, placed here, cannot bind to `served` (the type of
 * that name served here): not served, or as the other kind (`unavailable`); another version or fingerprint
 * (`contract_mismatch`); `undefined` when it binds. Both wait for a publication: `failed { waiting }`.
 */
function unboundCause(
	served: Served | undefined,
	kind: Contract["kind"],
	name: string,
	version: number,
	fingerprint: string,
): FailureCause | undefined {
	if (served === undefined || served.kind !== kind) {
		return { kind: "waiting", error: new ChordError({ code: "unavailable", message: `${name} is not served here` }) };
	}
	const { contract } = served;
	if (binds(served.provider, version, fingerprint)) return undefined;
	const message = `${name} v${version} does not match the served v${contract.version}`;
	return { kind: "waiting", error: new ChordError({ code: "contract_mismatch", message }) };
}

/**
 * Waits until `usable()` (a registry value's check, which records its last error) holds, checked at every change the
 * value tells its waiters of (after the batch that made it); rejects when `context` aborts or the value closes. It
 * waits on the value only while it runs.
 */
async function untilUsable(value: RegistryValueSource, usable: () => boolean, context: Context): Promise<void> {
	let changed = Promise.withResolvers<void>();
	const release = value.wait({
		dependencyMoved: () => queueMicrotask(() => changed.resolve()),
		// The value closed with its host: the wait ends with the close's error.
		closed: (error) => changed.reject(error),
	});
	try {
		while (!usable()) {
			await awaitWithContext(changed.promise, context);
			changed = Promise.withResolvers<void>();
		}
	} finally {
		release();
	}
}

/** What a reload reports when its `step` after its commit threw on `name`: `reload_step_failed`. */
function stepFailed(step: ReloadStep, name: string): (error: ChordError) => HostError {
	return (error) => ({ kind: "reload_step_failed", step, name, error });
}

/** The `aborted` error of a reload whose context aborted before its commit: nothing changed. */
function reloadAborted(): ChordError {
	return new ChordError({ code: "aborted", message: "reload: aborted" });
}

/** The error of a plugin name given twice: the second is refused. */
function loadedTwice(name: string): Error {
	// Kept in a report the app may keep: an inert copy (its frames would be the staging's, and keep the facets given).
	return keptError(new Error(`plugin "${name}" is loaded twice`));
}

/** Whether registry provider `served` serves readers of `version`: its own, or an older one its `accepts` maps back. */
function registryServes(served: StagedRegistry, version: number): boolean {
	const provided = served.registry.version;
	return provided === version || (provided > version && served.provider.accepts?.[version]?.value !== undefined);
}

/** The error a report carries (a failure's cause's), `undefined` for a report of a state with none. */
function reportedError(error: HostError): unknown {
	switch (error.kind) {
		case "activation_failed":
		case "object_failed":
			return error.failure.error;
		case "registry_conflict":
		case "contribution_refused":
		case "registry_undeclared":
		case "close_timeout":
		case "drain_timeout":
		case "link_closed":
		case "job_interrupted":
		case "job_dropped":
		case "parked_long":
			return undefined;
		default:
			return error.error;
	}
}
