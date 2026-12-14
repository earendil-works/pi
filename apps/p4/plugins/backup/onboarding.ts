// Restoring a new Pi from a backup, the onboarding's "Restore from a backup": the owner chooses a target (a folder) and
// whose backup in it, and this Pi becomes that one. Offered at the very start of a Pi's first use, and done only on a new
// Pi (`isNew`: no session anywhere, archived ones too), since a restore replaces the Pi whole. The session is the
// workspace kind people make (the sessions plugin's `SessionWorkspace`): a project with no session in it isn't seen.
// The server cannot replace its own open stores: the restore writes the Pi into the data directory's staging folder
// (`stagedDir`), marks it complete (`completeStaged`), and restarts the server (`ServerRuntime.restart`), which takes the
// staged data before it opens anything. A restore cut off leaves no mark: its staged data is dropped at the next start,
// and the Pi stays the new one it was. One restore at a time, and none once one is staged: the staging folder is one.
// Only a supervised server restores (`p4 start`): a foreground one (`p4 server`) would only stop at the restart.
//
// Nothing runs during a restore (target §19): the restore puts the Pi in a restore first (`Things.beginRestore`, on the
// things store's line), so from then on the things layer takes no change, and only then checks the Pi is new: a session
// made before it is seen, none can be made after it. The Pi stays so until the restart (the store the check read is the
// one replaced), or until the restore fails or is cancelled (`cancelRestore`), which drops what it staged and ends it
// (`Things.endRestore`). How it stands is `restoring` (pulling with how far it is, staged, failed with why).

import { rm } from "node:fs/promises";
import {
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type FacetHost,
	invalid,
	type MessageData,
	method,
	obj,
	type P4Principal,
	type Problem,
	type Reference,
	str,
	type TableItem,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	completeStaged,
	NodeExecutionEnv,
	type RestoreId,
	ServerRuntime,
	stagedDir,
	Things,
} from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BackupKind, PiBackup, RestoreProgress, TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";
import { backupsAt, type Pulled, RestoreRefused, restorePi } from "./restore.ts";
import { BackupTargets, type BackupTargetType, type OpenTarget } from "./targets.ts";
import { openOwnersTarget } from "./uploads.ts";

/** The onboarding's restore, for the backup thing's members (`server.ts`). */
export const Onboarding = backupPlugin.local("onboarding", {
	// 3: `restoring` and `cancelRestore`.
	version: 3,
	params: {},
	members: {
		/** Whether this Pi is new: no session anywhere (see `used`). */
		isNew: method(obj({}), bool()),
		/** The Pis' backups in the target `choice`, newest first (`backupsAt`). */
		backupsIn: method(TargetChoice, arr(PiBackup)),
		/** How the restore stands (see the file's head). */
		restoring: RestoreProgress,
		/** Restores device `device`'s Pi from the target `target` into this new Pi, then restarts (see the file's head). */
		restore: method(obj({ target: TargetChoice, device: str() })),
		/** Cancels the restore still pulling; refused once it is staged; none under way: nothing. */
		cancelRestore: method(obj({})),
	},
});

/** How long after the restore's answer the server restarts. */
const RESTART_AFTER_MS = 200;

/** No restore under way. */
const IDLE: RestoreProgress = { kind: "idle" };

/** A restore under way: its own cancel, and whether it is staged (no cancel then: the restart follows). */
type Running = { readonly cancel: AbortController; staged: boolean };

/** Serves `Onboarding` on `host`. */
export function serveOnboarding(host: FacetHost<P4Principal>): void {
	host.serve(Onboarding, (_params, self) => {
		const things = self.get(Things, {});
		const targets = self.registry(BackupTargets);
		const runtime = self.registry(ServerRuntime);
		const progress = self.writable<RestoreProgress>(IDLE);
		// Set by the restore that starts; cleared only when it fails: what a success staged is taken at the restart.
		let running: Running | undefined;
		return {
			isNew: async (_args, ctx) => !(await used(things, ctx)),
			backupsIn: (choice, ctx) => withTarget(choice, targets.value, (target) => backupsAt(target.remote, ctx), ctx),
			restoring: self.derive([progress], ([now]) => now),
			restore: async ({ target, device }, ctx) => {
				// The restore ends in a restart: without a supervisor the server would only stop, and the page wait for a
				// Pi that never comes back. Refused before anything is staged.
				if (!runtime.value.supervised) {
					throw invalid("args", "backup: no supervisor would start the server again", {
						message: messages.message("notSupervised"),
					});
				}
				if (running !== undefined) {
					throw invalid("args", "backup: a restore is under way or done", {
						message: messages.message("restoring"),
					});
				}
				const own: Running = { cancel: new AbortController(), staged: false };
				running = own;
				let gate: RestoreId | undefined;
				try {
					// The Pi takes no change from here: a session made before is seen by the check below, none after.
					gate = (await things.beginRestore({ kind: BackupKind.name }, ctx)).restore;
					if (await used(things, ctx)) {
						throw invalid("args", "backup: this Pi is not new", { message: messages.message("notNewPi") });
					}
					progress.set({ kind: "pulling", done: 0, total: 0 });
					const pulled: Pulled = (done, total) => progress.set({ kind: "pulling", done, total });
					const restoring = withAbortSignal(own.cancel.signal, ctx);
					await restoreStaged(target, device, targets.value, runtime.value.dataDir, restoring, pulled);
				} catch (error) {
					// What it staged goes, and the Pi takes changes again: it is the new Pi it was.
					await rm(stagedDir(runtime.value.dataDir), { recursive: true, force: true });
					if (gate !== undefined) await things.endRestore({ restore: gate }, BACKGROUND_CONTEXT);
					running = undefined;
					const cancelled = own.cancel.signal.aborted;
					progress.set({ kind: "failed", problem: cancelled ? CANCELLED : problemOf(error) });
					if (cancelled)
						throw invalid("args", "backup: the restore was cancelled", { message: CANCELLED.message });
					throw error;
				}
				own.staged = true;
				progress.set({ kind: "staged" });
				// After the answer: the owner's page hears the restore went through, then the server restarts into it.
				setTimeout(() => runtime.value.restart(), RESTART_AFTER_MS);
				return null;
			},
			cancelRestore: async () => {
				if (running?.staged === true) {
					throw invalid("args", "backup: the restore is staged: the server restarts into it", {
						message: messages.message("restoreStaged"),
					});
				}
				running?.cancel.abort();
				return null;
			},
		};
	});
}

/** A cancelled restore's problem. */
const CANCELLED: Problem = { message: messages.message("restoreCancelled"), details: "" };

/** The problem a failed restore is: the plugin's own refusal (its message), else "the restore failed" with its words. */
function problemOf(error: unknown): Problem {
	// The plugin's and the targets' refusals carry their message as `details.message` (`invalid`, `openOwnersTarget`).
	const own = (error as { readonly details?: { readonly message?: MessageData } } | null)?.details?.message;
	if (own?.namespace === messages.namespace) return { message: own, details: "" };
	return {
		message: messages.message("restoreFailed"),
		details: error instanceof Error ? error.message : String(error),
	};
}

/** Whether the Pi is used: it has a session anywhere, live or archived (one indexed read). */
function used(things: Reference<typeof Things>, context: Context): Promise<boolean> {
	return things.hasWorkspaceOfKind({ kind: SessionWorkspace.name }, context);
}

/**
 * Restores device `device`'s Pi from the target `choice` into the staging folder of data directory `dataDir`, emptied
 * first (what a restore cut off left there), and marks it complete; `pulled` hears how far it is. Refused when the target holds no backup of that
 * device, or (`UNREACHABLE`, `INVALID_TARGET`) when it does not open.
 */
async function restoreStaged(
	choice: TargetChoice,
	device: string,
	targets: ReadonlyMap<string, TableItem<BackupTargetType>>,
	dataDir: string,
	context: Context,
	pulled: Pulled,
): Promise<void> {
	const staged = stagedDir(dataDir);
	await rm(staged, { recursive: true, force: true });
	await withTarget(
		choice,
		targets,
		async (target) => {
			try {
				await restorePi(staged, target.remote, new NodeExecutionEnv({ cwd: dataDir }), context, device, pulled);
			} catch (error) {
				if (!(error instanceof RestoreRefused)) throw error;
				throw invalid("args", `backup: ${error.message}`, { message: messages.message("noBackupThere", device) });
			}
		},
		context,
	);
	await completeStaged(dataDir);
}

/** Runs `use` with the target `choice` open, closed after; refused with why when it does not open. */
async function withTarget<T>(
	choice: TargetChoice,
	targets: ReadonlyMap<string, TableItem<BackupTargetType>>,
	use: (target: OpenTarget) => Promise<T>,
	context: Context,
): Promise<T> {
	const target = await openOwnersTarget(choice, targets, context);
	try {
		return await use(target);
	} finally {
		await target.close(context);
	}
}
