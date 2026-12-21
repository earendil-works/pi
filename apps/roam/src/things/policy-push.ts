// A seeded kind's pusher (`PolicyPush { kind }`, target §4 "Policy"): it pushes the values the config files set for
// the kind's seeded thing through the kind's own hooks (`policy.value`), and binds and settles the kind's lock. Held by
// the kind's contributor object (`thingServer`) while its plugin is loaded, one per kind with a value hook.
//
// It wakes on its inputs, never on its own output: the kind's compiled policy and the config generation, the kind's
// registration and hooks, the seeded things it waits on, its lock request, and whether a restore runs (each compared by
// identity; a change raises a counter). One step at a time on the newest wake (Chord's `on` folds; a step that throws
// runs again with Chord's backoff); a different wake cancels a running step's waits, never its `apply`. A step begins
// at the store (the answers kept from earlier steps written first, then the records, `PolicyPushed`), converts each
// field to its stored form (`convert`), binds the lock to the converted values, reads the store, pushes the fields due
// (`apply`: a field whose file value differs from its record, a locked one that reads otherwise), records each field
// answered, then settles the lock: in force once the store judges a read to hold every bound value; failed for a
// locked field left out (by the lock's layer or a stronger one: a weaker layer's stays frozen) or not pushed; still
// gated while a locked field waits on a seed. A hook that throws is settled and reported like a failed field before the
// step throws. A third routine gives a gated lock its deadline: `STEP_DEADLINE` after its attempt began it fails the
// lock with the reason the step last found (the Pi's own lock released, a stronger layer's held closed); a lock gated
// again begins a new attempt, and a read made before the release is read again under it.
//
// The seeded things it waits on count only while their kind is registered (the store keeps a seed's id after its
// plugin went): one made while a conversion that found it missing ran wakes the next step, one still missing doesn't.
// A step takes its kind's claim at the store under a name of its own and ends it whatever came of it, through the
// server's own root, as it records what `apply` answered: a step may outlive this pusher (its kind's plugin went), and
// this pusher's references go with its object. An `apply` that hasn't answered `STEP_DEADLINE` after the pusher ended
// is given up: its root is cancelled (its scope sealed, its references released, a write under it refused), then the
// kind is freed; its fields count as unanswered, and a later answer changes nothing.

import { withAbortSignal, withoutAbortSignal } from "@earendil-works/chord/context";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type FacetHost,
	type Host,
	type JsonValue,
	KindName,
	type MessageData,
	type NativeWatchable,
	type PiRoamPrincipal,
	type Reference,
	type Static,
	type ThingId,
	until,
	uuidv7,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { ConfigLayer } from "../api/v1/shared/config-layer.ts";
import { pointerOf } from "../config/display.ts";
import { type KindHook, KindHooks, type RegisteredKind, ThingKinds, ThingsStore } from "./contract.server.ts";
import type { Applied, Converted, FieldInput } from "./hooks.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import { type PolicyNow, policyNow } from "./policy.ts";
import { atLeast, type KindPolicy } from "./policy-compile.ts";
import { NOT_HELD } from "./policy-locks.ts";
import { policySnapshot } from "./policy-serve.ts";
import type { FieldStateSchema } from "./policy-values-report.ts";
import { ThingRestores } from "./restores.ts";
import { sameValue } from "./world-rows.ts";

/** A seeded kind's pusher (see the file's head). */
export const PolicyPush = thingsPlugin.local("policy-push", {
	version: 1,
	params: { kind: KindName },
	members: {},
});

/** How long a lock request may stay gated before it settles failed: the client's default wait. */
export const STEP_DEADLINE = 60_000;

/** Serves `PolicyPush` on `host`. */
export function servePolicyPush(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PolicyPush, ({ kind }, self) => {
		const store = self.get(ThingsStore, {});
		const policy = policySnapshot(self);
		const kinds = self.registry(ThingKinds);
		const hooks = self.registry(KindHooks);
		const restores = self.registry(ThingRestores);
		const runtime = self.registry(ServerRuntime);
		const pusher = new Pusher(kind, {
			store,
			policy,
			registration: () => kinds.value.get(kind)?.value,
			seedName: (other) => kinds.value.get(other)?.value.seed?.name,
			hook: () => hooks.value.get(kind)?.value.policy?.value,
			restoring: () => restores.value.active(),
			root: (fn, context) => runtime.value.host.root(fn, context),
			host: () => runtime.value.host,
			missed: () => {
				seen = undefined;
				follow();
			},
		});
		// The inputs, each compared by identity: a change raises the wake (`self.on` folds what came meanwhile).
		const wake = self.writable(0);
		let seen: Inputs | undefined;
		const follow = () => {
			const now = pusher.inputs(store.seeds.value, store.lockRequests.value, store.restoring.value);
			if (seen !== undefined && sameInputs(seen, now)) return;
			seen = now;
			wake.set(wake.value + 1);
		};
		self.on(policy, follow);
		self.on(kinds, follow);
		self.on(hooks, follow);
		self.on(store.seeds, follow);
		self.on(store.lockRequests, follow);
		self.on(store.restoring, follow);
		let running: { readonly wake: number; readonly cancel: (reason?: unknown) => void } | undefined;
		self.on(wake, async ({ value }, ctx) => {
			// `ctx` settles, records and reports; `context` (cancelled by a newer wake) is for the waits before `apply`.
			const { context, cancel } = withCancel(ctx);
			running = { wake: value, cancel };
			try {
				await pusher.step(ctx, context);
			} catch (error) {
				// A step a newer wake superseded ends quietly: the newer one runs next.
				if (context.abortSignal?.reason !== SUPERSEDED) throw error;
			} finally {
				running = undefined;
			}
		});
		self.on(wake, ({ value }) => {
			if (running !== undefined && running.wake !== value) running.cancel(SUPERSEDED);
		});
		self.onLive((ctx) => pusher.deadlines(ctx));
		return {};
	});
}

/** Why a step's waits were cancelled: a newer wake. */
const SUPERSEDED = new Error("things: a newer wake superseded the push");

/** A kind's value hook as registered. */
type ValueHook = NonNullable<NonNullable<KindHook["policy"]>["value"]>;

/** What a pusher reads, each now. */
type PusherSources = {
	readonly store: Reference<typeof ThingsStore>;
	/** The installed snapshot (`policySnapshot`). */
	readonly policy: NativeWatchable<PolicyNow | undefined>;
	readonly registration: () => RegisteredKind | undefined;
	/** Kind `kind`'s seeded thing's name as its kind declares it (`undefined`: no such kind registered now). */
	readonly seedName: (kind: KindName) => string | undefined;
	readonly hook: () => ValueHook | undefined;
	/** Whether a restore runs now (the restore gate's own word, set in the restore's first transaction). */
	readonly restoring: () => boolean;
	/** Runs `fn` under a scoped root of the server's host (its holds released at its end), cancelled with `context`. */
	readonly root: <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, context: Context) => Promise<T>;
	/**
	 * The server's host, for what a step does at the store once it may have outlived this pusher (its references go
	 * with the pusher's object, at the end of its drain).
	 */
	readonly host: () => Host<PiRoamPrincipal>;
	/** Raises the wake though no input changed: a seed the step waits on was made while it converted. */
	readonly missed: () => void;
};

/** A pusher's inputs at one moment, compared by identity (see the file's head). */
type Inputs = {
	readonly policy: KindPolicy | undefined;
	readonly generation: number | undefined;
	readonly registration: RegisteredKind | undefined;
	readonly hook: ValueHook | undefined;
	/** The kind's seed and those of the kinds its last conversion waited on, in order. */
	readonly seeds: readonly (ThingId | undefined)[];
	readonly request: number | undefined;
	readonly restoring: boolean;
};

/** Whether two inputs are the same, part by part. */
function sameInputs(a: Inputs, b: Inputs): boolean {
	return (
		a.policy === b.policy &&
		a.generation === b.generation &&
		a.registration === b.registration &&
		a.hook === b.hook &&
		a.request === b.request &&
		a.restoring === b.restoring &&
		a.seeds.length === b.seeds.length &&
		a.seeds.every((seed, i) => seed === b.seeds[i])
	);
}

/** Each given field as it is (a kind without `convert`: the file's form is the stored one); an invalid one left out. */
function asIs(inputs: ReadonlyMap<string, FieldInput>): ReadonlyMap<string, Converted<unknown>> {
	const converted = new Map<string, Converted<unknown>>();
	for (const [field, input] of inputs)
		converted.set(
			field,
			input.kind === "given" ? { kind: "converted", value: input.value } : { kind: "leftOut", why: input.why },
		);
	return converted;
}

/** A field `convert` didn't answer: left out. */
const NOT_CONVERTED: Converted<unknown> = { kind: "leftOut", why: messages.message("policyFieldInvalid") };

/** How a field the files set stands after a step (see `FieldStateSchema`). */
type FieldState = Static<typeof FieldStateSchema>;

/** A field's state and the value its store holds now (absent: not read). */
type Reported = { readonly state: FieldState; readonly effective?: JsonValue };

/** That a push didn't answer a field (and why a lock it was for failed). */
const NOT_ANSWERED = messages.message("policyPushUnanswered");

/** Why a lock isn't in force before a step found otherwise. */
const BEING_APPLIED = messages.message("policyBeingApplied");

/** That a push failed (a hook threw): it is tried again. */
const PUSH_FAILED = messages.message("policyPushFailed");

/**
 * Each field of step `s` after it: left out (invalid, or `convert` left it out), waiting on a seed, failed (its push
 * answered so, or not at all, or the step failed before its push was decided), else pushed (written now, or the store
 * already holds it, or a person's later change stands); with the value its store holds now (the stored form written,
 * else as read before).
 */
function statesOf(s: Step): Map<string, Reported> {
	const states = new Map<string, Reported>();
	for (const [field, input] of s.inputs) {
		// A read answers JSON values of the kind's stored schemas.
		const read = s.before?.[field] as JsonValue | undefined;
		const held = read === undefined ? {} : { effective: read };
		const result = s.converted?.get(field);
		if (input.kind === "invalid") states.set(field, { state: { kind: "leftOut", why: input.why } });
		else if (result?.kind === "leftOut") states.set(field, { state: { kind: "leftOut", why: result.why } });
		else if (result?.kind === "waiting") states.set(field, { state: { kind: "waiting", on: result.on }, ...held });
		else if (s.due.has(field)) states.set(field, dueState(s, field, held));
		else if (s.failure !== undefined && (result === undefined || s.before === undefined))
			states.set(field, { state: { kind: "failed", why: PUSH_FAILED }, ...held });
		else states.set(field, { state: PUSHED, ...held });
	}
	return states;
}

/** Due field `field` of step `s` after its push (`held`: the value read before, when read). */
function dueState(s: Step, field: string, held: { readonly effective?: JsonValue }): Reported {
	const answer = s.results[field];
	if (answer?.kind === "written") return { state: PUSHED, effective: s.due.get(field)!.stored };
	if (answer?.kind === "overtaken") return { state: PUSHED, ...held };
	const why = answer?.kind === "failed" ? answer.why : s.failure !== undefined ? PUSH_FAILED : NOT_ANSWERED;
	return { state: { kind: "failed", why }, ...held };
}

/** Pushed: the file's value is in effect (or a person's later change of it stands). */
const PUSHED: FieldState = { kind: "pushed" };

/** One field the step pushes: the file's value (what its record keeps) and its stored form (what `apply` writes). */
type Due = { readonly file: JsonValue; readonly stored: JsonValue };

/** The answers of one `apply`, by field (a field it didn't answer: absent). */
type Results = { readonly [field: string]: Applied | undefined };

/** No answers: nothing was pushed. */
const NO_RESULTS: Results = {};

/** What one step works with: read at its start, then filled in as it goes (see `Pusher.step`). */
type Step = {
	readonly generation: number;
	readonly hook: ValueHook;
	readonly seed: ThingId;
	/** The kind's lock request being settled, with its lock; `undefined` while none is requested. */
	readonly lock: { readonly serial: number; readonly by: ConfigLayer; readonly fields: readonly string[] } | undefined;
	readonly inputs: ReadonlyMap<string, FieldInput>;
	/** The layer that set each field of `inputs` (its value, or its invalid one). */
	readonly layers: ReadonlyMap<string, ConfigLayer>;
	converted: ReadonlyMap<string, Converted<unknown>> | undefined;
	/** The store's values as read before the push (`undefined`: not read). */
	before: Readonly<Record<string, unknown>> | undefined;
	readonly due: Map<string, Due>;
	results: Results;
	/** A hook or a record that threw (not a newer wake's cancelling): settled and reported, then thrown. */
	failure: { readonly error: unknown } | undefined;
};

/** One kind's pushes and lock (see the file's head). */
class Pusher {
	readonly #kind: KindName;
	readonly #s: PusherSources;
	/** The kinds the last conversion waited on: their seeds wake the next step. */
	#waits: readonly KindName[] = [];
	/** Why the lock isn't in force yet, as the step last found it (what the deadline settles it failed with). */
	#why: MessageData = BEING_APPLIED;

	constructor(kind: KindName, sources: PusherSources) {
		this.#kind = kind;
		this.#s = sources;
	}

	/** The inputs now (see `Inputs`), the store's seeds, lock requests and restoring as its members show them. */
	inputs(
		seeds: Readonly<Record<string, ThingId>>,
		requests: Readonly<Record<string, { readonly serial: number }>>,
		restoring: boolean,
	): Inputs {
		const registration = this.#s.registration();
		const now = this.#s.policy.value;
		return {
			policy: registration === undefined ? undefined : now?.compiled.of(registration.policy),
			generation: now?.compiled.generation,
			registration,
			hook: this.#s.hook(),
			seeds: [seeds[this.#kind], ...this.#waits.map((kind) => this.#available(kind, seeds))],
			request: requests[this.#kind]?.serial,
			restoring,
		};
	}

	/**
	 * One step (see the file's head): `ctx` for what settles, records and reports, `context` (a newer wake cancels it)
	 * for the waits before `apply`. The step is known to the store while it runs (its receipts are fenced by removals).
	 * Throws when a field may succeed on a retry, or a hook threw, after recording, settling and reporting.
	 */
	async step(ctx: Ctx<PiRoamPrincipal>, context: Context): Promise<void> {
		const { store } = this.#s;
		if (this.#s.restoring()) return;
		const registration = this.#s.registration();
		const hook = this.#s.hook();
		if (registration === undefined || hook === undefined) return;
		const now = policyNow(this.#s.policy);
		const generation = now.compiled.generation;
		const policy = now.compiled.of(registration.policy);
		const request = store.lockRequests.value[this.#kind];
		const lock =
			request === undefined || policy?.lock === undefined ? undefined : { ...policy.lock, serial: request.serial };
		// The step's claim on its kind at the store, named here: ended below whatever happens, also when the answer to
		// `pushStep` never came (cancelled after the store took the claim).
		const claim = uuidv7();
		const host = this.#s.host();
		try {
			const begun = await store.pushStep({ kind: this.#kind, generation, claim }, ctx);
			if (begun === null) return;
			const { inputs, layers } = this.#fieldInputs(policy, begun.records);
			if (inputs.size === 0 && lock === undefined) return;
			const seed = store.seeds.value[this.#kind];
			if (seed === undefined) {
				this.#why = this.#waitingFor(this.#kind);
				const waiting: Reported = { state: { kind: "waiting", on: this.#kind } };
				await this.#report(generation, new Map([...inputs.keys()].map((field) => [field, waiting])), ctx);
				return;
			}
			const s: Step = {
				generation,
				hook,
				seed,
				lock,
				inputs,
				layers,
				converted: undefined,
				before: undefined,
				due: new Map(),
				results: NO_RESULTS,
				failure: undefined,
			};
			if (!(await this.#push(s, ctx, context, host))) return;
			if (lock !== undefined) await this.#settle(s, lock, ctx, context);
			await this.#report(generation, statesOf(s), ctx);
			if (s.failure !== undefined) throw s.failure.error;
			if ([...s.due.keys()].some((field) => mayRetry(s.results[field])))
				throw new Error(`things: a push to ${this.#kind} may succeed again`);
		} finally {
			// Under a context nobody cancels, through the server's own root: a step cancelled by its routine's end, or one
			// that outlived its pusher, still ends at the store.
			await atStore(host, (things, scoped) => things.endPushStep({ kind: this.#kind, claim }, scoped), ctx);
		}
	}

	/**
	 * Step `s`'s push: converts, binds the lock, reads, pushes the fields due and records each answered; a hook or a
	 * record that throws ends it as `s.failure`. `false` when it stopped short with nothing to settle or report (a
	 * restore begun or a newer wake before `apply`). A newer wake's cancelling of a wait is thrown.
	 */
	async #push(s: Step, ctx: Ctx<PiRoamPrincipal>, context: Context, host: Host<PiRoamPrincipal>): Promise<boolean> {
		const { store } = this.#s;
		try {
			s.converted = await this.#convert(s.hook, s.seed, s.inputs, context);
			if (s.lock !== undefined) await this.#bind(s, s.lock.serial, ctx);
			s.before = await this.#s.root((scoped) => s.hook.read(s.seed, scoped), context);
			const equal: { field: string; file: JsonValue }[] = [];
			for (const [field, input] of s.inputs) {
				const result = s.converted.get(field);
				if (input.kind !== "given" || result?.kind !== "converted") continue;
				const stored = result.value as JsonValue;
				const reads = sameValue(s.before[field] as JsonValue, stored);
				if (s.lock?.fields.includes(field) === true) {
					// A locked field: pushed while it reads otherwise; recorded when it reads the file's value.
					if (!reads) s.due.set(field, { file: input.value, stored });
					else if (!input.recorded) equal.push({ field, file: input.value });
				} else if (!input.recorded) s.due.set(field, { file: input.value, stored });
			}
			await this.#record(equal, s.generation, host, ctx);
			if (s.due.size === 0) return true;
			await store.clearPushed({ kind: this.#kind, fields: [...s.due.keys()] }, ctx);
			// The live input again before the push: a restore begun or a newer wake meanwhile pushes nothing now.
			if (this.#s.restoring() || context.abortSignal?.aborted === true) return false;
			const values = Object.fromEntries([...s.due].map(([field, { stored }]) => [field, stored]));
			// Never cancelled, not even by this pusher's end: once `apply` started, its answer is recorded, unless it
			// comes later than `STEP_DEADLINE` after the pusher ended. Then it is given up: its root is cancelled (its
			// scope sealed, its references released, a write under it refused) before the claim ends, and its fields
			// count as unanswered.
			const giveUp = new AbortController();
			s.results = await answered(
				host.root(
					(scoped) => s.hook.apply(s.seed, values, scoped),
					withAbortSignal(giveUp.signal, withoutAbortSignal(ctx)),
				),
				giveUp,
				ctx,
			);
			// Every field the push answered kept at once, before any record is written; under a context nobody cancels:
			// an answer that came after this pusher's end (its kind's plugin reloaded or removed) is kept too, so the next
			// registration's step, which begins after this one ended, never pushes the field again.
			const kept = [...s.due].flatMap(([field, { file }]) => {
				const answer = s.results[field];
				return answer?.kind === "written" || answer?.kind === "overtaken" ? [{ field, file }] : [];
			});
			await this.#record(kept, s.generation, host, ctx);
		} catch (error) {
			if (context.abortSignal?.aborted === true && s.results === NO_RESULTS) throw error;
			s.failure = { error };
		}
		return true;
	}

	/**
	 * Each field the files name for the kind as `convert` gets it: a value the compile checked (with whether it is the
	 * one recorded as pushed), or invalid with the compile's reason; with the layer that set each.
	 */
	#fieldInputs(
		policy: KindPolicy | undefined,
		pushed: Readonly<Record<string, unknown>>,
	): { readonly inputs: Map<string, FieldInput>; readonly layers: Map<string, ConfigLayer> } {
		const inputs = new Map<string, FieldInput>();
		const layers = new Map<string, ConfigLayer>();
		if (policy === undefined) return { inputs, layers };
		for (const [field, { value, by }] of policy.values) {
			const record = pushed[field];
			// A record holds what was pushed: JSON, as the files gave it.
			inputs.set(field, {
				kind: "given",
				value,
				recorded: record !== undefined && sameValue(record as JsonValue, value),
			});
			layers.set(field, by);
		}
		const prefix = `${pointerOf(["kinds", this.#kind, "value"])}/`;
		const fields = this.#s.registration()?.policy.values ?? {};
		for (const { at, why, layer } of policy.problems) {
			if (!at.startsWith(prefix)) continue;
			const field = unescapedSegment(at.slice(prefix.length));
			// An unknown field is no field of the kind: nothing to convert.
			if (Object.hasOwn(fields, field) && !inputs.has(field)) {
				inputs.set(field, { kind: "invalid", why });
				layers.set(field, layer);
			}
		}
		return { inputs, layers };
	}

	/**
	 * Each field of `inputs` in its stored form (`convert`, else as given), under a scoped root cancelled with `context`;
	 * the kinds a field waits on are kept, so their seeds wake the next step.
	 */
	async #convert(
		hook: ValueHook,
		seed: ThingId,
		inputs: ReadonlyMap<string, FieldInput>,
		context: Context,
	): Promise<ReadonlyMap<string, Converted<unknown>>> {
		const asked = Object.fromEntries(inputs);
		const answered =
			hook.convert === undefined
				? asIs(inputs)
				: new Map(Object.entries(await this.#s.root((scoped) => hook.convert!(seed, asked, scoped), context)));
		const converted = new Map<string, Converted<unknown>>();
		const waits: KindName[] = [];
		for (const field of inputs.keys()) {
			// A field `convert` doesn't answer is left out: it can't be pushed.
			const result = answered.get(field) ?? NOT_CONVERTED;
			converted.set(field, result);
			if (result.kind === "waiting" && !waits.includes(result.on)) waits.push(result.on);
		}
		this.#waits = waits;
		// A seed made while `convert` ran, after it read that seed missing, raised no wake: the inputs followed the
		// kinds the conversion before waited on. Once that conversion is known, a seed it waits on that is there now
		// wakes the next step (one still missing doesn't: its making will).
		const seeds = this.#s.store.seeds.value;
		if (waits.some((kind) => this.#available(kind, seeds) !== undefined)) this.#s.missed();
		return converted;
	}

	/**
	 * Binds step `s`'s lock request `serial` to its seed and the converted values of its locked fields (the store gates a
	 * released or held closed request again first, its attempt starting now).
	 */
	async #bind(s: Step, serial: number, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		const values: Record<string, unknown> = {};
		for (const field of s.lock?.fields ?? []) {
			const result = s.converted?.get(field);
			if (result?.kind === "converted") values[field] = result.value;
		}
		await this.#s.store.bindLock({ kind: this.#kind, serial, seed: s.seed, values }, ctx);
	}

	/**
	 * Settles step `s`'s lock after the push: failed when the step failed or a locked field is unmet (see `#unmet`);
	 * left gated while a locked field waits on a seed (its deadline settles it, or the seed's step); else by a read of
	 * the store (the step's own when nothing was pushed), which the store judges against the bound values. A read the
	 * store doesn't take (the deadline released the request meanwhile) is made again under a new gate.
	 */
	async #settle(s: Step, lock: NonNullable<Step["lock"]>, ctx: Ctx<PiRoamPrincipal>, context: Context): Promise<void> {
		const { store } = this.#s;
		const settle = (
			outcome: { kind: "failed"; why: MessageData } | { kind: "read"; read: Record<string, unknown> },
		) => store.settleLock({ kind: this.#kind, serial: lock.serial, outcome }, ctx);
		if (s.failure !== undefined) {
			this.#why = NOT_ANSWERED;
			await settle({ kind: "failed", why: this.#why });
			return;
		}
		const unmet = this.#unmet(s, lock);
		if (unmet !== undefined) {
			this.#why = unmet.why;
			if (unmet.kind === "failed") await settle({ kind: "failed", why: unmet.why });
			return;
		}
		// Nothing written since the step's read, made under the bound gate: that read is the settle's.
		let read = s.due.size === 0 ? s.before : undefined;
		for (;;) {
			try {
				read ??= await this.#s.root((scoped) => s.hook.read(s.seed, scoped), context);
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				s.failure = { error };
				this.#why = NOT_ANSWERED;
				await settle({ kind: "failed", why: this.#why });
				return;
			}
			const values = Object.fromEntries(lock.fields.map((field) => [field, read![field]]));
			// Taken: in force, or failed as the store not holding a bound value.
			if (await settle({ kind: "read", read: values })) {
				this.#why = NOT_HELD;
				return;
			}
			// The request was released or held closed while it was read: gated again, read again.
			read = undefined;
			await this.#bind(s, lock.serial, ctx);
		}
	}

	/**
	 * Why a locked field the files set isn't met, or `undefined`: waiting on a seed (the lock stays gated), else failed
	 * for a field left out, or whose push wasn't answered `written` or `overtaken`. A field a layer weaker than the
	 * lock's set and that was left out doesn't hold the lock: it stays frozen at the value read, reported apart.
	 */
	#unmet(
		s: Step,
		lock: NonNullable<Step["lock"]>,
	): { readonly kind: "waiting" | "failed"; readonly why: MessageData } | undefined {
		let failed: MessageData | undefined;
		for (const field of lock.fields) {
			const input = s.inputs.get(field);
			if (input === undefined) continue;
			const result = s.converted?.get(field);
			if (result?.kind === "waiting") return { kind: "waiting", why: this.#waitingFor(result.on) };
			if (input.kind === "invalid" || result?.kind !== "converted") {
				if (atLeast(s.layers.get(field) ?? "pi", lock.by))
					failed ??= messages.message("policyLockFieldFailed", field);
				continue;
			}
			if (!s.due.has(field)) continue;
			const answer = s.results[field];
			if (answer?.kind !== "written" && answer?.kind !== "overtaken") failed ??= NOT_ANSWERED;
		}
		return failed === undefined ? undefined : { kind: "failed", why: failed };
	}

	/**
	 * Kind `kind`'s seeded thing while it is there to resolve: its kind registered and its seed made (the store's map
	 * keeps a seed's id after its kind's plugin went), else `undefined`.
	 */
	#available(kind: KindName, seeds: Readonly<Record<string, ThingId>>): ThingId | undefined {
		return this.#s.seedName(kind) === undefined ? undefined : seeds[kind];
	}

	/** Why the lock waits on kind `kind`'s seeded thing, named as the kind's seed is named ("This device"). */
	#waitingFor(kind: KindName): MessageData {
		return messages.message("policyLockWaiting", this.#s.seedName(kind) ?? kind);
	}

	/**
	 * Tells the store how each field the files set stands after a step of `generation` (`Things`' report of `pi.json`'s
	 * values, `PolicyValuesView`), with why the lock isn't in force yet.
	 */
	async #report(generation: number, fields: ReadonlyMap<string, Reported>, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		await this.#s.store.reportPush(
			{ kind: this.#kind, generation, fields: Object.fromEntries(fields), why: this.#why },
			ctx,
		);
	}

	/**
	 * Records each of `pushed` (a field and the file value pushed to it) at `generation`, all kept at once by the store
	 * before any is written (a write that fails is written at the next step, never answered by pushing again); one past
	 * its field's removal (an answer from before a re-add) is dropped.
	 */
	async #record(
		pushed: readonly { readonly field: string; readonly file: JsonValue }[],
		generation: number,
		host: Host<PiRoamPrincipal>,
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<void> {
		if (pushed.length === 0) return;
		const values = Object.fromEntries(pushed.map(({ field, file }) => [field, file]));
		await atStore(host, (things, scoped) => things.setPushed({ kind: this.#kind, values, generation }, scoped), ctx);
	}

	/**
	 * The lock's deadline, for the object's life: while a request is being applied, waits until `STEP_DEADLINE` after
	 * its attempt began (the gate's `since`) or a change of the gate; at the deadline the store fails it with the step's
	 * last reason, only while that attempt is still being applied (a request gated again has a deadline of its own).
	 */
	async deadlines(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		const { store } = this.#s;
		for (;;) {
			const gate = this.#s.policy.value?.gates.get(this.#kind);
			const request = store.lockRequests.value[this.#kind];
			if (gate?.kind !== "applying" || request === undefined) {
				await until(this.#s.policy, (now) => now?.gates.get(this.#kind)?.kind === "applying", ctx);
				continue;
			}
			const timeout = AbortSignal.timeout(Math.max(0, gate.since + STEP_DEADLINE - Date.now()));
			try {
				await until(this.#s.policy, (now) => now?.gates.get(this.#kind) !== gate, withAbortSignal(timeout, ctx));
				continue;
			} catch (error) {
				if (!timeout.aborted || ctx.abortSignal?.aborted === true) throw error;
			}
			const expired = { kind: this.#kind, serial: request.serial, since: gate.since, why: this.#why };
			await store.expireLock(expired, ctx);
			// Expired, or settled or gated anew meanwhile: the gate changed (a request newer than the one read is gated).
			await until(this.#s.policy, (now) => now?.gates.get(this.#kind) !== gate, ctx);
		}
	}
}

/** Whether a push's answer `answer` may succeed on a retry (none: the push didn't answer). */
function mayRetry(answer: Applied | undefined): boolean {
	return answer === undefined || (answer.kind === "failed" && answer.retry);
}

/** A JSON pointer segment unescaped (`~1` a slash, `~0` a tilde). */
function unescapedSegment(segment: string): string {
	return segment.replaceAll("~1", "/").replaceAll("~0", "~");
}

/**
 * Runs `fn` with the things store, through a root of the server's host `host` under `ctx` uncancelled: what a step
 * does at the store once it may have outlived its pusher, whose own references go with its object.
 */
async function atStore<T>(
	host: Host<PiRoamPrincipal>,
	fn: (things: Reference<typeof ThingsStore>, scoped: Ctx<PiRoamPrincipal>) => Promise<T>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<T> {
	return host.root(async (scoped) => fn(await scoped.get(ThingsStore, {}), scoped), withoutAbortSignal(ctx));
}

/** Why a push was given up: it hadn't answered `STEP_DEADLINE` after its pusher ended. */
const UNANSWERED = new Error("things: a push didn't answer after its pusher ended");

/**
 * `applying`'s answer (an `apply` run under a root `giveUp` cancels); once its pusher ended (`ctx` aborted), waited for
 * at most `STEP_DEADLINE` more, then given up: `giveUp` aborted with `UNANSWERED`, which seals the root (its scope's
 * signal aborted, its references released, a write under it refused) and rejects at once.
 */
async function answered<T>(applying: Promise<T>, giveUp: AbortController, ctx: Context): Promise<T> {
	const ended = ctx.abortSignal;
	if (ended === undefined) return applying;
	const deadline = () => {
		AbortSignal.timeout(STEP_DEADLINE).addEventListener("abort", () => giveUp.abort(UNANSWERED), { once: true });
	};
	if (ended.aborted) deadline();
	else ended.addEventListener("abort", deadline, { once: true });
	try {
		// The root rejects once cancelled; the answer is given up then whatever the root does.
		return await awaitWithContext(applying, withAbortSignal(giveUp.signal, BACKGROUND_CONTEXT));
	} finally {
		ended.removeEventListener("abort", deadline);
	}
}
