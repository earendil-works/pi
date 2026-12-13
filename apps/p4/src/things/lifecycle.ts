// A removed thing's or workspace's retirement (target §4, §22): a persisted `pi.things.retire` job started in the
// commit that removed it (`retireIn`), one run per thing (its key). Its run waits until a plugin registers the kind
// (`untilRegistered`), then runs its `deleted` hook and the plugins' cleanups of a deleted thing (`ThingCleanups`: each
// owner of a record bound to the thing, waited for until its plugin contributes its step; the secrets plugin retires
// the secrets) in the same retrying attempt; the kind is kept even after an uninstall. A failure retries the whole
// retirement with backoff, and a run cut off by crashes waits for new code of what it runs before it runs again (the
// kind's hooks or a participating owner's cleanup, by value: `jobs.ts`). A crash or reload resumes the run (`rerun`:
// every step is safe to repeat). A new thing's `making` runs before the commit that makes it (`make.ts`); what it
// prepared for an id that does not stand is cleared by the same retirement. A call on the thing (or, for a workspace,
// on a thing held in it) that ran beside a try may have written after it: the try runs again once no call runs, until
// one had no call beside it (`untilQuiet`, `calls.ts`; target §22).

import {
	type Ctx,
	type JobHandle,
	KindName,
	type NativeWatchable,
	obj,
	type P4Principal,
	type PluginName,
	type Static,
	type StoreSelf,
	type TableItem,
	type ThingId,
	ThingOrWorkspaceId,
	type Tx,
	until,
	type Watchable,
	withCancel,
} from "@earendil-works/p4/v1";
import { type RunningCalls, untilQuiet } from "./calls.ts";
import type { ThingCleanup } from "./contract.server.ts";
import type { ServerHooks } from "./hooks.ts";
import {
	CHAINED,
	chainOnRestartLimit,
	type HooksRegistry,
	passCrashGate,
	RetryState,
	retrying,
	untilRegistered,
} from "./jobs.ts";
import type { KeyedRun } from "./keyed-make.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A thing or workspace removed (or never made after its `making` started) whose kind has not cleared it yet: its id
 * and its kind (a thing kind or a workspace kind).
 */
export const RetireArgs = obj({ thing: ThingOrWorkspaceId, kind: KindName, ...CHAINED });

/** What a `pi.things.retire` run clears (see `RetireArgs`). */
export type RetireArgs = Static<typeof RetireArgs>;

/** A removed thing's retirement, one run per thing (see the file's head). */
export const Retire = thingsPlugin.job("retire", {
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

/**
 * What the lifecycle reads of the store: registered hooks, secret retirement, the process incarnation and its running
 * calls.
 */
export type LifecycleStore = {
	readonly hooks: HooksRegistry;
	/** What clears `row` as registered now (see `DeleteOf`). */
	deleteOf(row: RetireArgs): DeleteOf;
	/** The owners' steps for a deleted thing's records (`ThingCleanups`), by owner. */
	readonly cleanups: NativeWatchable<ReadonlyMap<string, TableItem<ThingCleanup>>>;
	/** The plugins owning a record of `thing`, committed or not. */
	recordOwners(thing: ThingId, context: Ctx<P4Principal>): Promise<readonly PluginName[]>;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
	/** The process's running calls (`calls.ts`): what a try waits for before it runs again. */
	calls(): RunningCalls;
};

/** Starts a removed thing's retirement: in a transaction, with its commit, or on its own; its runs. */
export type Lifecycle = {
	/** The unsettled retirements, each keyed by its thing (what a keyed make waits on, `keyed-make.ts`). */
	readonly running: Watchable<readonly KeyedRun[]>;
	/** In `tx`: the run starts with its commit (both or neither). */
	retireIn(tx: Tx, row: RetireArgs): void;
	/** On its own (a refused make's undo): the run's start committed when this resolves. */
	retire(row: RetireArgs, ctx: Ctx<P4Principal>): Promise<void>;
};

/** Declares the things store's `pi.things.retire` job on `self` (see the file's head). */
export function serveLifecycle(self: StoreSelf<P4Principal>, store: LifecycleStore): Lifecycle {
	const job: JobHandle<RetireArgs, unknown, unknown> = self.job(Retire, {
		run: async (row, ctx) => {
			await passCrashGate(row.crashedIn, (gate) => untilRetirementCodeChange(row, store, gate), ctx);
			await retrying(
				`things: the retirement of ${row.kind} ${row.thing}`,
				(once) => untilQuiet(store.calls(), row.thing, () => retireOnce(row, store, once), once),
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
		running: job.running,
		retireIn: (tx, row) => void tx.start(job, row, { key: row.thing }),
		retire: async (row, ctx) => {
			await job.start(row, ctx, { key: row.thing });
		},
	};
}

/**
 * One run of `row`'s retirement: its kind's `deleted` (looked up as it is called, waited for while no plugin registers
 * the kind), then each record owner's cleanup (waited for until its plugin contributes it).
 */
async function retireOnce(row: RetireArgs, store: LifecycleStore, ctx: Ctx<P4Principal>): Promise<void> {
	// The hook looked up as it is called: its plugin may reload meanwhile.
	const now = await untilRegistered(
		store.hooks,
		() => {
			const found = store.deleteOf(row);
			return found.kind === "wait" ? undefined : found;
		},
		ctx,
	);
	// As a thing's id: a workspace kind's `deleted` gets its workspace's id, and a workspace holds no records, so for
	// one this finds no owner.
	const thing = row.thing as ThingId;
	if (now.kind === "hook") await now.deleted(thing, ctx);
	// Each owner's step, waited for until its plugin contributes it: the records are cleared even when their owner loads
	// after the thing went.
	for (const owner of await store.recordOwners(thing, ctx)) {
		const cleanups = await until(store.cleanups, (table) => table.has(owner), ctx);
		await cleanups.get(owner)!.value.retire(thing, ctx);
	}
}

/**
 * Resolves once what `row`'s retirement runs is new code: its kind's hooks, or the cleanup of an owner holding a record
 * of the thing, another contribution than now (compared by value: a registry composes new entries for unchanged
 * contributors, and another plugin's reload changes nothing here). The losing wait ends with it.
 */
async function untilRetirementCodeChange(row: RetireArgs, store: LifecycleStore, ctx: Ctx<P4Principal>): Promise<void> {
	// As a thing's id: a workspace holds no records, so for one this finds no owner.
	const owners = await store.recordOwners(row.thing as ThingId, ctx);
	const hook = store.hooks.value.get(row.kind)?.value;
	const cleanups = new Map(owners.map((owner) => [owner, store.cleanups.value.get(owner)?.value]));
	const { context: either, cancel } = withCancel(ctx);
	try {
		await Promise.race([
			until(store.hooks, (now) => now.get(row.kind)?.value !== hook, either),
			until(store.cleanups, (now) => owners.some((owner) => now.get(owner)?.value !== cleanups.get(owner)), either),
		]);
	} finally {
		cancel();
	}
}
