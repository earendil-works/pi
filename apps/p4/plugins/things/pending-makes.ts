// Pending makes (target §4, §8): a make is two persisted jobs of the things store (Chord's jobs, design §15), so a
// crash at any point is cleaned up or finished by Chord's own resume.
// - `things.making`, started in a commit of its own before the first `making` runs, settles when the make commits or
//   is undone. Cut off by a crash or a stop of the store (a reload of the things plugin past its drain) it is abandoned
//   (`resume: "abandon"`), and its `finish` cleans up a make that did not commit: in its own transaction it starts the
//   lifecycle's `things.retire` job for every part with a `making` hook (which of them started is unknown then; a
//   `deleted` is safe to repeat, also for a part that prepared nothing).
// - `things.made`, started in the make's commit, runs the thing's `made` hooks (the family's, then the family member's)
//   and is rerun after a crash (`resume: "rerun"`: the hooks are safe to repeat). It waits until hooks that read the
//   thing's declaration are registered (target §7: as a delete waits); before each part it reads the thing and the
//   hooks again (the thing gone: it is over, so no hook starts after the thing's `deleted`); a hook that throws is
//   tried again with backoff, its attempts and last error in the run's state (what `info.seeds` reads); a removal of
//   the thing aborts its run. A run cut off by five crashes in a row starts again carrying the incarnation it crashed
//   in, and in that incarnation first waits for new code (`jobs.ts`).

import {
	arr,
	type Ctx,
	defineJob,
	int,
	type JobHandle,
	obj,
	type P4Principal,
	reportError,
	type Static,
	type StoreSelf,
	str,
	type Tx,
	unknown,
	untilAborted,
	type Watchable,
} from "@earendil-works/p4/v1";
import type { MadePending as MadePendingSchema } from "./contract.server.ts";
import { type Source, Source as SourceSchema, WORKSPACE_KIND } from "./contract.ts";
import type { ServerHooks } from "./hooks.ts";
import {
	CHAINED,
	type Chained,
	chainOnRestartLimit,
	passCrashGate,
	type RetryCtx,
	RetryState,
	retrying,
} from "./jobs.ts";
import { HookPart, type RetireArgs } from "./lifecycle.ts";

/**
 * What a make's two jobs know of it: the new thing, the workspace it is made in (a workspace family member's: its
 * parent), its kind, family member and that member's version and fingerprint (the declaration it is made under).
 */
const MAKE_FIELDS = {
	thing: str(),
	workspace: str(),
	kind: str(),
	familyMember: str(),
	version: int(),
	fingerprint: str(),
};

/** A make between its first write and its commit: abandoned after a crash, its `finish` cleans up (the file's head). */
const MakingJob = defineJob("things.making", {
	version: 1,
	/** The parts with a `making` hook: what the cleanup runs. */
	args: obj({ ...MAKE_FIELDS, parts: arr(HookPart) }),
	result: obj({}),
	persist: { resume: "abandon" },
});

/** A committed make's `made` hooks, rerun after a crash (the file's head). */
const MadeJob = defineJob("things.made", {
	version: 1,
	/** The input `made` gets (the resolved one: never a secret, target §15), who made it, and the chained run's crash. */
	args: obj({ ...MAKE_FIELDS, input: unknown(), by: SourceSchema, ...CHAINED }),
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** A make as its jobs know it (see `MAKE_FIELDS`). */
export type PendingMake = {
	readonly thing: string;
	readonly workspace: string;
	readonly kind: string;
	readonly familyMember: string;
	readonly version: number;
	readonly fingerprint: string;
};

/** A make before its commit: the parts with a `making` hook. */
type Making = PendingMake & { readonly parts: HookPart[] };

/** A committed make: the input `made` gets and who made it. */
type Committed = PendingMake & Chained & { readonly input: unknown; readonly by: Source };

/** What `making` and `made` get (target §4, §8): a workspace family member's with the new workspace and its parent. */
type HookArgs = {
	readonly thing: string;
	readonly workspace: string;
	readonly parent?: string;
	readonly input: unknown;
	readonly by: Source;
	readonly familyMember: string;
};

/**
 * What a make's hooks get for `thing` of `kind`, made in `workspace`: a workspace family member's names the new
 * workspace itself and its parent (target §8), any other thing's the workspace it is made in.
 */
export function hookArgsOf(kind: string, { thing, workspace, input, by, familyMember }: HookArgs): HookArgs {
	return kind === WORKSPACE_KIND
		? { thing, workspace: thing, parent: workspace, input, by, familyMember }
		: { thing, workspace, input, by, familyMember };
}

/** A committed make whose `made` has not succeeded yet (see `ThingsStore.madePending`). */
type MadePending = Static<typeof MadePendingSchema>;

/** A part's `made` hook. */
type Made = NonNullable<ServerHooks<unknown>["made"]>;

/** The `made` hooks of a thing, by part: its family's (or `defineThing` kind's) and its family member's. */
export type MadeHooks = { readonly kind?: Made; readonly member?: Made };

/**
 * Whether the `made` hooks of a pending make can run now: `ready` with the hooks registered for its declaration;
 * `absent` while none are (its kind's or member's plugin gone, another declaration installed); `unfit` while the code
 * registered can't read its stored input (an upgrade changed `resolved`: target §4, it waits for code that can).
 */
export type MadeNow =
	| { readonly kind: "ready"; readonly hooks: MadeHooks }
	| { readonly kind: "absent" }
	| { readonly kind: "unfit"; readonly reason: string };

/** What pending makes need of the store. */
export type PendingMakesStore = {
	/**
	 * Whether thing `thing` is there, as `tx` reads it (a removal takes its row; an abandoned make's `finish`: did it
	 * commit?).
	 */
	exists(tx: Tx, thing: string): Promise<boolean>;
	/** Whether `make`'s `made` hooks can run now (see `MadeNow`). */
	madeNow(make: PendingMake & { readonly input: unknown }): MadeNow;
	/**
	 * Resolves once `make`'s kind's hooks or its family member's registration differ from the ones current now (new code,
	 * or its plugin back: `untilRegistrationChange`).
	 */
	changed(make: PendingMake, ctx: Ctx<P4Principal>): Promise<void>;
	/** In `tx`: the lifecycle's cleanup of `row`'s parts (their `deleted`) starts with its commit. */
	retireIn(tx: Tx, row: RetireArgs): void;
	/**
	 * The lifecycle's cleanup of `row`'s parts on its own, under the store's own context: resolves once its start
	 * committed (it runs after).
	 */
	retire(row: RetireArgs): Promise<void>;
	/** The incarnation of the server host the store object runs on now. */
	incarnation(): string;
	/** Counts `name` (a `finish` has no context: the store's own). */
	count(name: string): void;
};

/** What a `made` run's state holds (`RetryState`). */
type Retries = RetryCtx["state"]["value"];

/** The parts whose `made` runs, in `making`'s order: the family's, then the family member's. */
const PARTS = ["kind", "member"] as const;

/** The pending makes of one store object: its two jobs (the file's head). */
export class PendingMakesRun {
	readonly #self: StoreSelf<P4Principal>;
	readonly #store: PendingMakesStore;
	readonly #making: JobHandle<Making, Record<string, never>, undefined>;
	readonly #made: JobHandle<Committed, Record<string, never>, Retries>;
	/** The makes under way in this store object, by thing: their `making` job's run settles when they settle. */
	readonly #underWay = new Map<string, PromiseWithResolvers<void>>();

	/** The two jobs of the store object `self` (its factory's), over `store`. */
	constructor(self: StoreSelf<P4Principal>, store: PendingMakesStore) {
		this.#self = self;
		this.#store = store;
		this.#making = self.job(MakingJob, {
			// Settled by the make (committed or undone); a stop of the store cuts it off (its signal): then abandoned.
			run: async ({ thing }, ctx) => {
				try {
					await Promise.race([this.#settling(thing).promise, untilAborted(ctx)]);
				} finally {
					this.#underWay.delete(thing);
				}
				// Stopped before the make settled: it ends aborted, and the next attempt abandons it (its cleanup).
				ctx.abortSignal?.throwIfAborted();
				return {};
			},
			finish: async (outcome, tx) => {
				if (outcome.kind === "done") return;
				this.#store.count("things.making.abandoned");
				// Cut off by a crash or a stop: a make that committed meanwhile stands (its `made` is its own job); one that
				// did not, never will, and its parts' `deleted` runs.
				const { thing, kind, familyMember, version, fingerprint, parts } = outcome.args;
				if (await this.#store.exists(tx, thing)) return;
				this.#store.retireIn(tx, {
					thing,
					kind,
					familyMember,
					memberVersion: version,
					memberFingerprint: fingerprint,
					parts,
				});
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
					`things: the made hooks of ${args.kind}'s ${args.thing}`,
					async (once) => {
						try {
							await this.#parts(args, once);
						} finally {
							// Counted once a try is over, whatever it ended in: what a wait for one more try waits for.
							once.telemetry.metrics?.counter("things.made.tries").add(1);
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
	async begin(make: Making, ctx: Ctx<P4Principal>): Promise<void> {
		this.#settling(make.thing);
		try {
			await this.#making.start(make, ctx, { key: make.thing });
		} catch (error) {
			this.#underWay.delete(make.thing);
			throw error;
		}
	}

	/** In the make's commit: its `made` starts once it commits, with the resolved input `input`. */
	commit(tx: Tx, make: PendingMake, input: unknown, by: Source): void {
		tx.start(this.#made, { ...make, input, by }, { key: make.thing });
	}

	/** The make of `thing` committed or was undone: its `making` job (if it has one) settles; its run forgets it. */
	settled(thing: string): void {
		this.#underWay.get(thing)?.resolve();
	}

	/**
	 * The make of `row.thing` does not stand (a `making` threw, its commit was refused, another one thing won): the
	 * `deleted` of the parts whose `making` started is written down, then its `making` job settles.
	 */
	async undo(row: RetireArgs): Promise<void> {
		if (row.parts.length > 0) await this.#store.retire(row);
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

	/** Things `things` were removed (after the removal's commit): the `made` still pending for them is aborted. */
	removed(things: ReadonlySet<string>, ctx: Ctx<P4Principal>): void {
		for (const run of this.#made.running.value) {
			if (run.phase === "running" && run.key !== undefined && things.has(run.key))
				void this.#made.abort(run.id, ctx);
		}
	}

	/** The promise make `thing` settles: made by `begin`, kept until its `making` run read it. */
	#settling(thing: string): PromiseWithResolvers<void> {
		let settling = this.#underWay.get(thing);
		if (settling === undefined) {
			settling = Promise.withResolvers<void>();
			this.#underWay.set(thing, settling);
		}
		return settling;
	}

	/**
	 * A `made` waiting for a registration (its hooks, or new code after a crash loop): counted when the wait starts, what
	 * a test (and an operator) can see of a run that waits.
	 */
	#waiting<T>(wait: () => Promise<T>, ctx: Ctx<P4Principal>): Promise<T> {
		ctx.telemetry.metrics?.counter("things.made.waits").add(1);
		return wait();
	}

	/**
	 * One try: each part's `made`. Before each, the thing is read (gone: over), then the hooks are looked up with no wait
	 * before the call; while none can run (absent, or unfit for the stored input: reported), it waits for a registration
	 * change and reads the thing again. A hook's throw ends the try (`retrying` tries again).
	 */
	async #parts(make: Committed, ctx: Ctx<P4Principal>): Promise<void> {
		for (const part of PARTS) {
			for (;;) {
				if (!(await this.#self.tx((tx) => this.#store.exists(tx, make.thing), ctx))) return;
				const now = this.#store.madeNow(make);
				if (now.kind === "ready") {
					const made = now.hooks[part];
					if (made !== undefined) await made(hookArgsOf(make.kind, make), ctx);
					break;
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
}
