// Telling the plugins what commits did to workspaces (`WorkspaceChanges`, target §8 "Telling plugins"): a queue per
// handler's owner, filled in the commit that archives, restores or clears workspaces, and drained by a persisted job of
// the things store keyed by the owner (`pi.things.workspace-changes`), one change at a time in commit order.
// A change is queued only for the owners contributing a handler at its commit; one queued stays until its owner's
// handler answered it, waiting while that handler is gone (its plugin off or reloading) and across restarts. The head
// is deleted only after the handler answered, so a crash in between tells it again: at least once, in order.
// A run cut off by crashes five times in a row waits for another handler of its owner (new code) in the process its
// chain was made in. The job's key joins a start to the owner's unsettled run; a change queued after that run's last
// read is found by its finish, which starts the next run on the same line.

import {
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
} from "@earendil-works/pi-roam/v1";
import { WORKSPACE_CHANGE_MAX, WorkspaceChange, type WorkspaceChangeHandler } from "./contract.server.ts";
import { CHAINED, passCrashGate, RetryState, retrying } from "./jobs.ts";
import { thingsPlugin } from "./plugin.ts";

/** The changes queued for an owner's handler, by `seq` (rising per owner, in commit order). */
export const WorkspaceChangeQueue = thingsPlugin.table("workspace-change-queue", {
	version: 1,
	columns: { owner: PluginName, seq: int(), change: json(WorkspaceChange, { version: 1 }) },
	key: ["owner", "seq"],
});

/** The owner whose queue a `pi.things.workspace-changes` run drains. */
export const TellArgs = obj({ owner: PluginName, ...CHAINED });

/** What a `pi.things.workspace-changes` run drains (see `TellArgs`). */
export type TellArgs = Static<typeof TellArgs>;

/** An owner's queue drained (see the file's head). */
export const TellChanges = thingsPlugin.job("workspace-changes", {
	version: 1,
	args: TellArgs,
	result: obj({}),
	state: RetryState,
	persist: { resume: "rerun" },
});

/** The handlers, as the things store reads them (`self.registry(WorkspaceChanges)`). */
export type HandlersRegistry = NativeWatchable<ReadonlyMap<string, TableItem<WorkspaceChangeHandler>>>;

/** What the telling needs of the store: the contributed handlers and the process's incarnation. */
export type WorkspaceChangesStore = {
	readonly handlers: HandlersRegistry;
	/** The incarnation of this process (the store's own context's, `incarnationOf`). */
	incarnation(): string;
};

/** Queues workspace changes in a transaction, told after its commit. */
export type WorkspaceTellings = {
	/** In `tx`: `changes`, which `tx` makes, queued for every handler contributed now and told after the commit. */
	queueIn(tx: Tx, changes: readonly WorkspaceChange[]): Promise<void>;
};

/** Declares the things store's queue and its `pi.things.workspace-changes` job on `self` (see the file's head). */
export function serveWorkspaceChanges(
	self: StoreSelf<PiRoamPrincipal>,
	store: WorkspaceChangesStore,
): WorkspaceTellings {
	const { handlers } = store;
	const queue = self.table(WorkspaceChangeQueue);
	const ofOwner = (owner: PluginName) => query(WorkspaceChangeQueue).where((q) => eq(q.owner, owner));
	const head = async (tx: Tx, owner: PluginName) => (await tx.page(queue, ofOwner(owner), 1)).items[0];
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
					async (once) => {
						// Looked up as it is called: a reloaded handler answers on its new code; none waits for one.
						const now = await until(handlers, (table) => table.has(owner), once);
						await now.get(owner)!.value.changed(change, once);
					},
					ctx,
				);
				await self.tx((tx) => tx.delete(queue, { owner, seq: next.seq }), ctx);
			}
		},
		finish: async (outcome, tx) => {
			const { owner } = outcome.args;
			if (outcome.kind === "failed" && outcome.error.kind === "restart_limit") {
				tx.start(job, { owner, crashedIn: store.incarnation() }, { key: owner });
				return;
			}
			// A change queued after the run's last read: the next run drains it.
			if ((await head(tx, owner)) !== undefined) tx.start(job, { owner }, { key: owner });
		},
	});
	return {
		queueIn: async (tx, changes) => {
			if (changes.length === 0 || handlers.value.size === 0) return;
			for (const { value } of handlers.value.values()) {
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
