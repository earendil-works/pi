// Restoring a new Pi from a backup, the onboarding's "Restore from a backup": the owner chooses a target (a folder) and
// whose backup in it, and this Pi becomes that one. Offered at the very start of a Pi's first use, and done only on a new
// Pi (`isNew`: no session anywhere, archived ones too, and no plain workspace), since a restore replaces the Pi whole.
// The workspace kinds `/v1` promises are those two: a Coding or a project with no session in it isn't seen.
// The server cannot replace its own open stores: the restore writes the Pi into the data directory's staging folder
// (`stagedDir`), marks it complete (`completeStaged`), and restarts the server (`ServerRuntime.restart`), which takes the
// staged data before it opens anything. A restore cut off leaves no mark: its staged data is dropped at the next start,
// and the Pi stays the new one it was. One restore at a time, and none once one is staged: the staging folder is one.

import { rm } from "node:fs/promises";
import {
	arr,
	bool,
	type Context,
	type FacetHost,
	invalid,
	method,
	obj,
	type P4Principal,
	Plain,
	type Reference,
	SessionWorkspace,
	str,
	type TableItem,
} from "@earendil-works/p4/v1";
import { completeStaged, NodeExecutionEnv, ServerRuntime, stagedDir, Things } from "@earendil-works/p4/v1/server";
import { TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";
import { backupsAt, RestoreRefused, restorePi } from "./restore.ts";
import { BackupTargets, type BackupTargetType, type OpenTarget } from "./targets.ts";
import { openOwnersTarget } from "./uploads.ts";

/** The onboarding's restore, for the backup thing's members (`server.ts`). */
export const Onboarding = backupPlugin.local("onboarding", {
	version: 1,
	params: {},
	members: {
		/** Whether this Pi is new: no session anywhere and no plain workspace (see `USED_BY`). */
		isNew: method(obj({}), bool()),
		/** The Pis' backups in the target `choice`, by device. */
		backupsIn: method(TargetChoice, arr(str())),
		/** Restores device `device`'s Pi from the target `target` into this new Pi, then restarts (see the file's head). */
		restore: method(obj({ target: TargetChoice, device: str() })),
	},
});

/** How long after the restore's answer the server restarts. */
const RESTART_AFTER_MS = 200;

/** Serves `Onboarding` on `host`. */
export function serveOnboarding(host: FacetHost<P4Principal>): void {
	host.serve(Onboarding, (_params, self) => {
		const things = self.get(Things, {});
		const targets = self.registry(BackupTargets);
		const runtime = self.registry(ServerRuntime);
		// Set by the restore that starts; cleared only when it fails: what a success staged is taken at the restart.
		let restoring = false;
		return {
			isNew: async (_args, ctx) => !(await used(things, ctx)),
			backupsIn: (choice, ctx) => withTarget(choice, targets.value, (target) => backupsAt(target.remote, ctx), ctx),
			restore: async ({ target, device }, ctx) => {
				if (restoring) {
					throw invalid("args", "backup: a restore is under way or done", {
						message: messages.message("restoring"),
					});
				}
				restoring = true;
				try {
					if (await used(things, ctx)) {
						throw invalid("args", "backup: this Pi is not new", { message: messages.message("notNewPi") });
					}
					await restoreStaged(target, device, targets.value, runtime.value.dataDir, ctx);
				} catch (error) {
					restoring = false;
					throw error;
				}
				// After the answer: the owner's page hears the restore went through, then the server restarts into it.
				setTimeout(() => runtime.value.restart(), RESTART_AFTER_MS);
				return null;
			},
		};
	});
}

/** The workspace kinds one workspace of which makes a Pi used: a session (anywhere), a plain workspace. */
const USED_BY = [SessionWorkspace, Plain] as const;

/** Whether the Pi has a workspace of a kind in `USED_BY`, live or archived (one indexed read per kind). */
async function used(things: Reference<typeof Things>, context: Context): Promise<boolean> {
	for (const Kind of USED_BY) if (await things.hasWorkspaceOfKind({ kind: Kind.name }, context)) return true;
	return false;
}

/**
 * Restores device `device`'s Pi from the target `choice` into the staging folder of data directory `dataDir`, emptied
 * first (what a restore cut off left there), and marks it complete. Refused when the target holds no backup of that
 * device, or (`UNREACHABLE`, `INVALID_TARGET`) when it does not open.
 */
async function restoreStaged(
	choice: TargetChoice,
	device: string,
	targets: ReadonlyMap<string, TableItem<BackupTargetType>>,
	dataDir: string,
	context: Context,
): Promise<void> {
	const staged = stagedDir(dataDir);
	await rm(staged, { recursive: true, force: true });
	await withTarget(
		choice,
		targets,
		async (target) => {
			try {
				await restorePi(staged, target.remote, new NodeExecutionEnv({ cwd: dataDir }), context, device);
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
