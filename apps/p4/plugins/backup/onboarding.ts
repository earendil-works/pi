// Restoring a new Pi from a backup, the onboarding's "Restore from a backup": the owner chooses a target (a folder) and
// whose backup in it, and this Pi becomes that one. Offered at the very start of a Pi's first use, and done only on a new
// Pi (`isNew`: no session anywhere, archived ones too), since a restore replaces the Pi whole. The session is the
// workspace kind people make (the sessions plugin's `SessionWorkspace`): a project with no session in it isn't seen.
// The server cannot replace its own open stores: the restore writes the Pi into the data directory's staging folder
// (`stagedDir`), marks it complete (`completeStaged`), and restarts the server (`ServerRuntime.restart`), which takes the
// staged data before it opens anything. A restore cut off leaves no mark: its staged data is dropped at the next start,
// and the Pi stays the new one it was. One restore at a time, and none once one is staged: the staging folder is one.
// Only a supervised server restores (`p4 start`): a foreground one (`p4 server`) would only stop at the restart.
// What the new Pi's first start set up before the restore is read and sealed first, staged with it, and applied on top
// of the restored Pi after the restart (`carry-over.ts`).

import { rm } from "node:fs/promises";
import {
	arr,
	bool,
	type Context,
	type Ctx,
	type FacetHost,
	invalid,
	method,
	obj,
	type P4Principal,
	type Reference,
	str,
	type TableItem,
} from "@earendil-works/p4/v1";
import { completeStaged, NodeExecutionEnv, ServerRuntime, stagedDir, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { exportCarryOver, stageCarryOver } from "./carry-over.ts";
import { type RestoreCarryOver, RestoreCarryOvers } from "./contract.server.ts";
import { PiBackup, TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";
import { backupsAt, RestoreRefused, restorePi } from "./restore.ts";
import { BackupTargets, type BackupTargetType, type OpenTarget } from "./targets.ts";
import { openOwnersTarget } from "./uploads.ts";

/** The onboarding's restore, for the backup thing's members (`server.ts`). */
export const Onboarding = backupPlugin.local("onboarding", {
	version: 2,
	params: {},
	members: {
		/** Whether this Pi is new: no session anywhere (see `used`). */
		isNew: method(obj({}), bool()),
		/** The Pis' backups in the target `choice`, newest first (`backupsAt`). */
		backupsIn: method(TargetChoice, arr(PiBackup)),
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
		const carryOvers = self.registry(RestoreCarryOvers);
		// Set by the restore that starts; cleared only when it fails: what a success staged is taken at the restart.
		let restoring = false;
		return {
			isNew: async (_args, ctx) => !(await used(things, ctx)),
			backupsIn: (choice, ctx) => withTarget(choice, targets.value, (target) => backupsAt(target.remote, ctx), ctx),
			restore: async ({ target, device }, ctx) => {
				// The restore ends in a restart: without a supervisor the server would only stop, and the page wait for a
				// Pi that never comes back. Refused before anything is staged.
				if (!runtime.value.supervised) {
					throw invalid("args", "backup: no supervisor would start the server again", {
						message: messages.message("notSupervised"),
					});
				}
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
					const staging = { targets: targets.value, carryOvers: carryOvers.value };
					await restoreStaged(target, device, staging, runtime.value.dataDir, ctx);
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

/** Whether the Pi is used: it has a session anywhere, live or archived (one indexed read). */
function used(things: Reference<typeof Things>, context: Context): Promise<boolean> {
	return things.hasWorkspaceOfKind({ kind: SessionWorkspace.name }, context);
}

/** What a restore stages with: the target types and the carry-overs. */
type Staging = {
	readonly targets: ReadonlyMap<string, TableItem<BackupTargetType>>;
	readonly carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>;
};

/**
 * Exports the carry-overs' records, then restores device `device`'s Pi from the target `choice` into the staging folder
 * of data directory `dataDir`, emptied first (what a restore cut off left there), writes the records beside it, and
 * marks it complete. Refused
 * when the target holds no backup of that device, or (`UNREACHABLE`, `INVALID_TARGET`) when it does not open; a
 * carry-over that fails to export refuses it too, nothing marked.
 */
async function restoreStaged(
	choice: TargetChoice,
	device: string,
	{ targets, carryOvers }: Staging,
	dataDir: string,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	// What the new Pi set up, read and sealed first: a carry-over that fails refuses the restore before any pull.
	const carried = await exportCarryOver(carryOvers, ctx);
	const staged = stagedDir(dataDir);
	await rm(staged, { recursive: true, force: true });
	await withTarget(
		choice,
		targets,
		async (target) => {
			try {
				await restorePi(staged, target.remote, new NodeExecutionEnv({ cwd: dataDir }), ctx, device);
			} catch (error) {
				if (!(error instanceof RestoreRefused)) throw error;
				throw invalid("args", `backup: ${error.message}`, { message: messages.message("noBackupThere", device) });
			}
		},
		ctx,
	);
	await stageCarryOver(staged, carried);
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
