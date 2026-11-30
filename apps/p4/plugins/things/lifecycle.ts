// A removed thing's `deleted` hooks (clearing what its kind and its family member keep in it, target §4, §22): a
// persisted job of the things store, `things.retire`, started in the commit that removed the thing (`retireIn`), one
// run per thing (its key). Its run waits until a plugin serves the kind with a member that reads the thing's declaration
// (`untilRegistered`), then runs the hooks, the family member's first, then the family's (target §4), the member and
// its version kept even after an uninstall; a hook that throws is tried again with backoff until it succeeds
// (`retrying`), and a run cut off by crashes waits for new code before it runs again (`jobs.ts`). A crash or a reload
// resumes the run (`rerun`: the hooks are safe to repeat). (A new thing's `making` runs before the commit that makes
// it: see `make.ts`; what it prepared for an id that does not stand is cleared the same way, `retire`.) Deletion R's
// run again after calls under way is ERNDL-1251's.

import {
	arr,
	type Ctx,
	defineJob,
	int,
	type JobHandle,
	obj,
	oneOf,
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
	type MembersRegistry,
	passCrashGate,
	RetryState,
	retrying,
	untilRegistered,
	untilRegistrationChange,
} from "./jobs.ts";

/** The parts of a thing whose hooks run: its kind's (a family's) and its family member's. */
export const HookPart = oneOf("kind", "member");

/** One part of a thing whose hooks run (see `HookPart`). */
export type HookPart = Static<typeof HookPart>;

/**
 * A thing removed (or never made after its `making` started) whose parts have not cleared it yet: its kind, family
 * member and the member's declaration the thing was at (its version and fingerprint: only a member that reads it, of
 * that declaration or a newer version, clears it, target §7), and the parts whose `deleted` runs (a removed thing:
 * both; a make refused: those whose `making` started).
 */
export const RetireArgs = obj({
	thing: str(),
	kind: str(),
	familyMember: str(),
	memberVersion: int(),
	memberFingerprint: str(),
	parts: arr(HookPart),
	...CHAINED,
});

/** What a `things.retire` run clears (see `RetireArgs`). */
export type RetireArgs = Static<typeof RetireArgs>;

/** A removed thing's delete hooks, one run per thing (see the file's head). */
export const Retire = defineJob("things.retire", {
	version: 1,
	args: RetireArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** A part's `deleted` hook, as a registration offers it now. */
export type Deleted = NonNullable<ServerHooks<unknown>["deleted"]>;

/**
 * What clears a part of a removed thing now: its `deleted` hook, none (the part declares no hook), or a wait (no plugin
 * registers the kind, or no member that reads the thing's declaration is installed).
 */
export type DeleteOf =
	| { readonly kind: "hook"; readonly deleted: Deleted }
	| { readonly kind: "none" }
	| { readonly kind: "wait" };

/** The parts' order of a delete: the family member's first, then the kind's (the reverse of `making`'s order). */
const DELETE_ORDER: readonly HookPart[] = ["member", "kind"];

/** What the lifecycle reads of the store: the registries, the hooks a row's parts have now, the process's incarnation. */
export type LifecycleStore = {
	readonly hooks: HooksRegistry;
	readonly members: MembersRegistry;
	/** What clears `row`'s part `part` as registered now (see `DeleteOf`). */
	deleteOf(row: RetireArgs, part: HookPart): DeleteOf;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
};

/** Starts a removed thing's delete hooks: in a transaction, with its commit, or on its own. */
export type Lifecycle = {
	/** In `tx`: the run starts with its commit (both or neither). */
	retireIn(tx: Tx, row: RetireArgs): void;
	/** On its own (a refused make's undo): the run's start committed when this resolves. */
	retire(row: RetireArgs, ctx: Ctx<P4Principal>): Promise<void>;
};

/** Declares the things store's `things.retire` job on `self` (see the file's head). */
export function serveLifecycle(self: StoreSelf<P4Principal>, store: LifecycleStore): Lifecycle {
	const { hooks, members } = store;
	const job: JobHandle<RetireArgs, unknown, unknown> = self.job(Retire, {
		run: async (row, ctx) => {
			await passCrashGate(
				row.crashedIn,
				(gate) => untilRegistrationChange(hooks, members, row.kind, row.familyMember, gate),
				ctx,
			);
			await retrying(
				`things: the delete hook of ${row.kind} for ${row.thing}`,
				async (once) => {
					// Each part's hook looked up as it is called: a plugin may reload during the one before.
					for (const part of DELETE_ORDER) {
						if (!row.parts.includes(part)) continue;
						const now = await untilRegistered(hooks, members, () => ready(store.deleteOf(row, part)), once);
						if (now.kind === "hook") await now.deleted(row.thing, once);
					}
				},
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

/** `found`, once it is no wait (`untilRegistered`'s find). */
function ready(found: DeleteOf): Exclude<DeleteOf, { readonly kind: "wait" }> | undefined {
	return found.kind === "wait" ? undefined : found;
}
