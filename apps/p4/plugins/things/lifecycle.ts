// A removed thing's or workspace's `deleted` hook followed by its secret cleanup (target §4, §22): a persisted job
// of the things store, `things.retire`, started in the commit that removed it (`retireIn`), one run per thing (its
// key). Its run waits until a plugin registers the kind (`untilRegistered`), then runs its hook and clears its secrets;
// the kind is kept even after an uninstall. A failure is tried again with backoff until it succeeds (`retrying`), and
// a run cut off by crashes waits for new code before it runs again (`jobs.ts`). A crash or a reload resumes the run
// (`rerun`: both steps are safe to repeat). (A new thing's `making` runs before the commit that makes it: see
// `make.ts`; what it prepared for an id that does not stand is cleared the same way, `retire`.) Deletion R's run again
// after calls under way is ERNDL-1251's.

import {
	type Ctx,
	defineJob,
	type JobHandle,
	obj,
	type P4Principal,
	type Static,
	type StoreSelf,
	str,
	type Tx,
} from "@earendil-works/p4/v1";
import type { ServerHooks } from "./hooks.ts";
import {
	CHAINED,
	chainOnRestartLimit,
	type HooksRegistry,
	passCrashGate,
	RetryState,
	retrying,
	untilRegistered,
	untilRegistrationChange,
} from "./jobs.ts";

/**
 * A thing or workspace removed (or never made after its `making` started) whose kind has not cleared it yet: its id
 * and its kind (a thing kind or a workspace kind).
 */
export const RetireArgs = obj({ thing: str(), kind: str(), ...CHAINED });

/** What a `things.retire` run clears (see `RetireArgs`). */
export type RetireArgs = Static<typeof RetireArgs>;

/** A removed thing's retirement, one run per thing (see the file's head). */
export const Retire = defineJob("things.retire", {
	version: 1,
	args: RetireArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** A kind's `deleted` hook, as its registration offers it now. */
export type Deleted = NonNullable<ServerHooks<unknown>["deleted"]>;

/**
 * What clears a removed thing now: its kind's `deleted` hook, none (it declares no hook), or a wait (no plugin
 * registers the kind).
 */
export type DeleteOf =
	| { readonly kind: "hook"; readonly deleted: Deleted }
	| { readonly kind: "none" }
	| { readonly kind: "wait" };

/** What the lifecycle reads of the store: registered hooks, secret cleanup and the process incarnation. */
export type LifecycleStore = {
	readonly hooks: HooksRegistry;
	/** What clears `row` as registered now (see `DeleteOf`). */
	deleteOf(row: RetireArgs): DeleteOf;
	/** Clears every secret controlled by `thing`, after its kind's delete hook. Safe to repeat. */
	clearThingSecrets(thing: string, context: Ctx<P4Principal>): Promise<void>;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
};

/** Starts a removed thing's retirement: in a transaction, with its commit, or on its own. */
export type Lifecycle = {
	/** In `tx`: the run starts with its commit (both or neither). */
	retireIn(tx: Tx, row: RetireArgs): void;
	/** On its own (a refused make's undo): the run's start committed when this resolves. */
	retire(row: RetireArgs, ctx: Ctx<P4Principal>): Promise<void>;
};

/** Declares the things store's `things.retire` job on `self` (see the file's head). */
export function serveLifecycle(self: StoreSelf<P4Principal>, store: LifecycleStore): Lifecycle {
	const { hooks } = store;
	const job: JobHandle<RetireArgs, unknown, unknown> = self.job(Retire, {
		run: async (row, ctx) => {
			await passCrashGate(row.crashedIn, (gate) => untilRegistrationChange(hooks, row.kind, gate), ctx);
			await retrying(
				`things: the delete hook of ${row.kind} for ${row.thing}`,
				async (once) => {
					// The hook looked up as it is called: its plugin may reload meanwhile.
					const now = await untilRegistered(
						hooks,
						() => {
							const found = store.deleteOf(row);
							return found.kind === "wait" ? undefined : found;
						},
						once,
					);
					if (now.kind === "hook") await now.deleted(row.thing, once);
				},
				ctx,
			);
			await retrying(
				`things: the secret cleanup for ${row.thing}`,
				(once) => store.clearThingSecrets(row.thing, once),
				ctx,
			);
			return {};
		},
		finish: chainOnRestartLimit(
			() => job,
			(row) => row.thing,
			store.incarnation,
		),
	});
	return {
		retireIn: (tx, row) => void tx.start(job, row, { key: row.thing }),
		retire: async (row, ctx) => {
			await job.start(row, ctx, { key: row.thing });
		},
	};
}
