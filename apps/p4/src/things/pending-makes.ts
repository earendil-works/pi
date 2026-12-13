// Pending makes (target §4, §8): a make is two persisted jobs of the things store (Chord's jobs, design §15), so a
// crash at any point is cleaned up or finished by Chord's own resume.
// - `pi.things.making`, one per part with a `making` hook and something to clear if the make doesn't stand (its kind
// has a `deleted`, or it is a thing, whose `making` may write secrets; a workspace part whose kind's `making` has no
// `deleted` has none, `make.ts`), started in a commit of its own before that part's `making` runs, settles when the
// make commits or is undone. Cut off by a crash or a stop of the store (a reload of the things layer past its drain)
// it is abandoned (`resume: "abandon"`), and its `finish` cleans up a make that did not commit: in its own transaction
// it starts the lifecycle's `pi.things.retire` job for its kind (a `deleted` is safe to repeat, also where `making`
// prepared nothing).
// - `pi.things.made`, started in a make's commit for each part whose kind has a `made` (a thing kind's
// with the input, a workspace kind's with none, target §8), runs the kind's `made` hook and is rerun after a crash
// (`resume: "rerun"`: the hook is safe to repeat). It waits until the kind's hooks are registered and its code reads a
// thing's stored input (as a delete waits); before the call it reads the thing (or workspace) and the hooks again
// (gone: it is over, so no hook starts after its `deleted`); a hook that throws is tried again with backoff, its
// attempts and last error in the run's state (what `madePending` reads); a removal aborts its run (a workspace's at the
// removal's cut). The hook runs counted under what it made and where (`calls.ts`), so a retirement beside it runs again
// after it. A run cut off by five crashes in a row starts again carrying the incarnation it crashed in, and in
// that incarnation first waits for new code (`jobs.ts`).

import {
	type Ctx,
	type JobHandle,
	KindName,
	lit,
	obj,
	type P4Principal,
	reportError,
	type Static,
	type StoreSelf,
	type ThingId,
	ThingOrWorkspaceId,
	type Tx,
	union,
	unknown,
	untilAborted,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { RunningCalls } from "./calls.ts";
import type { MadePending as MadePendingSchema } from "./contract.server.ts";
import { type Source, Source as SourceSchema } from "./contract.ts";
import type { RegisteredHooks } from "./hooks.ts";
import {
	CHAINED,
	type Chained,
	chainOnRestartLimit,
	passCrashGate,
	type RetryCtx,
	RetryState,
	retrying,
} from "./jobs.ts";
import type { KeyedRun } from "./keyed-make.ts";
import type { RetireArgs } from "./lifecycle.ts";
import { thingsPlugin } from "./plugin.ts";

/** The telemetry names this module counts under, the things layer's (target §2, "Names"). */
const MAKING_ABANDONED = thingsPlugin.id("making-abandoned");
const MADE_TRIES = thingsPlugin.id("made-tries");
const MADE_WAITS = thingsPlugin.id("made-waits");

/**
 * What a make's two jobs know of it: the new thing (or workspace), the workspace it is made in (a workspace's: its
 * parent; a thing a workspace is made with: its new workspace), and its kind.
 */
const MAKE_FIELDS = { thing: ThingOrWorkspaceId, workspace: WorkspaceId, kind: KindName };

/** A make between its first write and its commit: abandoned after a crash, its `finish` cleans up (the file's head). */
export const MakingJob = thingsPlugin.job("making", {
	version: 1,
	args: obj(MAKE_FIELDS),
	result: obj({}),
	persist: { resume: "abandon" },
});

/**
 * What a committed make's `made` is of: a thing, with the input its `made` gets (as the kind's `input` checked it:
 * never a secret, target §15), or a workspace, with none (the make stores none: target §8).
 */
const MadeAsSchema = union([obj({ of: lit("thing"), input: unknown() }), obj({ of: lit("workspace") })]);

/** What a committed make's `made` is of (see `MadeAsSchema`). */
export type MadeAs = Static<typeof MadeAsSchema>;

/** A committed make's `made` hooks, rerun after a crash (the file's head). */
export const MadeJob = thingsPlugin.job("made", {
	version: 1,
	/** What it is of (with a thing's input), who made it, and the chained run's crash. */
	args: obj({ ...MAKE_FIELDS, made: MadeAsSchema, by: SourceSchema, ...CHAINED }),
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** A make as its jobs know it (see `MAKE_FIELDS`). */
export type PendingMake = {
	readonly thing: ThingOrWorkspaceId;
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
};

/** A committed make: what its `made` is of (a thing's with its input) and who made it. */
type Committed = PendingMake & Chained & { readonly made: MadeAs; readonly by: Source };

/** A committed make whose `made` has not succeeded yet (see `ThingsStore.madePending`). */
type MadePending = Static<typeof MadePendingSchema>;

/** A kind's `made` hook. */
type Made = NonNullable<RegisteredHooks["made"]>;

/**
 * Whether the `made` hook of a pending make can run now: `ready` with its kind's hook as registered (none: the kind
 * declares no `made`); `absent` while no plugin registers the kind; `unfit` while the code registered can't read a
 * thing's stored input (an upgrade changed its `input`: target §4, it waits for code that can; a workspace's make
 * stores none).
 */
export type MadeNow =
	| { readonly kind: "ready"; readonly made: Made | undefined }
	| { readonly kind: "absent" }
	| { readonly kind: "unfit"; readonly reason: string };

/** What pending makes need of the store. */
export type PendingMakesStore = {
	/**
	 * Whether thing `thing` is there, as `tx` reads it (a removal takes its row; an abandoned make's `finish`: did it
	 * commit?).
	 */
	exists(tx: Tx, thing: ThingOrWorkspaceId): Promise<boolean>;
	/**
	 * Whether `workspace` and every workspace on its path are there now (a removal cuts a subtree's top line in its
	 * commit and sweeps the lines below later: a line alone is no live workspace).
	 */
	live(workspace: WorkspaceId): boolean;
	/** The process's running calls (`calls.ts`): a `made` hook runs counted, as a method of the thing does. */
	calls(): RunningCalls;
	/** Whether `make`'s `made` hook can run now (see `MadeNow`). */
	madeNow(make: PendingMake & { readonly made: MadeAs }): MadeNow;
	/**
	 * Resolves once `make`'s kind's hooks differ from the ones current now (new code, or its plugin back:
	 * `untilRegistrationChange`).
	 */
	changed(make: PendingMake, ctx: Ctx<P4Principal>): Promise<void>;
	/** In `tx`: the lifecycle's cleanup of `row` (its kind's `deleted`) starts with its commit. */
	retireIn(tx: Tx, row: RetireArgs): void;
	/**
	 * The lifecycle's cleanup of `row` on its own, under the store's own context: resolves once its start committed (it
	 * runs after).
	 */
	retire(row: RetireArgs): Promise<void>;
	/** The incarnation of the server host the store object runs on now. */
	incarnation(): string;
	/** Counts `name` (a `finish` has no context: the store's own). */
	count(name: string): void;
};

/** What a `made` run's state holds (`RetryState`). */
type Retries = RetryCtx["state"]["value"];

/** The pending makes of one store object: its two jobs (the file's head). */
export class PendingMakesRun {
	readonly #self: StoreSelf<P4Principal>;
	readonly #store: PendingMakesStore;
	readonly #making: JobHandle<PendingMake, Record<string, never>, undefined>;
	readonly #made: JobHandle<Committed, Record<string, never>, Retries>;
	/** The abort signal of each workspace's `made` hook running now, by workspace (what `cut` waits on). */
	readonly #inHook = new Map<ThingOrWorkspaceId, AbortSignal>();
	/** The making job's promise and, while an ordinary Thing can acquire secrets, its kind. */
	readonly #underWay = new Map<
		ThingOrWorkspaceId,
		{ thingKind: KindName | undefined; readonly settling: PromiseWithResolvers<void> }
	>();

	/** The two jobs of the store object `self` (its factory's), over `store`. */
	constructor(self: StoreSelf<P4Principal>, store: PendingMakesStore) {
		this.#self = self;
		this.#store = store;
		this.#making = self.job(MakingJob, {
			// Settled by the make (committed or undone); a stop of the store cuts it off (its signal): then abandoned.
			run: async ({ thing }, ctx) => {
				try {
					await Promise.race([this.#pending(thing).settling.promise, untilAborted(ctx)]);
				} finally {
					this.#underWay.delete(thing);
				}
				// Stopped before the make settled: it ends aborted, and the next attempt abandons it (its cleanup).
				ctx.abortSignal?.throwIfAborted();
				return {};
			},
			finish: async (outcome, tx) => {
				if (outcome.kind === "done") return;
				this.#store.count(MAKING_ABANDONED);
				// Cut off by a crash or a stop: a make that committed meanwhile stands (its `made` is its own job); one
				// that did not, never will, and its kind's `deleted` runs.
				const { thing, kind } = outcome.args;
				if (await this.#store.exists(tx, thing)) return;
				this.#store.retireIn(tx, { thing, kind });
			},
		});
		this.#made = self.job(MadeJob, {
			run: async (args, ctx) => {
				// Started again after a crash loop in this incarnation: only new code may try again (decision 181).
				await passCrashGate(
					args.crashedIn,
					(gate) => this.#waiting(() => this.#store.changed(args, gate), gate),
					ctx,
				);
				await retrying(
					`things: the made hook of ${args.kind}'s ${args.thing}`,
					async (once) => {
						try {
							await this.#madeOnce(args, once);
						} finally {
							// Counted once a try is over, whatever it ended in: what a wait for one more try waits for.
							once.telemetry.metrics?.counter(MADE_TRIES).add(1);
						}
					},
					ctx,
				);
				return {};
			},
			finish: chainOnRestartLimit(
				() => this.#made,
				(args) => args.thing,
				() => this.#store.incarnation(),
			),
		});
	}

	/**
	 * Starts make `make` (phase `making`) in a commit of its own, before its first `making`: until it commits or is
	 * undone in this store object, a crash or a stop leaves its cleanup to the job's `finish`. A start refused leaves
	 * nothing (no run will read the promise kept for it).
	 */
	async begin(
		{ makes, ...make }: PendingMake & { readonly makes: "thing" | "workspace" },
		ctx: Ctx<P4Principal>,
	): Promise<void> {
		const pending = this.#pending(make.thing);
		try {
			await this.#making.start(make, ctx, { key: make.thing });
			if (makes === "thing") pending.thingKind = make.kind;
		} catch (error) {
			this.#underWay.delete(make.thing);
			throw error;
		}
	}

	/** In the make's commit: its `made` starts once it commits, as `made` says (a thing's with its input as checked). */
	commit(tx: Tx, make: PendingMake, made: MadeAs, by: Source): void {
		tx.start(this.#made, { ...make, made, by }, { key: make.thing });
	}

	/** The unsettled runs of both jobs, each keyed by its make's thing (what a keyed make waits on, `keyed-make.ts`). */
	get runs(): readonly Watchable<readonly KeyedRun[]>[] {
		return [this.#making.running, this.#made.running];
	}

	/** The kind of an ordinary Thing whose persisted `making` can still acquire secrets. */
	makingThingKind(thing: ThingId): KindName | undefined {
		return this.#underWay.get(thing)?.thingKind;
	}

	/** The make of `thing` committed or was undone: its `making` job (if it has one) settles; its run forgets it. */
	settled(thing: ThingOrWorkspaceId): void {
		const pending = this.#underWay.get(thing);
		if (pending === undefined) return;
		pending.thingKind = undefined;
		pending.settling.resolve();
	}

	/**
	 * The make of `row.thing` does not stand after its kind's `making` started (it threw, its commit was refused,
	 * another one thing won): the kind's `deleted` is written down, then its `making` job settles.
	 */
	async undo(row: RetireArgs): Promise<void> {
		// Keep the making job unsettled until retirement is durable, but refuse late secrets after cleanup starts.
		const pending = this.#underWay.get(row.thing);
		if (pending !== undefined) pending.thingKind = undefined;
		await this.#store.retire(row);
		this.settled(row.thing);
	}

	/** The committed makes whose `made` has not succeeded yet (`ThingsStore.madePending`), from the job's runs. */
	madePending(self: StoreSelf<P4Principal>): Watchable<MadePending[]> {
		return self.derive([this.#made.running], ([runs]) =>
			runs.flatMap((run) =>
				run.phase === "blocked"
					? []
					: [
							{
								thing: run.args.thing,
								attempts: run.state.attempts,
								...(run.state.error === undefined ? {} : { error: run.state.error }),
							},
						],
			),
		);
	}

	/**
	 * Whether a committed make whose `made` has not run yet acts in `workspaces` or on one of `things`: its hook runs in
	 * one of the workspaces (a workspace's in the new workspace; a thing's where it was made, a workspace's thing in its
	 * new workspace), or it made one of the things (wherever it is linked now).
	 */
	makingIn(workspaces: ReadonlySet<string>, things: ReadonlySet<string>): boolean {
		return this.#made.running.value.some(
			(run) => run.phase !== "blocked" && (things.has(run.args.thing) || workspaces.has(workspaceOf(run.args))),
		);
	}

	/**
	 * A removal cut workspaces (after its commit): the `made` of every workspace this cut took off its live path (`cut`:
	 * one of them, or one below it) is aborted, and this answers once the abort reached each hook running now (its
	 * signal fired), never waiting for a hook to settle: a slow hook's cleanup holds no removal. A run not in its hook
	 * starts none for a cut workspace (the live-path check right before each call). A thing's `made` stays until the
	 * thing itself goes (a starter thing may live on through another link). Reads the outstanding runs and their keyed
	 * paths, never the subtree.
	 */
	async cut(cut: (workspace: WorkspaceId) => boolean, ctx: Ctx<P4Principal>): Promise<void> {
		const told: Promise<void>[] = [];
		for (const run of this.#made.running.value) {
			// A workspace's make made a workspace's id.
			if (run.phase === "blocked" || run.args.made.of !== "workspace" || !cut(run.args.thing as WorkspaceId))
				continue;
			const aborted = this.#abort(run.id, run.args.thing, ctx);
			const signal = this.#inHook.get(run.args.thing);
			if (signal !== undefined) told.push(Promise.race([firedOf(signal), aborted]));
		}
		await Promise.all(told);
	}

	/** Things `things` were removed (after the removal's commit): the `made` still pending for them is aborted. */
	removed(things: ReadonlySet<ThingId>, ctx: Ctx<P4Principal>): void {
		for (const run of this.#made.running.value) {
			// A run's key is its make's thing.
			if (run.phase === "running" && run.key !== undefined && things.has(run.key as ThingId))
				void this.#abort(run.id, run.args.thing, ctx);
		}
	}

	/**
	 * Aborts run `id`, the `made` of `thing`; settles once the abort did. A failure is reported, never left unhandled:
	 * the abort waits for the hook to end, and the store ending first (a close, a stop) rejects it.
	 */
	#abort(id: string, thing: ThingOrWorkspaceId, ctx: Ctx<P4Principal>): Promise<void> {
		return this.#made.abort(id, ctx).then(
			() => {},
			(error) => reportError(`things: aborting the made of ${thing}`, error, ctx),
		);
	}

	/** Whether thing `thing` is there now (its `made` may run while its row is). */
	#exists(thing: ThingOrWorkspaceId, ctx: Ctx<P4Principal>): Promise<boolean> {
		return this.#self.tx((tx) => this.#store.exists(tx, thing), ctx);
	}

	/**
	 * Calls `made` for `make`; a workspace's hook is known by its abort signal while it runs (`cut` waits for that
	 * signal to fire, not for the hook to end).
	 */
	async #call(made: Made, make: Committed, ctx: Ctx<P4Principal>): Promise<void> {
		const signal = make.made.of === "workspace" ? ctx.abortSignal : undefined;
		if (signal !== undefined) this.#inHook.set(make.thing, signal);
		try {
			// Counted under what it made and where (a workspace's: the new workspace, once): its writes race a removal as
			// a method's do, so the thing's or workspace's retirement runs again after it (target §22).
			const args = madeArgsOf(make);
			await this.#store.calls().run(args.thing, args.workspace, made, args, ctx);
		} finally {
			if (signal !== undefined) this.#inHook.delete(make.thing);
		}
	}

	/** The entry a make's caller and its `making` job share until the job settles. */
	#pending(thing: ThingOrWorkspaceId) {
		let entry = this.#underWay.get(thing);
		if (entry === undefined) {
			entry = { thingKind: undefined, settling: Promise.withResolvers<void>() };
			this.#underWay.set(thing, entry);
		}
		return entry;
	}

	/**
	 * A `made` waiting for a registration (its hooks, or new code after a crash loop): counted when the wait starts,
	 * what a test (and an operator) can see of a run that waits.
	 */
	#waiting<T>(wait: () => Promise<T>, ctx: Ctx<P4Principal>): Promise<T> {
		ctx.telemetry.metrics?.counter(MADE_WAITS).add(1);
		return wait();
	}

	/**
	 * One try: the kind's `made`. Before it, what it made is read (gone, or a workspace no longer on a live path: over),
	 * then the hook is looked up with no wait before the call; while it can't run (absent, or unfit for the stored
	 * input: reported), it waits for a registration change and reads again. A hook's throw ends the try (`retrying`
	 * tries again).
	 */
	async #madeOnce(make: Committed, ctx: Ctx<P4Principal>): Promise<void> {
		for (;;) {
			// A workspace stands while it is on a live path (not cut, nor below a cut one, whatever the sweep reached),
			// read with no wait before the call, so a cut never misses a hook starting; a thing while its row is there.
			if (
				make.made.of === "workspace" ? !this.#store.live(workspaceOf(make)) : !(await this.#exists(make.thing, ctx))
			)
				return;
			const now = this.#store.madeNow(make);
			if (now.kind === "ready") {
				if (now.made !== undefined) await this.#call(now.made, make, ctx);
				return;
			}
			if (now.kind === "unfit") {
				reportError(
					`things: ${make.thing}'s made waits for code that reads its input: ${now.reason}`,
					undefined,
					ctx,
				);
			}
			await this.#waiting(() => this.#store.changed(make, ctx), ctx);
		}
	}
}

/** The workspace a committed make's `made` runs in: a workspace's new workspace, else where the thing was made. */
function workspaceOf(make: Committed): WorkspaceId {
	// A workspace's make made a workspace's id.
	return make.made.of === "workspace" ? (make.thing as WorkspaceId) : make.workspace;
}

/**
 * What a committed make's `made` gets (target §4, §8): a thing's id, workspace, input and maker; a workspace's id (as
 * `workspace` too), its parent and its maker, no input.
 */
function madeArgsOf({ thing, workspace, made, by }: Committed): Parameters<Made>[0] {
	switch (made.of) {
		case "thing":
			return { thing, workspace, input: made.input, by };
		case "workspace":
			// A workspace's make made a workspace's id.
			return { thing, workspace: thing as WorkspaceId, parent: workspace, by };
	}
}

/** Resolves once `signal` has fired (at once if it has). */
function firedOf(signal: AbortSignal): Promise<void> {
	if (signal.aborted) return Promise.resolve();
	return new Promise((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
}
