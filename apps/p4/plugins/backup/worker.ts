// The backup plugin on a session's worker: it turns the store's outbox on once the session is backed up, and uploads
// the store through the server (`SessionBackup`) to the owner's target while it is.
//
// The outbox: on once the Pi is backed up (`SessionBackup.enabled`), so it records every commit for the upload. It is
// never turned off: when backup is turned off the session is only paused, the outbox keeping the commits it recorded,
// so turning backup on again uploads only those. Turning the outbox off would drop them, and the next upload would have
// to be a full copy. Nothing turns it off for good: a paused outbox is dropped after 30 days instead (`pause.ts`).
//
// The uploads (`StoreUploads`, as the server's own store's): one `BackupUploader` for the chosen target while the
// session is backed up, paused when backup is turned off or no target is chosen. Every commit of the store starts an
// upload within seconds (`onCommitted`), one of what a person sent or a finished answer within about 200 ms (the
// harness's commits, `isUrgentCommit`). As the worker stops, what is left goes once more. While nothing uploads
// (paused, or stopped), a pause past 30 days drops its pending commits (`pause.ts`); resuming then uploads a full copy.
// An upload in flight and a state report on its way to the server keep the worker alive (`WorkerBusy`).

import { BACKGROUND_CONTEXT, contribute, defineFacet } from "@earendil-works/p4/v1";
import { INPUT_ENTRY } from "@earendil-works/p4/v1/harness";
import {
	FileSyncStateStore,
	FlushScheduler,
	type Harness,
	NodeExecutionEnv,
	uploadSession,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import { SessionHarness } from "@earendil-works/p4/v1/worker/harness";
import { ChunkedRemote } from "./chunked-remote.ts";
import { SessionBackup } from "./contract.ts";
import { backupPlugin } from "./plugin.ts";
import { StoreUploads } from "./store-uploads.ts";
import { BackupUploader } from "./uploader.ts";

export default defineFacet((host) => {
	contribute(host, backupPlugin.id("outbox"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const backup = self.get(SessionBackup, {});
		self.on(backup.enabled, async ({ value }, ctx) => {
			if (value) await runtime.value.store.setOutbox(true, ctx);
		});
	});

	contribute(host, backupPlugin.id("uploads"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const backup = self.get(SessionBackup, {});
		const harness = self.registry(SessionHarness);
		// An upload in flight keeps the worker alive: stopped in the middle, its link to the server closes and the slot
		// is lost (its commits stay in the outbox until the worker runs again, maybe never for a session nobody opens).
		const uploading = self.writable(false);
		// A report on its way keeps it alive too: the last one (`synced`) ends the upload, and a worker stopping idle
		// before the server stored it ended the call, so the session never showed synced (ERNDL-1412).
		const reporting = self.writable(0);
		self.contribute(
			WorkerBusy,
			self.derive([uploading, reporting], ([now, reports]) => (now ? 1 : 0) + reports),
		);
		self.onLive(async (ctx) => {
			const { store, session, dir, host: worker } = runtime.value;
			const remote = new ChunkedRemote(session, (fn, context) =>
				worker.root(async (inner) => fn(await inner.get(SessionBackup, {}), inner), context),
			);
			const files = new NodeExecutionEnv({ cwd: dir });
			const uploads = new StoreUploads({
				store,
				dir,
				files,
				on: () => backup.enabled.value,
				target: () => backup.target.value ?? undefined,
				uploader: (bookmarks, report) =>
					new BackupUploader({
						sync: { uploadSession, FlushScheduler, FileSyncStateStore },
						store,
						name: session,
						device: backup.device.value,
						remote,
						bookmarks,
						files,
						report,
						describe: (copy, at, context) =>
							worker.root(async (inner) => {
								await (await inner.get(SessionBackup, {})).describe({ copy, at }, inner);
							}, context),
					}),
				// A status the server misses is replaced by the next one. With the target an uploader's status is for:
				// `synced` with the current one catches the session up.
				report: (status, target) => {
					uploading.set(status.state.kind === "uploading");
					const call = backup
						.report({ status, ...(target === undefined ? {} : { target }) }, BACKGROUND_CONTEXT)
						.catch(() => {});
					// Once this attempt ended (the worker stopping, a reload) its count went with its contribution.
					const counted = () => ctx.abortSignal?.aborted !== true;
					if (!counted()) return;
					reporting.set(reporting.value + 1);
					void call.then(() => {
						if (counted()) reporting.set(reporting.value - 1);
					});
				},
			});
			let observation: { detach(): void } | undefined;
			/** Follows the urgent commits of the harness open now, if any (the one before detached). */
			const attach = () => {
				observation?.detach();
				const open = harness.value;
				observation = open === undefined ? undefined : followUrgent(open.durable, () => uploads.uploader);
			};
			const harnesses = await harness.watch(ctx);
			try {
				// The watch calls back on changes only: a harness already open is attached here.
				harnesses.start(async () => attach());
				attach();
				await uploads.run([backup.enabled, backup.target], ctx);
			} finally {
				observation?.detach();
				await harnesses.stop();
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

/**
 * Entries that should leave the machine soon: an input (`INPUT_ENTRY`: what a person sent, a subagent's report;
 * `pi.user`: Durable's own continuation) and an answer (`pi.assistant`).
 */
const URGENT_ENTRIES: ReadonlySet<string> = new Set([INPUT_ENTRY, "pi.user", "pi.assistant"]);

/**
 * Whether a session commit should be uploaded soon (about 200 ms) rather than with the next ordinary flush (5 s): what
 * the user sent, a finished answer, a settled submission. A worker that may be stopped any time then loses at most the
 * last moments of a turn, never a whole exchange. p2's rule (`apps/p2/plugins/backup/worker.ts`).
 */
export function isUrgentCommit(publication: CommitPublication): boolean {
	return publication.changes.some(
		(change) =>
			(change.type === "entry" && URGENT_ENTRIES.has(change.value.kind)) ||
			(change.type === "submission" && (change.value.status === "done" || change.value.status === "unanswered")),
	);
}
