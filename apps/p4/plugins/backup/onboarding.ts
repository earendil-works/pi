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
// Nothing runs during a restore (target §20, "The backup restores only a new Pi"): the restore puts the Pi in a restore
// first (`Things.beginRestore`, on the things store's line), so from then on the things layer takes no change, and only
// then checks the Pi is new: a session made before it is seen, none can be made after it. The restore runs on its own
// lifetime, not the caller's: references of its own from the host's root, under no caller's cancellation, with the
// host and the data directory read before it begins, so a page going away stops waiting, never the restore. Its Cancel
// (`cancelRestore`), a reload of the plugin, or the process ending stop it before it is staged; its mark is written in
// a committing phase no stop reaches; a reload's stop is told to the restore's caller (`restoreReloaded`). A restore
// failed or stopped before its mark drops what it staged and ends the gate (`Things.endRestore`) on every path,
// whatever the removal did; one that failed while or after its mark was written takes the mark off first (durably,
// `unmarkStaged`), and if that fails is stuck: the Pi stays held, as its next start may take the staged Pi, and why is
// kept with the things layer's gate (`Things.markRestoreStuck`), so this plugin's code shows it whenever it runs, one a
// reload ran since included. A refused begin is only its own refusal and touches nothing. How it stands is
// `restoring` (pulling with how far it is, staged, failed with why, stuck); a reload ends the object, which then hears
// nothing more of a restore it started, but for its being stuck.
//
// What the new Pi's first start set up before the restore is read and sealed first, once the Pi is held and known new
// and before anything is pulled, staged with the pulled Pi, and applied on top of the restored Pi after the restart
// (`carry-over.ts`). As the last step before the mark, the recovery key typed on the restore card is checked against
// the pulled Pi's primary vault and its values and written beside the data directory, the decision staged with it
// (`stageKey`, the secrets plugin's): its logins are kept; one that does not open them refuses the restore, nothing
// staged; without one the logins are dropped after the restart. A
// restore that fails before its mark removes the key file it wrote with what it staged; a stuck one keeps it, as its
// next start may take the staged Pi.

import { rm } from "node:fs/promises";
import {
	arr,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type Ctx,
	type FacetHost,
	invalid,
	method,
	obj,
	opt,
	type P4Principal,
	PluginError,
	type Problem,
	type Reference,
	reportError,
	str,
	type TableItem,
	type ThingId,
	untilAborted,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	completeStaged,
	NodeExecutionEnv,
	type RestoreId,
	ServerRuntime,
	stagedDir,
	Things,
	unmarkStaged,
} from "@earendil-works/p4/v1/server";
import { Secrets, secretError } from "@earendil-works/p4/v1/server/secrets";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { exportCarryOver, refreshCarryOver, stageCarryOver } from "./carry-over.ts";
import { RestoreCarryOvers } from "./contract.server.ts";
import { BackupKind, PiBackup, RestoreProgress, TargetChoice } from "./contract.ts";
import { messages, ownMessage } from "./messages.ts";
import type { CarryOverFile } from "./own.server.ts";
import { backupPlugin } from "./plugin.ts";
import { backupsAt, type Pulled, RestoreRefused, restorePi } from "./restore.ts";
import { BackupTargets, type BackupTargetType, type OpenTarget } from "./targets.ts";
import { openOwnersTarget } from "./uploads.ts";

/** The onboarding's restore, for the backup thing's members (`server.ts`). */
export const Onboarding = backupPlugin.local("onboarding", {
	// 3: `restoring` and `cancelRestore`. 4: `restore`'s `key`.
	version: 4,
	params: {},
	members: {
		/** Whether this Pi is new: no session anywhere (see `used`). */
		isNew: method(obj({}), bool()),
		/** The Pis' backups in the target `choice`, newest first (`backupsAt`). */
		backupsIn: method(TargetChoice, arr(PiBackup)),
		/** How the restore stands (see the file's head). */
		restoring: RestoreProgress,
		/**
		 * Restores device `device`'s Pi from the target `target` into this new Pi, with the old Pi's recovery key `key`
		 * when given, then restarts (see the file's head).
		 */
		restore: method(obj({ target: TargetChoice, device: str(), key: opt(str({ max: 200 })) })),
		/** Cancels the restore still pulling; refused once it is staged; none under way: nothing. */
		cancelRestore: method(obj({})),
	},
});

/** How long after the restore's answer the server restarts. */
const RESTART_AFTER_MS = 200;

/** No restore under way. */
const IDLE: RestoreProgress = { kind: "idle" };

/**
 * A restore under way: its own cancel and why it was stopped (`stop`: its Cancel, or a reload of the plugin), and its
 * phase: pulling (a stop ends it), committing (its mark being written: no stop then, it would race the mark) or staged
 * (the restart follows).
 */
type Running = {
	readonly cancel: AbortController;
	stop: "cancel" | "reload" | undefined;
	phase: "pulling" | "committing" | "staged";
};

/** Serves `Onboarding` on `host`. */
export function serveOnboarding(host: FacetHost<P4Principal>): void {
	host.serve(Onboarding, (_params, self) => {
		const things = self.get(Things, {});
		const targets = self.registry(BackupTargets);
		const runtime = self.registry(ServerRuntime);
		const carryOvers = self.registry(RestoreCarryOvers);
		const progress = self.writable<RestoreProgress>(IDLE);
		// Set by the restore that starts; cleared when it fails or is cancelled: what a success staged is taken at the
		// restart.
		let running: Running | undefined;
		// Once the object's life ends (a reload) its state takes no more news: a restore it started tells nobody.
		let closed = false;
		const tell = (now: RestoreProgress) => {
			if (!closed) progress.set(now);
		};
		// A reload of the plugin stops its restore still pulling, at the reload's start (the object's live context ends
		// before its calls drain), so the restore's caller hears why (`restoreReloaded`). The new code knows nothing of
		// it: it starts idle and may restore again once the stopped one let go of the Pi. One committing or staged goes
		// on to the restart.
		self.onLive(async (ctx) => {
			try {
				await untilAborted(ctx);
			} finally {
				closed = true;
				stop(running, "reload");
			}
		});
		return {
			isNew: async (_args, ctx) => !(await used(things, ctx)),
			backupsIn: (choice, ctx) => withTarget(choice, targets.value, (target) => backupsAt(target.remote, ctx), ctx),
			// A stuck restore is kept with the things layer's gate: this code shows it, also one a reload ran since.
			restoring: self.derive([progress, things.stuckRestore], ([now, stuck]) =>
				stuck === null ? now : { kind: "stuck", problem: stuck },
			),
			restore: async ({ target, device, key }, ctx) => {
				const { supervised, host: server, dataDir, restart } = runtime.value;
				// The restore ends in a restart: without a supervisor the server would only stop, and the page wait for a
				// Pi that never comes back. Refused before anything is staged.
				if (!supervised) {
					throw invalid("args", "backup: no supervisor would start the server again", {
						message: messages.message("notSupervised"),
					});
				}
				if (running !== undefined) {
					throw invalid("args", "backup: a restore is under way or done", {
						message: messages.message("restoring"),
					});
				}
				const own: Running = { cancel: new AbortController(), stop: undefined, phase: "pulling" };
				running = own;
				const carrying = carryOvers.value;
				const parts: RestoreParts = {
					targets: targets.value,
					// A root of its own, under `context`: the restore's cancellation reaches the exporters.
					exportCarried: (context) => server.root((ctx) => exportCarryOver(carrying, ctx), context),
					refreshCarried: (file, context) => server.root((ctx) => refreshCarryOver(carrying, file, ctx), context),
					dataDir,
					own,
					tell,
					ended: () => {
						if (running === own) running = undefined;
					},
				};
				// Its own lifetime, not the caller's: a reference of its own from the server's root, under no caller's
				// cancellation, so a page going away (a phone locking, a reload) stops waiting, never the restore.
				const restored = server
					.root(
						async (root) => restoreOn(await root.get(Things, {}), parts, { target, device, key }, root),
						BACKGROUND_CONTEXT,
					)
					.then(() => {
						// Staged: the server restarts into it, whether or not anyone still waits (the caller first hears it went
						// through).
						setTimeout(() => restart(), RESTART_AFTER_MS);
					});
				// A caller gone meanwhile hears nothing; the restore's outcome is `restoring`'s.
				restored.catch(() => {});
				await awaitWithContext(restored, ctx);
				return null;
			},
			cancelRestore: async () => {
				if (running !== undefined && running.phase !== "pulling") {
					throw invalid("args", "backup: the restore is staged: the server restarts into it", {
						message: messages.message("restoreStaged"),
					});
				}
				stop(running, "cancel");
				return null;
			},
		};
	});
}

/** Stops restore `running` for `why`, while it still pulls (a restore committing or staged goes on). */
function stop(running: Running | undefined, why: "cancel" | "reload"): void {
	if (running?.phase !== "pulling") return;
	running.stop ??= why;
	running.cancel.abort(new Error(`backup: the restore was stopped (${why})`));
}

/** What a restore works with: the targets and data directory read before it began, its state, and whom it tells. */
type RestoreParts = {
	readonly targets: ReadonlyMap<string, TableItem<BackupTargetType>>;
	/** Exports the carry-overs read before it began (what the new Pi set up, carried over the restore) under `context`. */
	readonly exportCarried: (context: Context) => Promise<CarryOverFile | undefined>;
	/** Reads again, once the pull is done, the exported records whose carry-overs refresh them (`refreshCarryOver`). */
	readonly refreshCarried: (file: CarryOverFile | undefined, context: Context) => Promise<CarryOverFile | undefined>;
	readonly dataDir: string;
	readonly own: Running;
	/** Tells the restore's object how it stands (nobody, once a reload ended that object). */
	readonly tell: (now: RestoreProgress) => void;
	/** The restore let go of its object's state: failed or stopped. */
	readonly ended: () => void;
};

/**
 * Restores device `device`'s Pi from the target `target` through `things` (a reference of the restore's own; see the
 * file's head): the Pi held still first (a refusal there is only that), then the check that it is new, the carry-overs'
 * export (under the restore's cancellation, told as the pull's start so its Cancel shows), the pull into staging with
 * the exported records beside it (those that refresh read again), the old Pi's recovery key `key` checked and written
 * when given (`stageKey`, under `root`, the restore's own root context), and its mark, in a committing phase no stop
 * reaches. A failure or a stop ends in `failed` (`failedOn`); a mark written stands once it is in, whatever is told
 * after it.
 */
async function restoreOn(
	things: Reference<typeof Things>,
	parts: RestoreParts,
	{ target, device, key }: { readonly target: TargetChoice; readonly device: string; readonly key?: string },
	root: Ctx<P4Principal>,
): Promise<void> {
	const { own, dataDir } = parts;
	// The old Pi's key file the restore wrote, once written: removed again if the restore fails before its mark.
	let written: ThingId | null = null;
	let gate: RestoreId;
	try {
		// The Pi takes no change from here: a session made before is seen by the check below, none after.
		gate = (await things.beginRestore({ kind: BackupKind.name }, BACKGROUND_CONTEXT)).restore;
	} catch (error) {
		parts.ended();
		throw error;
	}
	try {
		const context = withAbortSignal(own.cancel.signal, BACKGROUND_CONTEXT);
		context.abortSignal?.throwIfAborted();
		if (await used(things, context)) {
			throw invalid("args", "backup: this Pi is not new", { message: messages.message("notNewPi") });
		}
		// Told first: the page shows the restore under way, with its Cancel, while the exporters run.
		parts.tell({ kind: "pulling", done: 0, total: 0 });
		// What the new Pi set up, read and sealed first: a carry-over that fails refuses the restore before any pull.
		const carried = await parts.exportCarried(context);
		context.abortSignal?.throwIfAborted();
		await pullStaged(target, device, parts.targets, dataDir, context, (done, total) =>
			parts.tell({ kind: "pulling", done, total }),
		);
		// A record the pull may have made stale (a refreshing token) read again; a failure refuses the restore.
		await stageCarryOver(stagedDir(dataDir), await parts.refreshCarried(carried, context));
		context.abortSignal?.throwIfAborted();
		// The key written last, under no stop (a call cut off mid-write would leave a file no one knows of); a stop
		// meanwhile is taken just after it, and the file goes with what was staged.
		if (key !== undefined) written = await stageKey(root, dataDir, key, BACKGROUND_CONTEXT);
		// A stop up to here ends it; from here the mark is written, which no stop may race.
		context.abortSignal?.throwIfAborted();
		own.phase = "committing";
	} catch (error) {
		// Nothing of this restore is marked: what it staged goes, and the Pi takes changes again.
		await removeStaged(dataDir, written, root);
		throw await failedOn(things, gate, parts, problemOf(error, own.stop), error);
	}
	try {
		await completeStaged(dataDir);
	} catch (error) {
		// The mark may be in: taken off first (durably), else the Pi stays held, as the restart will take the staged Pi.
		try {
			await unmarkStaged(dataDir);
		} catch (unmarking) {
			reportError("backup: a failed restore's staged Pi could not be unmarked", unmarking, BACKGROUND_CONTEXT);
			const problem = { message: messages.message("restoreStuck"), details: describe(error) };
			// Kept with the gate, its one keeper: whichever code of this plugin runs now (one a reload ran since) shows it
			// (`restoring`).
			try {
				await things.markRestoreStuck({ restore: gate, problem }, BACKGROUND_CONTEXT);
			} finally {
				parts.ended();
			}
			throw invalid("args", `backup: the staged Pi could not be unmarked: ${describe(error)}`, problem);
		}
		await removeStaged(dataDir, written, root);
		throw await failedOn(things, gate, parts, problemOf(error, undefined), error);
	}
	own.phase = "staged";
	parts.tell({ kind: "staged" });
}

/**
 * Checks the old Pi's recovery key `key` against the Pi staged in `dataDir` and writes it as its primary vault's key,
 * with the decision staged beside it, through the secrets plugin (`Secrets.stageRecoveryKey`, held under `root`): the
 * old key is decided here, once, before the restart. One that opens none of the backup's logins refuses the restore,
 * in this plugin's words. Answers the vault whose key file it wrote (`null`: none), which a failure before the mark
 * removes again (`removeStaged`).
 */
async function stageKey(
	root: Ctx<P4Principal>,
	dataDir: string,
	key: string,
	context: Context,
): Promise<ThingId | null> {
	try {
		return await (await root.get(Secrets, {})).stageRecoveryKey({ staged: stagedDir(dataDir), key }, context);
	} catch (error) {
		if (error instanceof PluginError && error.code === secretError("recovery-key-wrong").code) {
			throw invalid("args", "backup: the recovery key opens none of the backup's logins", {
				message: messages.message("restoreKeyWrong"),
			});
		}
		throw error;
	}
}

/**
 * Removes what a restore staged in `dataDir`, unmarked, and the old Pi's key file it wrote (`written`, through the
 * secrets plugin, held under `root`); a failure is reported (the next start drops a leftover staging folder).
 */
async function removeStaged(dataDir: string, written: ThingId | null, root: Ctx<P4Principal>): Promise<void> {
	await rm(stagedDir(dataDir), { recursive: true, force: true }).catch((removing: unknown) =>
		reportError("backup: what a failed restore staged could not be removed", removing, BACKGROUND_CONTEXT),
	);
	if (written === null) return;
	try {
		await (await root.get(Secrets, {})).unstageRecoveryKey({ vault: written }, BACKGROUND_CONTEXT);
	} catch (removing) {
		reportError("backup: the key file a failed restore wrote could not be removed", removing, BACKGROUND_CONTEXT);
	}
}

/**
 * Ends a failed or stopped restore whose staged data is unmarked: lets the Pi take changes again (gate `gate`), lets go
 * of its object's state and tells why (`problem`); answers the error its caller hears (`error`, or the stop's).
 */
async function failedOn(
	things: Reference<typeof Things>,
	gate: RestoreId,
	parts: RestoreParts,
	problem: Problem,
	error: unknown,
): Promise<unknown> {
	try {
		await things.endRestore({ restore: gate }, BACKGROUND_CONTEXT);
	} finally {
		parts.ended();
		parts.tell({ kind: "failed", problem });
	}
	return parts.own.stop === undefined ? error : invalid("args", `backup: the restore was stopped`, problem);
}

/**
 * The problem a failed restore is: a stop's own words (`stop`: its Cancel, or a reload), the plugin's own refusal (its
 * message), else "the restore failed" with its words.
 */
function problemOf(error: unknown, stop: "cancel" | "reload" | undefined): Problem {
	if (stop !== undefined) {
		return { message: messages.message(stop === "cancel" ? "restoreCancelled" : "restoreReloaded"), details: "" };
	}
	const own = ownMessage(error);
	if (own !== undefined) return { message: own, details: "" };
	return { message: messages.message("restoreFailed"), details: describe(error) };
}

/** An error's words, as a problem's details. */
function describe(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Whether the Pi is used: it has a session anywhere, live or archived (one indexed read). */
function used(things: Reference<typeof Things>, context: Context): Promise<boolean> {
	return things.hasWorkspaceOfKind({ kind: SessionWorkspace.name }, context);
}

/**
 * Pulls device `device`'s Pi from the target `choice` into the staging folder of data directory `dataDir`, emptied
 * first (what a restore cut off left there); `pulled` hears how far it is. Refused when the target holds no backup of
 * that device, or (`UNREACHABLE`, `INVALID_TARGET`) when it does not open. Its mark is the caller's to write.
 */
async function pullStaged(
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
