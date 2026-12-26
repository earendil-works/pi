// Telling the plugins what commits did to workspaces (`WorkspaceChanges`, target §8 "Telling plugins"): a queue per
// handler's owner, filled in the commit that archives, restores or clears workspaces, and drained by a persisted job of
// the things store keyed by the owner (`pi.things.tell-workspace-changes`), one change at a time in commit order.
// A change is queued for the owners contributing a handler at its commit: the commit's check finds the same owners as
// the write queued for, else the write is made again (`OWNERS_CHANGED`), so a handler contributed meanwhile either gets
// the change or its catch-up read finds it committed. One queued stays until its owner's handler answered it, waiting
// while that handler is gone (its plugin off or reloading) and across restarts; it is deleted only after the answer,
// so a crash in between tells it again: at least once, in order. A change is told only for the workspaces it still
// holds for when told (an archive's those not live again, a restore's those live): a handler away while a later change
// went unqueued is not told a state its workspace left.
// Each call runs in a scoped root of its own (its holds released at its end), cancelled with the run; the handler is
// looked up right before the call, nothing of the registry kept across it.
// A run cut off by crashes five times in a row waits for another handler of its owner (new code) in the process its
// chain was made in. The job's key joins a start to the owner's unsettled run; a change queued after that run's last
// read is found by its finish, which starts the next run on the same line.

import {
	type Context,
	type Ctx,
	eq,
	int,
	type JobHandle,
	json,
	type NativeWatchable,
	obj,
	type PiRoamPrincipal,
	PluginName,
	query,
	type Static,
	type StoreSelf,
	type TableItem,
	type Tx,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type ArchivedOf,
	WORKSPACE_CHANGE_MAX,
	WorkspaceChange,
	type WorkspaceChangeHandler,
} from "./contract.server.ts";
import { CHAINED, chainOnRestartLimit, passCrashGate, RetryState, retrying } from "./jobs.ts";
import { thingsPlugin } from "./plugin.ts";

/** The changes queued for an owner's handler, by `seq` (rising per owner, in commit order). */
export const WorkspaceChangeQueue = thingsPlugin.table("workspace-change-queue", {
	version: 1,
	columns: { owner: PluginName, seq: int(), change: json(WorkspaceChange, { version: 1 }) },
	key: ["owner", "seq"],
});

/** The owner whose queue a `pi.things.tell-workspace-changes` run drains. */
export const TellArgs = obj({ owner: PluginName, ...CHAINED });

/** What a `pi.things.tell-workspace-changes` run drains (see `TellArgs`). */
export type TellArgs = Static<typeof TellArgs>;

/** An owner's queue drained (see the file's head). */
export const TellChanges = thingsPlugin.job("tell-workspace-changes", {
	version: 1,
	args: TellArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** Thrown by a write's check when the handlers' owners changed since it queued its changes: the write is made again. */
export const OWNERS_CHANGED = new Error("things: the workspace changes' handlers changed during the write");

/** The handlers, as the things store reads them (`self.registry(WorkspaceChanges)`). */
export type HandlersRegistry = NativeWatchable<ReadonlyMap<string, TableItem<WorkspaceChangeHandler>>>;

/** What the telling needs of the store: the handlers, the workspaces' standing now, a scoped root, the incarnation. */
export type WorkspaceChangesStore = {
	readonly handlers: HandlersRegistry;
	/** Whether each of `workspaces` is archived now (`Things.archivedOf`: one removed is left out). */
	archivedOf(workspaces: readonly WorkspaceId[], ctx: Ctx<PiRoamPrincipal>): Promise<readonly ArchivedOf[]>;
	/** Runs `fn` under a scoped root of the server's host (its holds released at its end), cancelled with `context`. */
	root<T>(fn: (scoped: Ctx<PiRoamPrincipal>) => Promise<T>, context: Context): Promise<T>;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
};

/** Queues workspace changes in a transaction, told after its commit. */
export type WorkspaceTellings = {
	/**
	 * In `tx`: `changes`, which `tx` makes, queued for every handler contributed now and told after the commit; its
	 * check throws `OWNERS_CHANGED` when the handlers' owners differ at the commit.
	 */
	queueIn(tx: Tx, changes: readonly WorkspaceChange[]): Promise<void>;
};

/** Declares the things store's queue and its `pi.things.tell-workspace-changes` job on `self` (see the file's head). */
export function serveWorkspaceChanges(
	self: StoreSelf<PiRoamPrincipal>,
	store: WorkspaceChangesStore,
): WorkspaceTellings {
	const { handlers } = store;
	const queue = self.table(WorkspaceChangeQueue);
	const ofOwner = (owner: PluginName) => query(WorkspaceChangeQueue).where((q) => eq(q.owner, owner));
	const head = async (tx: Tx, owner: PluginName) => (await tx.page(queue, ofOwner(owner), 1)).items[0];
	const chain = chainOnRestartLimit(
		() => job,
		({ owner }: TellArgs) => owner,
		store.incarnation,
	);
	const job: JobHandle<TellArgs, unknown, unknown> = self.job(TellChanges, {
		run: async ({ owner, crashedIn }, ctx) => {
			await passCrashGate(
				crashedIn,
				async (gate) => {
					const crashed = handlers.value.get(owner)?.value;
					await until(handlers, (now) => now.get(owner)?.value !== crashed, gate);
				},
				ctx,
			);
			for (;;) {
				const next = await self.tx((tx) => head(tx, owner), ctx);
				if (next === undefined) return {};
				const { change } = next;
				await retrying(
					`things: telling ${owner} workspace ${change.top} was ${change.change}`,
					(once) => tellOnce(owner, change, store, once),
					ctx,
				);
				await self.tx((tx) => tx.delete(queue, { owner, seq: next.seq }), ctx);
			}
		},
		finish: async (outcome, tx) => {
			const { owner } = outcome.args;
			if (outcome.kind === "failed" && outcome.error.kind === "restart_limit") return chain(outcome, tx);
			// A change queued after the run's last read: the next run drains it.
			if ((await head(tx, owner)) !== undefined) tx.start(job, { owner }, { key: owner });
		},
	});
	return {
		queueIn: async (tx, changes) => {
			if (changes.length === 0) return;
			const queuedFor = handlers.value;
			tx.check(() => {
				if (!sameOwners(handlers.value, queuedFor)) throw OWNERS_CHANGED;
			});
			for (const { value } of queuedFor.values()) {
				const { owner } = value;
				const last = (
					await tx.page(
						queue,
						ofOwner(owner).orderBy((q) => q.seq, "desc"),
						1,
					)
				).items[0];
				let seq = last?.seq ?? 0;
				for (const change of changes)
					for (let at = 0; at < change.workspaces.length; at += WORKSPACE_CHANGE_MAX) {
						const workspaces = change.workspaces.slice(at, at + WORKSPACE_CHANGE_MAX);
						tx.put(queue, { owner, seq: ++seq, change: { ...change, workspaces } });
					}
				tx.start(job, { owner }, { key: owner });
			}
		},
	};
}

/**
 * One telling of `change` to `owner`'s handler: once one is contributed, the change narrowed to the workspaces it still
 * holds for (none left: nothing told), then the handler looked up right before it is called, in a scoped root of its
 * own (one gone meanwhile is waited for again).
 */
async function tellOnce(
	owner: PluginName,
	change: WorkspaceChange,
	store: WorkspaceChangesStore,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	for (;;) {
		await until(store.handlers, (table) => table.has(owner), ctx);
		const told = await stillHolding(change, store, ctx);
		if (told.workspaces.length === 0) return;
		const handler = store.handlers.value.get(owner)?.value;
		if (handler === undefined) continue;
		await store.root((scoped) => handler.changed(told, scoped), ctx);
		return;
	}
}

/**
 * `change` with only the workspaces it still holds for now: a removal's all of them (final); an archive's those not
 * live again (archived, or removed since); a restore's those live.
 */
async function stillHolding(
	change: WorkspaceChange,
	store: WorkspaceChangesStore,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<WorkspaceChange> {
	if (change.change === "removed") return change;
	const standing = await store.archivedOf(
		change.workspaces.map(({ workspace }) => workspace),
		ctx,
	);
	const archived = new Map(standing.map(({ workspace, archived }) => [workspace, archived]));
	const holds =
		change.change === "archived"
			? (workspace: WorkspaceId) => archived.get(workspace) !== false
			: (workspace: WorkspaceId) => archived.get(workspace) === false;
	const workspaces = change.workspaces.filter(({ workspace }) => holds(workspace));
	return workspaces.length === change.workspaces.length ? change : { ...change, workspaces };
}

/** Whether `a` and `b` hold handlers of the same owners (a reloaded handler of an owner is the same owner's). */
function sameOwners(
	a: ReadonlyMap<string, TableItem<WorkspaceChangeHandler>>,
	b: ReadonlyMap<string, TableItem<WorkspaceChangeHandler>>,
): boolean {
	if (a.size !== b.size) return false;
	for (const owner of a.keys()) if (!b.has(owner)) return false;
	return true;
}
