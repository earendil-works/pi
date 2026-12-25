// `pi-roam migrate` (ERNDL-1192): a stopped Pi's data directory from the last build before Pi Roam's reset to version
// 1 converted for the reset release. The directory itself is never edited: its copy beside it (`<data>.migrating`, its
// stores copied through SQLite's backup, the cache left where it is) is converted store by store (`convert-store.ts`),
// each store given the reset's Chord store schema by Chord itself and checked (`check-store.ts`); then the directory
// becomes the backup (`<data>.pre-reset-<time>`) and the copy takes its place, the cache moved over. A refusal or a
// failed check stops before that swap, the directory as it was; a dry run does everything but the swap and removes
// the copy. A swap cut off (the copy marked complete, the directory gone) is finished by the next run.

import { copyFile, lstat, readdir, readlink, rename, rm, symlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { openPrivateStore, privateDirectory, stagedDir, writePrivate } from "../files.ts";
import { askServer, askSupervisor } from "../local-socket.ts";
import { preRenameHeld } from "../pre-rename.ts";
import { checkStore } from "./check-store.ts";
import { convertStore, type Manifests, Refusal } from "./convert-store.ts";
import { PRERESET } from "./prereset.ts";
import { RESET } from "./reset.ts";

/** What a migration did: each store's lines, and where the old directory went (none on a dry run). */
export type MigrationReport = {
	readonly stores: readonly { readonly store: string; readonly lines: readonly string[] }[];
	readonly backup: string | undefined;
};

/** What `migrateDataDir` takes besides the directory. */
export type MigrateOptions = {
	/** Converts and checks the copy, then removes it: the directory stays as it is. */
	readonly dryRun: boolean;
	/** The manifests to convert between: the frozen ones by default (tests give their own). */
	readonly manifests?: Manifests;
	/** When the swap happens, for the backup's name: now by default. */
	readonly now?: Date;
};

/** The mark of a converted copy complete, written last before the swap. */
const COMPLETE = ".migrated";

/** How long the running server's check waits for an answer. */
const ASK_MS = 2_000;

/** Converts the stopped Pi's data directory `dataDir` (see the file's head); throws a `Refusal` changing nothing. */
export async function migrateDataDir(
	dataDir: string,
	options: MigrateOptions,
	context: Context = BACKGROUND_CONTEXT,
): Promise<MigrationReport> {
	const manifests = options.manifests ?? { pre: PRERESET, target: RESET };
	const copy = `${dataDir}.migrating`;
	if (await finishedSwap(dataDir, copy)) return { stores: [], backup: undefined };
	await refuseUnmigratable(dataDir);
	await rm(copy, { recursive: true, force: true });
	try {
		await copyDirectory(dataDir, copy, []);
		const stores = await convertCopy(copy, manifests, context);
		if (options.dryRun) return { stores, backup: undefined };
		await writePrivate(join(copy, COMPLETE), "");
		const backupDir = `${dataDir}.pre-reset-${stamp(options.now ?? new Date())}`;
		await rename(dataDir, backupDir);
		await swapIn(dataDir, copy, backupDir);
		return { stores, backup: backupDir };
	} finally {
		if (options.dryRun || !(await exists(join(copy, COMPLETE)))) await rm(copy, { recursive: true, force: true });
	}
}

/**
 * Finishes a swap a crash cut off: the copy marked complete and the directory gone (renamed to its backup). Answers
 * whether it did; refuses a complete copy beside a directory (nobody knows which is newer).
 */
async function finishedSwap(dataDir: string, copy: string): Promise<boolean> {
	if (!(await exists(join(copy, COMPLETE)))) return false;
	if (await exists(dataDir)) {
		throw new Refusal([
			`${copy} is a converted copy marked complete beside ${dataDir}: remove the one you don't want`,
		]);
	}
	const backups = (await readdir(dirname(dataDir)))
		.filter((name) => name.startsWith(`${basename(dataDir)}.pre-reset-`))
		.sort();
	await swapIn(dataDir, copy, backups.length === 0 ? undefined : join(dirname(dataDir), backups.at(-1)!));
	return true;
}

/** Puts the converted copy in the directory's place, the backup's cache moved over, and takes the mark off. */
async function swapIn(dataDir: string, copy: string, backupDir: string | undefined): Promise<void> {
	await rename(copy, dataDir);
	if (backupDir !== undefined && (await exists(join(backupDir, "cache"))) && !(await exists(join(dataDir, "cache")))) {
		await rename(join(backupDir, "cache"), join(dataDir, "cache"));
	}
	await rm(join(dataDir, COMPLETE), { force: true });
}

/** Refuses a directory that is no stopped pre-reset Pi's: none there, a server answering on it, a restore staged. */
async function refuseUnmigratable(dataDir: string): Promise<void> {
	if (!(await exists(join(dataDir, "server", "store.sqlite")))) {
		throw new Refusal([`${dataDir} holds no Pi's data (no server/store.sqlite)`]);
	}
	const server = await askServer(dataDir, { kind: "status" }, ASK_MS);
	const supervisor = await askSupervisor(dataDir, { kind: "status" }, ASK_MS);
	// A pre-rename build's server (Windows) answers on pipes of its own: copied while it writes, the swap would fail.
	if (server.kind !== "none" || supervisor.kind !== "none" || (await preRenameHeld(dataDir))) {
		throw new Refusal([`a server holds ${dataDir}: stop it first (pi-roam stop)`]);
	}
	if (await exists(stagedDir(dataDir))) {
		throw new Refusal([
			`${dataDir} holds data staged by a restore: start the pre-reset build once to take it, or remove ${stagedDir(dataDir)}`,
		]);
	}
}

/**
 * Copies directory `from` (the data directory's entry at the names `relative`) into `to`: each store through SQLite's backup
 * (its WAL taken in), links as they are, other files as they are; the data directory's cache, sockets and SQLite's
 * side files left out, and the backup plugin's upload heads (the converted stores begin a new upload).
 */
async function copyDirectory(from: string, to: string, relative: readonly string[]): Promise<void> {
	await privateDirectory(to);
	for (const name of await readdir(from)) {
		const parts = [...relative, name];
		if (skipped(parts)) continue;
		const source = join(from, name);
		const target = join(to, name);
		const entry = await lstat(source);
		if (entry.isDirectory()) await copyDirectory(source, target, parts);
		else if (entry.isSymbolicLink()) await symlink(await readlink(source), target);
		else if (entry.isSocket()) continue;
		else if (name.endsWith(".sqlite")) await backupStore(source, target);
		else await copyFile(source, target);
	}
}

/** Whether the entry at `parts` (its names below the data directory) stays out of the copy (see `copyDirectory`). */
function skipped(parts: readonly string[]): boolean {
	if (parts.length === 1 && parts[0] === "cache") return true;
	if (/\.sqlite-(wal|shm|journal)$/.test(parts.at(-1)!)) return true;
	// The backup's heads: `backup/<target>/…` and `workers/<session>/backup/<target>/…`; its pause stays.
	const at = parts.indexOf("backup");
	return (
		at >= 0 &&
		(at === 0 || (parts[0] === "workers" && at === 2)) &&
		parts.length === at + 2 &&
		!parts[at + 1]!.endsWith(".json")
	);
}

/** Copies the SQLite database `source` (opened read-only) to `target` through SQLite's backup. */
async function backupStore(source: string, target: string): Promise<void> {
	const db = new DatabaseSync(source, { readOnly: true });
	try {
		await backup(db, target);
	} finally {
		db.close();
	}
}

/** Converts every store of the copy, gives it the reset's store schema through Chord, and checks it. */
async function convertCopy(copy: string, manifests: Manifests, context: Context) {
	const stores: { readonly store: string; readonly lines: readonly string[] }[] = [];
	const workers = join(copy, "workers");
	const paths = [join("server", "store.sqlite")];
	if (await exists(workers)) {
		for (const session of (await readdir(workers)).sort()) {
			if (await exists(join(workers, session, "store.sqlite"))) paths.push(join("workers", session, "store.sqlite"));
		}
	}
	const refused: string[] = [];
	for (const path of paths) {
		const db = new DatabaseSync(join(copy, path));
		try {
			stores.push({ store: path, lines: convertStore(db, manifests).lines });
		} catch (error) {
			if (!(error instanceof Refusal)) throw error;
			refused.push(...error.reasons.map((reason) => `${path}: ${reason}`));
		} finally {
			db.close();
		}
	}
	if (refused.length > 0) throw new Refusal(refused);
	const problems: string[] = [];
	for (const { store } of stores) {
		// Chord's own open applies its store schema's entries since (the reset's marker).
		await (await openPrivateStore(join(copy, store), context)).close(context);
		const db = new DatabaseSync(join(copy, store), { readOnly: true });
		try {
			problems.push(...checkStore(db, manifests.target).map((problem) => `${store}: ${problem}`));
		} finally {
			db.close();
		}
	}
	if (problems.length > 0)
		throw new Error(["the converted copy fails its check, nothing changed:", ...problems].join("\n"));
	return stores;
}

/** `date` as a backup's name part: `20261221-153012`. */
function stamp(date: Date): string {
	return date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

/** Whether `path` exists (a link too, whatever it leads to). */
async function exists(path: string): Promise<boolean> {
	return lstat(path).then(
		() => true,
		(error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT") return false;
			throw error;
		},
	);
}
