// A seeded kind's pusher (`PolicyPush { kind }`, target §4 "Policy"): it pushes the values the config files set for
// the kind's seeded thing through the kind's own hooks (`policy.value`), and binds and settles the kind's lock. Held by
// the kind's contributor object (`thingServer`) while its plugin is loaded, one per kind with a value hook.
//
// It wakes on its inputs, never on its own output: the kind's compiled policy and the config generation, the kind's
// registration and hooks, the seeded things it waits on, its lock request, and whether a restore runs (each compared by
// identity; a change raises a counter). One step at a time on the newest wake (Chord's `on` folds; a step that throws
// runs again with Chord's backoff); a different wake cancels a running step's waits, never its `apply`. A step reads
// the records (`PolicyPushed`), converts each field to its stored form (`convert`), binds the lock to the converted
// values, reads the store, pushes the fields due (`apply`: a field whose file value differs from its record, a locked
// one that reads otherwise), records each field answered, then settles the lock (in force once every locked field reads
// its value). A third routine gives a gated lock its deadline: `STEP_DEADLINE` after the request it settles the lock
// failed with the reason the step last found (the Pi's own lock released, a stronger layer's held closed).

import { withAbortSignal } from "@earendil-works/chord/context";
import {
	type Context,
	type Ctx,
	type FacetHost,
	isChordError,
	type JsonValue,
	KindName,
	type NativeWatchable,
	type P4Principal,
	type Reference,
	type Static,
	type ThingId,
	until,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { type KindHook, KindHooks, type RegisteredKind, ThingKinds, ThingsStore } from "./contract.server.ts";
import type { Applied, Converted, FieldInput } from "./hooks.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import { type PolicyNow, policyNow } from "./policy.ts";
import type { KindPolicy } from "./policy-compile.ts";
import { policySnapshot } from "./policy-serve.ts";
import type { FieldStateSchema } from "./policy-values-report.ts";
import { isRestoreRefusal, ThingRestores } from "./restores.ts";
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
export function servePolicyPush(host: FacetHost<P4Principal>): void {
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
			hook: () => hooks.value.get(kind)?.value.policy?.value,
			restoring: () => restores.value.active(),
			root: (fn, context) => runtime.value.host.root(fn, context),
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
	readonly hook: () => ValueHook | undefined;
	/** Whether a restore runs now (the restore gate's own word, set in the restore's first transaction). */
	readonly restoring: () => boolean;
	/** Runs `fn` under a scoped root of the server's host (its holds released at its end), cancelled with `context`. */
	readonly root: <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>, context: Context) => Promise<T>;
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

/** That a push didn't answer a field. */
const NOT_ANSWERED = messages.message("policyPushUnanswered");

/**
 * Each field of `inputs` after a step: left out (invalid, or `convert` left it out), waiting on a seed, failed (its push
 * answered so, or not at all), else pushed (written now, or the store already holds it, or a person's later change
 * stands); with the value its store holds now (the stored form written, else as read before).
 */
function statesOf(
	inputs: ReadonlyMap<string, FieldInput>,
	converted: ReadonlyMap<string, Converted<unknown>>,
	before: Readonly<Record<string, unknown>>,
	due: ReadonlyMap<string, Due>,
	results: { readonly [field: string]: Applied | undefined },
): Map<string, Reported> {
	const states = new Map<string, Reported>();
	for (const [field, input] of inputs) {
		// A read answers JSON values of the kind's stored schemas.
		const read = before[field] as JsonValue | undefined;
		const held = read === undefined ? {} : { effective: read };
		const result = converted.get(field);
		if (input.kind === "invalid") states.set(field, { state: { kind: "leftOut", why: input.why } });
		else if (result?.kind === "leftOut") states.set(field, { state: { kind: "leftOut", why: result.why } });
		else if (result?.kind === "waiting") states.set(field, { state: { kind: "waiting", on: result.on }, ...held });
		else if (!due.has(field)) states.set(field, { state: PUSHED, ...held });
		else {
			const answer = results[field];
			if (answer?.kind === "written" || answer?.kind === "overtaken")
				states.set(field, {
					state: PUSHED,
					...(answer.kind === "written" ? { effective: due.get(field)!.stored } : held),
				});
			else
				states.set(field, {
					state: { kind: "failed", why: answer?.kind === "failed" ? answer.why : NOT_ANSWERED },
					...held,
				});
		}
	}
	return states;
}

/** Pushed: the file's value is in effect (or a person's later change of it stands). */
const PUSHED: FieldState = { kind: "pushed" };

/** One field the step pushes: the file's value (what its record keeps) and its stored form (what `apply` writes). */
type Due = { readonly file: JsonValue; readonly stored: JsonValue };

/** A record a restore's gate refused after its push: written before the next step decides anything. */
type Kept = { readonly field: string; readonly value: JsonValue; readonly generation: number };

/** One kind's pushes and lock (see the file's head). */
class Pusher {
	readonly #kind: KindName;
	readonly #s: PusherSources;
	/** The kinds the last conversion waited on: their seeds wake the next step. */
	#waits: readonly KindName[] = [];
	/** Why the lock isn't in force yet, as the step last found it (what the deadline settles it failed with). */
	#why = "being applied";
	/** Records a restore's gate refused, kept for the next step. */
	#kept: Kept[] = [];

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
			seeds: [seeds[this.#kind], ...this.#waits.map((kind) => seeds[kind])],
			request: requests[this.#kind]?.serial,
			restoring,
		};
	}

	/**
	 * One step (see the file's head): `ctx` for what settles, records and reports, `context` (a newer wake cancels it)
	 * for the waits before `apply`. Throws when a field may succeed on a retry, after recording and settling.
	 */
	async step(ctx: Ctx<P4Principal>, context: Context): Promise<void> {
		const { store } = this.#s;
		if (this.#s.restoring()) return;
		await this.#flush(ctx);
		const registration = this.#s.registration();
		const hook = this.#s.hook();
		if (registration === undefined || hook === undefined) return;
		const now = policyNow(this.#s.policy);
		const generation = now.compiled.generation;
		const policy = now.compiled.of(registration.policy);
		const request = store.lockRequests.value[this.#kind];
		const lock = request === undefined ? undefined : policy?.lock;
		const inputs = this.#fieldInputs(policy, await store.pushed({ kind: this.#kind }, ctx));
		if (inputs.size === 0 && lock === undefined) return;
		const seed = store.seeds.value[this.#kind];
		if (seed === undefined) {
			this.#why = `waiting for ${this.#kind}`;
			const waiting: FieldState = { kind: "waiting", on: this.#kind };
			await this.#report(generation, new Map([...inputs.keys()].map((field) => [field, { state: waiting }])), ctx);
			return;
		}
		const converted = await this.#convert(hook, seed, inputs, context);
		if (request !== undefined && lock !== undefined)
			await this.#bind(request.serial, seed, lock.fields, converted, ctx);
		const before = await this.#s.root((scoped) => hook.read(seed, scoped), context);
		const due = new Map<string, Due>();
		const equal: { field: string; file: JsonValue }[] = [];
		for (const [field, input] of inputs) {
			const result = converted.get(field);
			if (input.kind !== "given" || result?.kind !== "converted") continue;
			const stored = result.value as JsonValue;
			const reads = sameValue(before[field] as JsonValue, stored);
			if (lock?.fields.includes(field) === true) {
				// A locked field: pushed while it reads otherwise; recorded when it reads the file's value.
				if (!reads) due.set(field, { file: input.value, stored });
				else if (!input.recorded) equal.push({ field, file: input.value });
			} else if (!input.recorded) due.set(field, { file: input.value, stored });
		}
		for (const { field, file } of equal) await this.#record(field, file, generation, ctx);
		let results: { readonly [field: string]: Applied | undefined } = {};
		if (due.size > 0) {
			await store.clearPushed({ kind: this.#kind, fields: [...due.keys()] }, ctx);
			// The live input again before the push: a restore begun or a newer wake meanwhile pushes nothing now.
			if (this.#s.restoring() || context.abortSignal?.aborted === true) return;
			const values = Object.fromEntries([...due].map(([field, { stored }]) => [field, stored]));
			// Never cancelled: once `apply` started, its answer is recorded.
			results = await this.#s.root((scoped) => hook.apply(seed, values, scoped), ctx);
			for (const [field, { file }] of due) {
				const answer = results[field];
				if (answer?.kind === "written" || answer?.kind === "overtaken")
					await this.#record(field, file, generation, ctx);
			}
		}
		if (request !== undefined && lock !== undefined)
			await this.#settle(hook, request.serial, seed, lock.fields, inputs, converted, due, results, ctx, context);
		await this.#report(generation, statesOf(inputs, converted, before, due, results), ctx);
		const retry = [...due.keys()].some((field) => {
			const answer = results[field];
			return answer === undefined || (answer.kind === "failed" && answer.retry);
		});
		if (retry) throw new Error(`things: a push to ${this.#kind} may succeed again`);
	}

	/**
	 * Each field the files name for the kind as `convert` gets it: a value the compile checked (with whether it is the
	 * one recorded as pushed), or invalid with the compile's reason.
	 */
	#fieldInputs(policy: KindPolicy | undefined, pushed: Readonly<Record<string, unknown>>): Map<string, FieldInput> {
		const inputs = new Map<string, FieldInput>();
		if (policy === undefined) return inputs;
		for (const [field, { value }] of policy.values) {
			const record = pushed[field];
			// A record holds what was pushed: JSON, as the files gave it.
			inputs.set(field, {
				kind: "given",
				value,
				recorded: record !== undefined && sameValue(record as JsonValue, value),
			});
		}
		const prefix = `/kinds/${this.#kind}/value/`;
		const fields = this.#s.registration()?.policy.values ?? {};
		for (const { at, why } of policy.problems) {
			if (!at.startsWith(prefix)) continue;
			const field = at.slice(prefix.length);
			// An unknown field is no field of the kind: nothing to convert.
			if (Object.hasOwn(fields, field) && !inputs.has(field)) inputs.set(field, { kind: "invalid", why });
		}
		return inputs;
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
		return converted;
	}

	/** Binds lock request `serial` to `seed` and the converted values of the locked fields `fields`. */
	async #bind(
		serial: number,
		seed: ThingId,
		fields: readonly string[],
		converted: ReadonlyMap<string, Converted<unknown>>,
		ctx: Ctx<P4Principal>,
	): Promise<void> {
		const { store } = this.#s;
		const now = this.#s.policy.value;
		const gated = now?.gates.get(this.#kind);
		// Released or held closed before: gated again, then verified anew (a later success never activates directly).
		if (gated?.kind !== "applying" && now?.locked.has(this.#kind) !== true)
			await store.regateLock({ kind: this.#kind, serial }, ctx);
		const values: Record<string, unknown> = {};
		for (const field of fields) {
			const result = converted.get(field);
			if (result?.kind === "converted") values[field] = result.value;
		}
		await store.bindLock({ kind: this.#kind, serial, seed, values }, ctx);
	}

	/**
	 * Settles gated lock request `serial` after the push: in force when no locked field the files set is unmet (left
	 * out, waiting, or its push not answered `written` or `overtaken`) and every locked field reads its bound value (a
	 * frozen one: the value read now); else failed, with why.
	 */
	async #settle(
		hook: ValueHook,
		serial: number,
		seed: ThingId,
		fields: readonly string[],
		inputs: ReadonlyMap<string, FieldInput>,
		converted: ReadonlyMap<string, Converted<unknown>>,
		due: ReadonlyMap<string, Due>,
		results: { readonly [field: string]: Applied | undefined },
		ctx: Ctx<P4Principal>,
		context: Context,
	): Promise<void> {
		const { store } = this.#s;
		if (
			store.lockRequests.value[this.#kind]?.serial !== serial ||
			this.#s.policy.value?.locked.has(this.#kind) === true
		)
			return;
		// Released or held closed meanwhile (its deadline passed during the push): gated and bound again, then verified.
		if (this.#s.policy.value?.gates.get(this.#kind)?.kind !== "applying")
			await this.#bind(serial, seed, fields, converted, ctx);
		const why = this.#unmet(fields, inputs, converted, due, results);
		const read = await this.#s.root((scoped) => hook.read(seed, scoped), context);
		const gate = this.#s.policy.value?.gates.get(this.#kind);
		const mismatch = fields.some((field) => {
			const locked = gate?.fields.get(field);
			return locked?.kind === "value" && !sameValue(read[field] as JsonValue, locked.value);
		});
		this.#why = why ?? (mismatch ? "the store doesn't hold the locked value" : "being applied");
		const outcome =
			why === undefined && !mismatch
				? { kind: "verified" as const, read: Object.fromEntries(fields.map((field) => [field, read[field]])) }
				: { kind: "failed" as const, why: this.#why };
		await store.settleLock({ kind: this.#kind, serial, outcome }, ctx);
	}

	/** Why a locked field the files set isn't met (see `#settle`), or `undefined`. */
	#unmet(
		fields: readonly string[],
		inputs: ReadonlyMap<string, FieldInput>,
		converted: ReadonlyMap<string, Converted<unknown>>,
		due: ReadonlyMap<string, Due>,
		results: { readonly [field: string]: Applied | undefined },
	): string | undefined {
		for (const field of fields) {
			if (!inputs.has(field)) continue;
			const result = converted.get(field);
			if (result?.kind === "waiting") return `waiting for ${result.on}`;
			if (result?.kind !== "converted") return `${field} can't be applied`;
			if (!due.has(field)) continue;
			const answer = results[field];
			if (answer?.kind !== "written" && answer?.kind !== "overtaken") return "the push didn't finish";
		}
		return undefined;
	}

	/**
	 * Tells the store how each field the files set stands after a step of `generation` (`Things`' report of `pi.json`'s
	 * values, `PolicyValuesView`), with why the lock isn't in force yet.
	 */
	async #report(generation: number, fields: ReadonlyMap<string, Reported>, ctx: Ctx<P4Principal>): Promise<void> {
		await this.#s.store.reportPush(
			{ kind: this.#kind, generation, fields: Object.fromEntries(fields), why: this.#why },
			ctx,
		);
	}

	/** Records `file` as pushed to `field` at `generation`; a restore's refusal keeps it for the next step. */
	async #record(field: string, file: JsonValue, generation: number, ctx: Ctx<P4Principal>): Promise<void> {
		try {
			await this.#s.store.setPushed({ kind: this.#kind, field, value: file, generation }, ctx);
		} catch (error) {
			if (isRestoreRefusal(error)) this.#kept.push({ field, value: file, generation });
			// Refused past the field's removal: a receipt from before a re-add, dropped.
			else if (!isChordError(error, "invalid")) throw error;
		}
	}

	/** The records a restore's gate refused, written before anything else is decided. */
	async #flush(ctx: Ctx<P4Principal>): Promise<void> {
		const kept = this.#kept;
		this.#kept = [];
		for (const { field, value, generation } of kept) await this.#record(field, value, generation, ctx);
	}

	/**
	 * The lock's deadline, for the object's life: while a request is gated `applying`, waits until `STEP_DEADLINE` after
	 * the request or a change of the gate; at the deadline, still gated, settles it failed with the step's last reason.
	 */
	async deadlines(ctx: Ctx<P4Principal>): Promise<void> {
		const { store } = this.#s;
		for (;;) {
			const gate = this.#s.policy.value?.gates.get(this.#kind);
			const request = store.lockRequests.value[this.#kind];
			if (gate?.kind !== "applying" || request === undefined) {
				await until(this.#s.policy, (now) => now?.gates.get(this.#kind)?.kind === "applying", ctx);
				continue;
			}
			const left = Math.max(0, request.at + STEP_DEADLINE - Date.now());
			const timeout = AbortSignal.timeout(left);
			try {
				await until(this.#s.policy, (now) => now?.gates.get(this.#kind) !== gate, withAbortSignal(timeout, ctx));
				continue;
			} catch (error) {
				if (!timeout.aborted || ctx.abortSignal?.aborted === true) throw error;
			}
			if (this.#s.policy.value?.gates.get(this.#kind) !== gate) continue;
			const outcome = { kind: "failed" as const, why: this.#why };
			await store.settleLock({ kind: this.#kind, serial: request.serial, outcome }, ctx);
		}
	}
}
