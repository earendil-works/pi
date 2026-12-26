// Removing a workspace and telling the kinds it is gone, as persisted jobs of the things store.
// The line is cut in one commit: the whole subtree gives nothing from then on (the index finds no way up). The sweep
// then clears one workspace per background commit, deepest first, found by parent: no path is kept in the job, so a
// move above it changes nothing. A sweep that cleared archived workspaces tells the move pulses at its end: no cache
// tells it. `workspaceGone` runs again after calls on the workspace's things that ran beside it (target §22).
//
// A crash or reload resumes a run: clearing and telling are safe to repeat. A run cut off by crashes waits for new
// code: the telling for another registration of the kinds' hooks, the removal for the next process.

import {
	type Ctx,
	type JobHandle,
	KindName,
	obj,
	type PiRoamPrincipal,
	type Static,
	type StoreSelf,
	type Tx,
	untilAborted,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type RunningCalls, untilQuiet } from "./calls.ts";
import type { ServerHooks } from "./hooks.ts";
import {
	CHAINED,
	chainOnRestartLimit,
	type HooksRegistry,
	passCrashGate,
	RetryState,
	retrying,
	untilAnyRegistrationChange,
} from "./jobs.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A workspace being removed, with its workspace kind (its line is cut in the removal's commit, so its kind is kept here
 * for its delete hook): what is under it is cleared in background commits, found by parent.
 */
export const RemoveArgs = obj({ workspace: WorkspaceId, kind: KindName, ...CHAINED });

/** What a `pi.things.remove` run clears (see `RemoveArgs`). */
export type RemoveArgs = Static<typeof RemoveArgs>;

/** A workspace's removal: its subtree cleared, then itself (see the file's head). */
export const Remove = thingsPlugin.job("remove", {
	version: 1,
	args: RemoveArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** A workspace gone (cleared) whose kinds are told. */
export const GoneArgs = obj({ workspace: WorkspaceId, ...CHAINED });

/** What a `pi.things.gone` run tells (see `GoneArgs`). */
export type GoneArgs = Static<typeof GoneArgs>;

/** Every kind's `workspaceGone` for one gone workspace (see the file's head). */
export const Gone = thingsPlugin.job("gone", {
	version: 1,
	args: GoneArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** What the removal needs of the store: its reads and writes, the registries, the process's incarnation. */
export type RemovalStore = {
	/**
	 * A workspace below `workspace` with no workspace below it, if any (the named query `workspaces.children`, one keyed
	 * read a level): the sweep's next, deepest first, so every line it leaves still names its parent.
	 */
	below(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<WorkspaceId | undefined>;
	/**
	 * Clears workspace `workspace`, at or below the removed `top`, in one write: everything written there and its line
	 * (if still there); its kind's delete hook, its telling and the plugins' (`WorkspaceChanges`) started. `kind` is its
	 * workspace kind when its line was cut (else read from its line). Answers whether the line was an archived one.
	 */
	clear(
		clearing: { readonly workspace: WorkspaceId; readonly top: WorkspaceId; readonly kind?: KindName },
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<boolean>;
	/**
	 * A removal's sweep cleared archived workspaces below the removed one (the caches told nothing of them): told once,
	 * at its end, to what reads them (a move's report, `pulses.ts`).
	 */
	sweptArchived(): void;
	readonly hooks: HooksRegistry;
	/** Who gives a `workspaceGone` now: the names of the kinds with one. */
	workspaceGoneNames(): readonly KindName[];
	/**
	 * The `workspaceGone` kind `kind` gives now, if it still does: looked up as it is called, never kept across an
	 * await.
	 */
	workspaceGoneOf(kind: KindName): NonNullable<ServerHooks<unknown>["workspaceGone"]> | undefined;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
	/** The process's running calls (`calls.ts`): what a telling waits for before it runs again. */
	calls(): RunningCalls;
};

/** Starts a workspace's removal and the tellings of gone workspaces, in a transaction, with its commit. */
export type Removal = {
	/** In `tx`: workspace `workspace`, whose line `tx` cuts, is cleared after the commit. */
	removeIn(tx: Tx, args: RemoveArgs): void;
	/** In `tx`: every kind is told workspace `workspace`, which `tx` clears, is gone. */
	goneIn(tx: Tx, workspace: WorkspaceId): void;
};

/** Declares the things store's `pi.things.remove` and `pi.things.gone` jobs on `self` (see the file's head). */
export function serveRemoval(self: StoreSelf<PiRoamPrincipal>, store: RemovalStore): Removal {
	const remove: JobHandle<RemoveArgs, unknown, unknown> = self.job(Remove, {
		run: async ({ workspace, kind, crashedIn }, ctx) => {
			// The store's own code crashed: it changes with the next process (a restart, an upgrade), never in this one.
			await passCrashGate(
				crashedIn,
				async (gate) => {
					await untilAborted(gate);
					throw gate.abortSignal!.reason;
				},
				ctx,
			);
			// Kept across tries: a try that failed part way cleared what it cleared.
			let archived = false;
			await retrying(
				`things: the removal of workspace ${workspace}`,
				async (once) => {
					for (;;) {
						const below = await store.below(workspace, once);
						if (below === undefined) break;
						if (await store.clear({ workspace: below, top: workspace }, once)) archived = true;
					}
					await store.clear({ workspace, top: workspace, kind }, once);
				},
				ctx,
			);
			if (archived) store.sweptArchived();
			return {};
		},
		finish: chainOnRestartLimit(
			() => remove,
			(args) => args.workspace,
			store.incarnation,
		),
	});
	const gone: JobHandle<GoneArgs, unknown, unknown> = self.job(Gone, {
		run: async ({ workspace, crashedIn }, ctx) => {
			await passCrashGate(crashedIn, (gate) => untilAnyRegistrationChange(store.hooks, gate), ctx);
			await retrying(
				`things: telling the kinds workspace ${workspace} is gone`,
				(once) => untilQuiet(store.calls(), workspace, () => tellOnce(workspace, store, once), once),
				ctx,
			);
			return {};
		},
		finish: chainOnRestartLimit(
			() => gone,
			(args) => args.workspace,
			store.incarnation,
		),
	});
	return {
		removeIn: (tx, args) => void tx.start(remove, args, { key: args.workspace }),
		goneIn: (tx, workspace) => void tx.start(gone, { workspace }, { key: workspace }),
	};
}

/**
 * One telling of gone workspace `workspace`: every kind's `workspaceGone`, each run even when one throws (the run tries
 * them all again). Who to tell is taken now, each hook looked up as it is called (a plugin may reload during the one
 * before; one gone is skipped).
 */
async function tellOnce(workspace: WorkspaceId, store: RemovalStore, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const failed: unknown[] = [];
	for (const kind of store.workspaceGoneNames()) {
		const workspaceGone = store.workspaceGoneOf(kind);
		if (workspaceGone === undefined) continue;
		try {
			await workspaceGone(workspace, ctx);
		} catch (error) {
			failed.push(new Error(`${kind}'s workspaceGone`, { cause: error }));
		}
	}
	if (failed.length > 0) throw new AggregateError(failed, `${failed.length} workspaceGone hooks failed`);
}
