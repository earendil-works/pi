// The backup plugin on a session's worker: it turns the store's outbox on once the session is backed up, and uploads the
// store through the server (`SessionBackup`) to the owner's target while it is.
//
// The outbox: on once the session is backed up (`SessionBackup.enabled`: its own choice, else the default), so it
// records every commit for the upload. It is never turned off: when backup is turned off the session is only paused,
// the outbox keeping the commits it recorded, so turning backup on again uploads only those. Turning the outbox off would
// drop them, and the next upload would have to be a full copy. Turning it off for good is a separate action, later.
//
// The uploads: one `BackupUploader` for the chosen target while the session is backed up, stopped when backup is turned
// off (`paused`: `off`) or no target is chosen (`paused`: `no_target`), and made anew for another target (its bookmark
// is its own). Every commit of the store starts an upload within seconds (`onCommitted`), one of what a person sent or
// a finished answer within about 200 ms (the harness's commits, `isUrgentCommit`). As the worker stops, what is left
// goes once more. While nothing uploads (paused, or stopped), a long pause or a large outbox drops its pending commits
// (`pause.ts`); resuming then uploads a full copy.

import { BACKGROUND_CONTEXT, contribute, defineFacet, untilAborted } from "@earendil-works/p3/v1";
import { type Harness, NodeExecutionEnv, SessionHarness, WorkerRuntime } from "@earendil-works/p3/v1/worker";
import { ChunkedRemote } from "./chunked-remote.ts";
import { type BackupStatus, SessionBackup } from "./contract.ts";
import { PausedOutbox } from "./pause.ts";
import { BackupUploader, bookmarksOf } from "./uploader.ts";

export default defineFacet((host) => {
	contribute(host, "backup.outbox", (self) => {
		const runtime = self.registry(WorkerRuntime);
		const backup = self.get(SessionBackup, {});
		self.on(backup.enabled, async ({ value }, ctx) => {
			if (value) await runtime.value.store.setOutbox(true, ctx);
		});
	});

	contribute(host, "backup.uploads", (self) => {
		const runtime = self.registry(WorkerRuntime);
		const backup = self.get(SessionBackup, {});
		const harness = self.registry(SessionHarness);
		self.onLive(async (ctx) => {
			const { store, session, dir, host: worker } = runtime.value;
			const files = new NodeExecutionEnv({ cwd: dir });
			const pause = new PausedOutbox(store, files, dir);
			// A status the server misses is replaced by the next one. A stopped uploader uploads nothing more: paused.
			// With the target an uploader's status is for: `synced` with the current one catches the session up.
			const report = (status: BackupStatus, target?: string) => {
				if (status.state.kind === "stopped") void pause.paused(BACKGROUND_CONTEXT).catch(() => {});
				void backup
					.report({ status, ...(target === undefined ? {} : { target }) }, BACKGROUND_CONTEXT)
					.catch(() => {});
			};
			const remote = new ChunkedRemote(session, (fn, context) =>
				worker.root(async (inner) => fn(await inner.get(SessionBackup, {}), inner), context),
			);
			let running: { readonly target: string; readonly uploader: BackupUploader } | undefined;
			const stopRunning = async () => {
				const stopped = running;
				running = undefined;
				await stopped?.uploader.stop();
			};
			/** Starts, keeps or stops the uploader to match what the server says now. */
			const follow = async () => {
				const enabled = backup.enabled.value;
				const target = backup.target.value;
				if (!enabled || target === null) {
					const was = running;
					await stopRunning();
					if (!enabled && was !== undefined) report({ state: { kind: "paused", reason: "off" }, at: Date.now() });
					if (enabled) report({ state: { kind: "paused", reason: "no_target" }, at: Date.now() });
					// Backed up, or was (its outbox is on): paused. A session never backed up has nothing to drop.
					if (enabled || store.outbox !== undefined) await pause.paused(BACKGROUND_CONTEXT);
					return;
				}
				if (running?.target === target) return;
				await stopRunning();
				// Uploads run (or retry, offline): nothing pending is dropped.
				await pause.resumed(BACKGROUND_CONTEXT);
				const uploader = new BackupUploader({
					store,
					session,
					device: backup.device.value,
					remote,
					bookmarks: bookmarksOf(dir, target),
					files,
					report: (status) => report(status, target),
					describe: (copy, at, context) =>
						worker.root(async (inner) => {
							await (await inner.get(SessionBackup, {})).describe({ copy, at }, inner);
						}, context),
				});
				running = { target, uploader };
			};
			const stops: (() => unknown)[] = [];
			let observation: { detach(): void } | undefined;
			try {
				const unsubscribe = store.onCommitted(
					() => {
						running?.uploader.committed(false);
						pause.committed(BACKGROUND_CONTEXT);
					},
					() => {},
				);
				stops.push(unsubscribe);
				for (const watchable of [backup.enabled, backup.target]) {
					const watch = await watchable.watch(ctx);
					stops.push(() => watch.stop());
					watch.start(async () => follow());
				}
				const harnesses = await harness.watch(ctx);
				stops.push(() => harnesses.stop());
				harnesses.start(async (call) => {
					if (call.kind !== "value") return;
					observation?.detach();
					observation =
						call.value === undefined ? undefined : followUrgent(call.value.durable, () => running?.uploader);
				});
				await follow();
				await untilAborted(ctx);
			} finally {
				observation?.detach();
				for (const stop of stops) await stop();
				// The worker is stopping: what is left goes now. A failure keeps it in the outbox for the next start.
				const last = running;
				running = undefined;
				await last?.uploader.close().catch(() => {});
			}
		});
	});
});

/**
 * Tells the uploader `uploader()` gives (none while backup waits) of every urgent commit `durable` publishes; the
 * observation, to detach.
 */
export function followUrgent(
	durable: Pick<Harness, "observeCommits">,
	uploader: () => Pick<BackupUploader, "committed"> | undefined,
): { detach(): void } {
	return durable.observeCommits({
		advance: (publication: CommitPublication) => {
			if (isUrgentCommit(publication)) uploader()?.committed(true);
		},
		end: () => {},
	});
}

/** One commit of the session's Durable, as its harness publishes it. */
type CommitPublication = Parameters<Parameters<Harness["observeCommits"]>[0]["advance"]>[0];

/** Entries that should leave the machine soon: what a person sent and an answer. */
const URGENT_ENTRIES: ReadonlySet<string> = new Set(["pi.user", "pi.assistant"]);

/**
 * Whether a session commit should be uploaded soon (about 200 ms) rather than with the next ordinary flush (5 s): what
 * the user sent, a finished answer, a settled submission. A worker that may be stopped any time then loses at most the
 * last moments of a turn, never a whole exchange. p2's rule (`apps/p2/plugins/backup/worker.ts`) without p2's own
 * input entry.
 */
export function isUrgentCommit(publication: CommitPublication): boolean {
	return publication.changes.some(
		(change) =>
			(change.type === "entry" && URGENT_ENTRIES.has(change.value.kind)) ||
			(change.type === "submission" && (change.value.status === "done" || change.value.status === "unanswered")),
	);
}
