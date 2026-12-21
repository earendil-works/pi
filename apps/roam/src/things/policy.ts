// Device policy's installed snapshot and its judgements (target §4, "Policy"): what the things store installs
// (`PolicyNow`: the compile, `compilePolicy` in `policy-compile.ts`, with F2's locks and the keepers' declarations),
// and the judgements every reader makes with it: a row (`rowBlock`), a make (`makeBlock`), an owner's write of what a
// thing runs (`writeBlock`), a connection's attempt (`runBlock`) and a write of a locked field (`lockRefusal`,
// `checkLocks`). Nothing here reads a store or waits: the store installs, the readers judge synchronously, a
// transaction's check included.

import { withAbortSignal, withoutAbortSignal } from "@earendil-works/chord/context";
import {
	ChordError,
	type Context,
	forbidden,
	isChordError,
	type JsonValue,
	type KindName,
	lit,
	type MessageData,
	type NativeWatchable,
	obj,
	oneOf,
	opt,
	type PluginName,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import type { KeptClaim } from "@earendil-works/pi-roam/v1/server";
// The config layers straight from their file: `/v1` re-exports this module, a value read at load needs its source.
import type { ConfigGeneration, ConfigLayer } from "../api/v1/shared/config-layer.ts";
import type { Block } from "./block.ts";
import type { RegisteredKind } from "./contract.server.ts";
import type { KindFacts } from "./kind-facts.ts";
import { messages, refusalKey } from "./messages.ts";
import {
	atLeast,
	type CompiledPolicy,
	type KindPolicy,
	matches,
	type RestrictingLayer,
	sameRuns,
	strongest,
	type ThingRuns,
	urlParts,
} from "./policy-compile.ts";
import { CHANGING, RunsStored, SET, UNJUDGED } from "./tables.ts";
import { sameValue } from "./world-rows.ts";

/** The schema of `Current` (`hooks.ts`): `Things.settleRuns`' argument. */
export const CurrentSchema = union([
	obj({ kind: lit("known"), runs: RunsStored }),
	obj({ kind: lit("unknown"), why: str() }),
]);

/** A keeper's declaration as the store resolved it: the strongest layer listing the id, and what it runs. */
export type Declaration = {
	readonly layer: ConfigLayer;
	readonly keeper: PluginName;
	readonly file: string;
	/** What the declared value runs (`null`: a kind without runs, or a value its kind's schema refuses). */
	readonly runs: ThingRuns | null;
};

/** A locked field: the value it must keep, or frozen (only an unchanged write passes) until its value is bound. */
export type LockedField = { readonly kind: "value"; readonly value: JsonValue } | { readonly kind: "frozen" };

/** A seeded kind's lock state: who, the seeded thing it binds, the registration it was settled for. */
export type LockEntry = {
	readonly by: ConfigLayer;
	/** The seeded thing it binds; `""` while the seed isn't made yet (every row of the kind then held back). */
	readonly seed: ThingId | "";
	/** The registration it was settled for (an identity fence). */
	readonly registration: RegisteredKind;
	/** The locked fields: each frozen from the request until its value is bound. */
	readonly fields: ReadonlyMap<string, LockedField>;
};

/**
 * A requested lock not yet in force: being applied (since its attempt began: its deadline counts from then; a request
 * gated again after a release begins a new attempt), or held closed with its reason.
 */
export type LockGate = LockEntry &
	({ readonly kind: "applying"; readonly since: number } | { readonly kind: "heldClosed"; readonly why: MessageData });

/** The installed snapshot: everything every reader judges by, installed together. */
export type PolicyNow = {
	readonly compiled: CompiledPolicy;
	/** Requested locks not yet in force. */
	readonly gates: ReadonlyMap<KindName, LockGate>;
	/** Locks in force. Released: absent from both maps. */
	readonly locked: ReadonlyMap<KindName, LockEntry>;
	/** The keepers' declarations, resolved per id. */
	readonly declared: ReadonlyMap<ThingId, Declaration>;
	/**
	 * The things a switch keeps while it is locked on (`LockedKeeps`), resolved per id: each its switch (`protects`;
	 * resolved by the store beside the declarations).
	 */
	readonly keeps: ReadonlyMap<ThingId, LockedKeep["lock"]>;
};

/** A thing a switch keeps while it is locked on: its kind and key, and the switch (a kind's locked field). */
export type LockedKeep = {
	readonly kind: KindName;
	readonly key: string;
	readonly lock: { readonly kind: KindName; readonly field: string };
};

/** The part of the snapshot one kind's consumers depend on. */
export type PolicySlice = {
	readonly policy: KindPolicy | undefined;
	readonly gate: LockGate | undefined;
	readonly locked: LockEntry | undefined;
};

/** A thing's fact state (`tables.ts` constants). */
export type RunsState = typeof UNJUDGED | typeof SET | typeof CHANGING;

/** A thing's row as the judgements read it (the World's cached columns, or `Things.judgedRow`'s answer). */
export const JudgedRowSchema = obj({
	thing: ThingId,
	runsState: oneOf(UNJUDGED, SET, CHANGING),
	/** The committed value, when `SET`. */
	runs: opt(RunsStored),
	/** Its keeper (`""`: not kept) and the keeper's file. */
	keptBy: str<PluginName | "">(),
	keptFile: str(),
});

/** A thing's row as the judgements read it (see the schema). */
export type JudgedRow = Static<typeof JudgedRowSchema>;

/** Who writes what a thing runs: a caller of the owner's setter, or the keeper of the thing's file. */
export type Writer =
	| { readonly kind: "caller" }
	| {
			readonly kind: "keeper";
			readonly keeper: PluginName;
			readonly file: string;
			readonly generation: ConfigGeneration;
	  };

/** The slice of `now` kind `facts`' consumers depend on. */
export function policySlice(now: PolicyNow, facts: KindFacts): PolicySlice {
	return {
		policy: now.compiled.of(facts),
		gate: now.gates.get(facts.kind),
		locked: now.locked.get(facts.kind),
	};
}

/**
 * Whether two slices are the same, part by part by identity; `undefined` on either side is a kind with no
 * registration (no slice yet): equal only to `undefined`.
 */
export function sameSlice(a: PolicySlice | undefined, b: PolicySlice | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.policy === b.policy && a.gate === b.gate && a.locked === b.locked;
}

/**
 * Whether `block` binds server code too: every restriction does; a lock's (`applying`, `unapplied`, `locked`) don't
 * (server code and the lock's applier keep their ticks; `locked` is an old override, which server code may clean up).
 */
export function bindsServer(block: Block): boolean {
	return block.reason !== "applying" && block.reason !== "unapplied" && block.reason !== "locked";
}

/** The lock state of a kind: requested, in force, or none. */
type LockOf =
	| { readonly kind: "gate"; readonly entry: LockGate }
	| { readonly kind: "locked"; readonly entry: LockEntry }
	| { readonly kind: "none" };

/** Kind `kind`'s lock state in `now`. */
function lockOf(now: PolicyNow, kind: KindName): LockOf {
	const gate = now.gates.get(kind);
	if (gate !== undefined) return { kind: "gate", entry: gate };
	const locked = now.locked.get(kind);
	return locked === undefined ? NO_LOCK : { kind: "locked", entry: locked };
}

/** No lock. */
const NO_LOCK: LockOf = { kind: "none" };

/**
 * Why row `row` of kind `facts` gives nothing now (`undefined`: admitted). `facts` `undefined`: its kind has no
 * registration now. A changing row is closed before every early allow; a lock's gate before the restrictions.
 */
export function rowBlock(now: PolicyNow, facts: KindFacts | undefined, row: JudgedRow): Block | undefined {
	if (row.runsState === CHANGING) return CHECKING;
	if (facts === undefined) return now.compiled.restricts ? UNREGISTERED : undefined;
	const lock = lockBlock(now, facts.kind, row.thing);
	if (lock !== undefined) return lock;
	return restrictionBlock(now, facts, row);
}

/** The lock part of `rowBlock`: a gate holds back the seed (every row while it has none) and every other thing. */
export function lockBlock(now: PolicyNow, kind: KindName, thing: ThingId): Block | undefined {
	const lock = lockOf(now, kind);
	switch (lock.kind) {
		case "gate":
			if (lock.entry.seed === "") return { reason: "applying", by: lock.entry.by };
			if (thing !== lock.entry.seed) return { reason: "locked", by: lock.entry.by };
			return { reason: lock.entry.kind === "applying" ? "applying" : "unapplied", by: lock.entry.by };
		case "locked":
			return thing === lock.entry.seed ? undefined : { reason: "locked", by: lock.entry.by };
		case "none":
			return undefined;
	}
}

/** The restrictions' part of `rowBlock`, after the changing mark and the lock (see there). */
export function restrictionBlock(now: PolicyNow, facts: KindFacts, row: JudgedRow): Block | undefined {
	const p = now.compiled.of(facts);
	if (p === undefined) return undefined;
	if (p.invalid !== undefined) return { reason: "invalid", by: p.invalid.by };
	if (p.make.rule === "none") return { reason: "noMake", by: p.make.by };
	if (facts.restrict === "runs" && row.runsState !== SET) return { reason: "checking", by: strongest(p) };
	if (p.make.rule === "listed" && !listedNow(now, facts, row, p.make.by))
		return { reason: "notListed", by: p.make.by };
	return row.runs === undefined ? undefined : runsBlock(p, row.runs);
}

/** A changing row's block. */
const CHECKING: Block = { reason: "checking" };

/** A row of a kind with no registration, while anything is restricted. */
const UNREGISTERED: Block = { reason: "unregistered" };

/**
 * Whether row `row` is listed as `make: "listed"` at `by` asks: a declaration for it at least that strong, by the
 * row's own keeper and file, and for a kind with runs its committed value equal to the declared one.
 */
function listedNow(now: PolicyNow, facts: KindFacts, row: JudgedRow, by: RestrictingLayer): boolean {
	const declared = now.declared.get(row.thing);
	if (declared === undefined || !atLeast(declared.layer, by)) return false;
	if (declared.keeper !== row.keptBy || declared.file !== row.keptFile) return false;
	if (facts.restrict !== "runs") return true;
	return declared.runs !== null && row.runs !== undefined && sameRuns(declared.runs, row.runs);
}

/** Why what `runs` is refused by `p`'s `deny` and `allow` (its URL read once, and only when a matcher asks). */
function runsBlock(p: KindPolicy, runs: ThingRuns): Block | undefined {
	if (p.deny.length === 0 && p.allow.length === 0) return undefined;
	const url = runs.kind === "url" ? urlParts(runs.url) : undefined;
	for (const { by, matcher } of p.deny) if (matches(matcher, runs, url)) return { reason: "notAllowed", by };
	for (const { by, matchers } of p.allow)
		if (!matchers.some((matcher) => matches(matcher, runs, url))) return { reason: "notAllowed", by };
	return undefined;
}

/**
 * Why a make of `thing` (the id the make allocated or derived) of kind `facts` running `runs` (`undefined`: a kind
 * without runs) is refused; `kept`: the keeper's claim it is made with. A lock refuses a caller's make (the seed's
 * server make passes, as every server make does: a lock binds no server code).
 */
export function makeBlock(
	now: PolicyNow,
	facts: KindFacts,
	thing: ThingId,
	runs: ThingRuns | undefined,
	kept: KeptClaim | null,
	caller: "wire" | "server",
): Block | undefined {
	if (caller === "wire") {
		const lock = now.gates.get(facts.kind) ?? now.locked.get(facts.kind);
		if (lock !== undefined) return { reason: "locked", by: lock.by };
	}
	const p = now.compiled.of(facts);
	if (p === undefined) return undefined;
	if (p.invalid !== undefined) return { reason: "invalid", by: p.invalid.by };
	if (p.make.rule === "none") return { reason: "noMake", by: p.make.by };
	if (p.make.rule === "listed" && !declaredAs(now, facts, thing, runs, kept, p.make.by))
		return { reason: "notListed", by: p.make.by };
	return runs === undefined ? undefined : runsBlock(p, runs);
}

/**
 * Whether `thing`, kept as `kept` claims and running `runs`, is what a declaration at least as strong as `by` lists:
 * the claim and the declaration that strong, naming the same keeper and file, and for a kind with runs the same value.
 */
function declaredAs(
	now: PolicyNow,
	facts: KindFacts,
	thing: ThingId,
	runs: ThingRuns | undefined,
	kept: KeptClaim | null,
	by: RestrictingLayer,
): boolean {
	if (kept === null || !atLeast(kept.layer, by)) return false;
	const declared = now.declared.get(thing);
	if (declared === undefined || !atLeast(declared.layer, by)) return false;
	if (declared.keeper !== kept.keeper || declared.file !== kept.file) return false;
	if (facts.restrict !== "runs") return true;
	return declared.runs !== null && runs !== undefined && sameRuns(declared.runs, runs);
}

/**
 * Why an owner's live write of `runs` over row `row` of kind `facts` by `writer` is refused, at its commit: the whole
 * rule for the new value (a listed kind's writer must be the row's keeper and file, writing the declared value).
 */
export function writeBlock(
	now: PolicyNow,
	facts: KindFacts,
	row: JudgedRow,
	runs: ThingRuns,
	writer: Writer,
): Block | undefined {
	const p = now.compiled.of(facts);
	if (p === undefined) return undefined;
	if (p.invalid !== undefined) return { reason: "invalid", by: p.invalid.by };
	if (p.make.rule === "none") return { reason: "noMake", by: p.make.by };
	if (p.make.rule === "listed") {
		const listed =
			writer.kind === "keeper" &&
			writer.keeper === row.keptBy &&
			writer.file === row.keptFile &&
			listedNow(now, facts, { ...row, runs }, p.make.by);
		if (!listed) return { reason: "notListed", by: p.make.by };
	}
	return runsBlock(p, runs);
}

/**
 * Whether running `captured` is allowed by a thing's judgement `source` (`ThingBlocks`'): no block, and the row's
 * committed `runs` equal to it (an attempt captured before a change of what it runs is stale: "checking").
 */
export function runBlock(
	source: { readonly block: Block | null; readonly runs: ThingRuns | null },
	captured: ThingRuns,
): Block | undefined {
	if (source.block !== null) return source.block;
	if (source.runs === null || !sameRuns(source.runs, captured)) return CHECKING;
	return undefined;
}

/**
 * Why a write of locked field `field` of thing `thing` of kind `kind` from `from` to `to` is refused (`undefined`: it
 * isn't). A lock requested or in force binds only the kind's seeded thing (none while the seed isn't made: a thing's
 * id is never `""`); a write passes when it leaves the field unchanged or writes its bound value (a frozen field: only
 * unchanged), whoever writes it.
 */
export function lockRefusal(
	now: PolicyNow,
	kind: KindName,
	thing: ThingId,
	field: string,
	from: JsonValue,
	to: JsonValue,
): ChordError | undefined {
	const entry = now.gates.get(kind) ?? now.locked.get(kind);
	if (entry === undefined || thing !== entry.seed) return undefined;
	const locked = entry.fields.get(field);
	if (locked === undefined || sameValue(from, to)) return undefined;
	if (locked.kind === "value" && sameValue(to, locked.value)) return undefined;
	return forbidden(`things: ${kind}'s ${field} is locked by ${entry.by}`, {
		message: messages.message("policyLocked", entry.by),
	});
}

/** Whether `error` is a lock's refusal of a write (`lockRefusal`, `checkLocks`): what a writer falls back on. */
export function isLockRefusal(error: unknown): boolean {
	return isChordError(error, "forbidden") && refusalKey(error) === "policyLocked";
}

/** Whether `error` is the refusal of a thing's removal while a lock keeps it (`keptRefusal`'s, the thing itself). */
export function isKeptRefusal(error: unknown): boolean {
	return isChordError(error, "forbidden") && refusalKey(error) === "policyKept";
}

/**
 * `lockRefusal` over each change of thing `thing` of kind `kind`, for a store write's `tx.check`, through the factory's
 * handle `policy`: throws the first refusal, and `policyUnavailable` while the things store isn't open. A write whose
 * call `ctx` was cancelled by its commit is refused too (its cancellation's reason): a write queued before its caller
 * went (a person's page gone, a push given up) never lands after the caller was told it failed.
 */
export function checkLocks(
	policy: Pick<NativeWatchable<PolicyNow | undefined>, "value">,
	kind: KindName,
	thing: ThingId,
	changes: readonly { readonly field: string; readonly from: JsonValue; readonly to: JsonValue }[],
	ctx: Pick<Context, "abortSignal">,
): void {
	// Chord drops a transaction's cancellation once it is queued: the commit's check is where a cancelled call stops.
	ctx.abortSignal?.throwIfAborted();
	const now = policyNow(policy);
	for (const { field, from, to } of changes) {
		const refused = lockRefusal(now, kind, thing, field, from, to);
		if (refused !== undefined) throw refused;
	}
}

/**
 * The switch that protects thing `thing` from removal now (`undefined`: none): a locked keep of it whose switch is
 * locked, requested or in force, with its field bound to `true` or still frozen (a requested lock protects from its
 * request: until its value is bound, fail closed).
 */
export function protects(now: PolicyNow, thing: ThingId): LockedKeep["lock"] | undefined {
	const lock = now.keeps.get(thing);
	if (lock === undefined) return undefined;
	const entry = now.gates.get(lock.kind) ?? now.locked.get(lock.kind);
	const field = entry?.fields.get(lock.field);
	if (field === undefined) return undefined;
	return field.kind === "frozen" || field.value === true ? lock : undefined;
}

/**
 * The refusal of a removal while a locked switch keeps thing `thing` (`protects`), `what` the removal removes: the
 * thing itself, or a workspace holding it (removed or archived); `undefined`: nothing keeps it now.
 */
export function keptRefusal(now: PolicyNow, thing: ThingId, what: "thing" | "inside"): ChordError | undefined {
	const lock = protects(now, thing);
	if (lock === undefined) return undefined;
	// `protects` found the lock's entry, requested or in force.
	const by = (now.gates.get(lock.kind) ?? now.locked.get(lock.kind))!.by;
	return forbidden(`things: ${thing} is kept while ${lock.kind}'s ${lock.field} is locked by ${by}`, {
		message: messages.message(what === "thing" ? "policyKept" : "policyKeptInside", by),
	});
}

/** `handle`'s snapshot, or a `policyUnavailable` refusal while the things store isn't open (fail closed). */
export function policyNow(handle: Pick<NativeWatchable<PolicyNow | undefined>, "value">): PolicyNow {
	const now = handle.value;
	if (now === undefined)
		throw new ChordError({
			code: "unavailable",
			message: "things: the policy isn't installed yet",
			details: { message: messages.message("policyUnavailable") },
		});
	return now;
}

/**
 * The refusal of a make or a write of kind `kind` that `block` refuses, its message saying why and by whom (a lock
 * refuses it as set by its layer).
 */
export function policyRefusal(kind: KindName, block: Block): ChordError {
	const why = block.reason === "locked" ? messages.message("policyLocked", block.by ?? "") : blockMessage(block);
	return forbidden(
		`things: ${kind} refused by policy (${block.reason}${block.by === undefined ? "" : `, ${block.by}`})`,
		{
			message: why,
		},
	);
}

/** What `block` says of a thing it holds back: why, and by which layer. */
export function blockMessage(block: Block): MessageData {
	return messages.message(BLOCK_TEXTS[block.reason], block.by ?? "");
}

/** The message of each block, as a thing's line reads it. */
const BLOCK_TEXTS = {
	noMake: "policyNoMake",
	notListed: "policyNotListed",
	notAllowed: "policyNotAllowed",
	checking: "policyBeingChecked",
	invalid: "policyInvalid",
	gone: "policyGone",
	unregistered: "policyUnregistered",
	applying: "policyBeingApplied",
	unapplied: "policyNotApplied",
	locked: "policyNotAppliedHere",
} as const satisfies Readonly<Record<Block["reason"], string>>;

/**
 * A context for an owner's write of what a thing runs, once its turn came: call `call`'s chain values (so a commit on
 * it counts as that call's own, and the call isn't sealed when its admission changes) with object `live`'s lifetime
 * signal instead of the caller's, so an explicit cancellation still settles what committed. `live` is the context
 * the object's live routine hands it.
 */
export function storeWork(call: Context, live: Context): Context {
	const signal = live.abortSignal;
	// An object's live context always carries its lifetime signal: none is a broken invariant.
	if (signal === undefined) throw new Error("things: storeWork needs an object's live context");
	return withAbortSignal(signal, withoutAbortSignal(call));
}
