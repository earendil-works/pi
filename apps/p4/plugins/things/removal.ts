// Removing a workspace and telling the kinds a workspace is gone, as persisted jobs of the things store. A removal cuts
// the workspace's line in one commit (its whole subtree gives nothing from then on: the index finds no way up) and
// starts `things.remove` in it: its run clears the subtree in background commits of one workspace each (links, grants,
// switches, members, the things linked nowhere else with their delete hooks), then the workspace itself. Each clear
// starts `things.gone` in its commit: every kind's `workspaceGone` hook runs for the workspace. One run per workspace
// (the key); a crash or a reload resumes it (`rerun`: clearing and telling are safe to repeat); what throws is tried
// again with backoff (`retrying`). A run cut off by crashes waits for new code before it runs again (`jobs.ts`): the
// telling for another registration of the kinds' hooks, the removal (the things store's own code) for the next process.

import {
	type Ctx,
	defineJob,
	obj,
	type P4Principal,
	type Static,
	type StoreSelf,
	str,
	type Tx,
	untilAborted,
} from "@earendil-works/p4/v1";
import type { ServerHooks } from "./hooks.ts";
import {
	CHAINED,
	chainedArgs,
	type HooksRegistry,
	incarnationOf,
	type MembersRegistry,
	RetryState,
	retrying,
	untilAnyRegistrationChange,
} from "./jobs.ts";

/** A workspace being removed, with its path text: what is under it is cleared in background commits. */
export const RemoveArgs = obj({ workspace: str(), pathText: str(), ...CHAINED });

/** What a `things.remove` run clears (see `RemoveArgs`). */
export type RemoveArgs = Static<typeof RemoveArgs>;

/** A workspace's removal: its subtree cleared, then itself (see the file's head). */
export const Remove = defineJob("things.remove", {
	version: 1,
	args: RemoveArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** A workspace gone (cleared) whose kinds are told. */
export const GoneArgs = obj({ workspace: str(), ...CHAINED });

/** What a `things.gone` run tells (see `GoneArgs`). */
export type GoneArgs = Static<typeof GoneArgs>;

/** Every kind's `workspaceGone` for one gone workspace (see the file's head). */
export const Gone = defineJob("things.gone", {
	version: 1,
	args: GoneArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** What the removal needs of the store: its reads and writes, the registries, the process's incarnation. */
export type RemovalStore = {
	/** One workspace under `pathPrefix` that still has its line, if any (the named query `workspaces.under`). */
	under(pathPrefix: string, ctx: Ctx<P4Principal>): Promise<string | undefined>;
	/** Clears workspace `workspace` in one write: everything written there, its line and thing; its telling started. */
	clear(workspace: string, ctx: Ctx<P4Principal>): Promise<void>;
	readonly hooks: HooksRegistry;
	readonly members: MembersRegistry;
	/** Every registered kind's and family member's `workspaceGone` hook now, by the name of who gave it. */
	workspaceGones(): ReadonlyMap<string, NonNullable<ServerHooks<unknown>["workspaceGone"]>>;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
};

/** Starts a workspace's removal and the tellings of gone workspaces, in a transaction, with its commit. */
export type Removal = {
	/** In `tx`: workspace `workspace`, whose line `tx` cuts, is cleared after the commit. */
	removeIn(tx: Tx, args: RemoveArgs): void;
	/** In `tx`: every kind is told workspace `workspace`, which `tx` clears, is gone. */
	goneIn(tx: Tx, workspace: string): void;
};

/** Declares the things store's `things.remove` and `things.gone` jobs on `self` (see the file's head). */
export function serveRemoval(self: StoreSelf<P4Principal>, store: RemovalStore): Removal {
	const remove = self.job(Remove, {
		run: async ({ workspace, pathText, crashedIn }, ctx) => {
			// The store's own code crashed: it changes with the next process (a restart, an upgrade).
			if (crashedIn === incarnationOf(ctx)) await untilAborted(ctx);
			await retrying(
				`things: the removal of workspace ${workspace}`,
				async (once) => {
					for (;;) {
						const below = await store.under(pathText, once);
						if (below === undefined) break;
						await store.clear(below, once);
					}
					await store.clear(workspace, once);
				},
				ctx,
			);
			return {};
		},
		finish: (outcome, tx) => {
			const next = chainedArgs(outcome, store.incarnation());
			if (next !== undefined) tx.start(remove, next, { key: next.workspace });
		},
	});
	const gone = self.job(Gone, {
		run: async ({ workspace, crashedIn }, ctx) => {
			if (crashedIn === incarnationOf(ctx)) await untilAnyRegistrationChange(store.hooks, store.members, ctx);
			await retrying(
				`things: telling the kinds workspace ${workspace} is gone`,
				async (once) => {
					// Every hook runs even when one throws; the run tries them all again.
					const failed: unknown[] = [];
					for (const [kind, workspaceGone] of store.workspaceGones()) {
						try {
							await workspaceGone(workspace, once);
						} catch (error) {
							failed.push(new Error(`${kind}'s workspaceGone`, { cause: error }));
						}
					}
					if (failed.length > 0) throw new AggregateError(failed, `${failed.length} workspaceGone hooks failed`);
				},
				ctx,
			);
			return {};
		},
		finish: (outcome, tx) => {
			const next = chainedArgs(outcome, store.incarnation());
			if (next !== undefined) tx.start(gone, next, { key: next.workspace });
		},
	});
	return {
		removeIn: (tx, args) => void tx.start(remove, args, { key: args.workspace }),
		goneIn: (tx, workspace) => void tx.start(gone, { workspace }, { key: workspace }),
	};
}
