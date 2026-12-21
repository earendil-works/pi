// Plugin sources on disk (target §21, "Plugin sources"): the sources root holds one symlink per source (a directory
// junction on Windows), each pointing at a fetched copy's repository or a folder source's folder; the copies live in
// their own folder outside every root. Pi Roam deletes only what it owns: in the root a link with a reserved name, in
// the copies folder a folder holding `.pi-roam-copy`; a folder source's folder is never touched.

import type { Stats } from "node:fs";
import { lstat, readdir, readFile, readlink, rename, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { Artifact, bool, checkValue, obj, oneOf, PluginSourceKey, type Static, str } from "@earendil-works/pi-roam/v1";
import { sameArtifact } from "./records.ts";
import { reservedSourceName } from "./source.ts";

/** The file marking a copy folder as Pi Roam's, written before any fetch. */
export const COPY_MARK = ".pi-roam-copy";

/** The file saying what a copy holds, written last: a copy without it is incomplete (an interrupted fetch). */
export const COPY_RECORD = "copy.json";

/** The copy's folder holding the repository, what a source's link points at. */
export const COPY_PACKAGE = "package";

/**
 * What a complete copy holds: its source and request, the artifact, whether its dependencies are installed, whether it
 * is linked provisionally (an admin source's, before the startup commit), and whether loading it failed.
 */
export const CopyRecord = obj({
	source: PluginSourceKey,
	request: str(),
	artifact: Artifact,
	deps: oneOf("none", "installed"),
	provisional: bool(),
	loadFailed: bool(),
});

/** What a complete copy holds (see `CopyRecord`). */
export type CopyRecord = Static<typeof CopyRecord>;

/**
 * A copy's state as found: complete (its record whole and its repository there), incomplete (marked, but no record or no
 * repository: an interrupted fetch, or a repository deleted since), or not Pi Roam's.
 */
export type CopyState =
	| { readonly kind: "complete"; readonly record: CopyRecord }
	| { readonly kind: "incomplete" }
	| { readonly kind: "none" };

/** Copy `id`'s state in `copies` (its record a trust boundary: a file on disk, checked). */
export async function copyState(copies: string, id: string): Promise<CopyState> {
	const folder = join(copies, id);
	if ((await stat(join(folder, COPY_MARK)).catch(() => undefined)) === undefined) return { kind: "none" };
	if ((await stat(join(folder, COPY_PACKAGE)).catch(() => undefined))?.isDirectory() !== true) {
		return { kind: "incomplete" };
	}
	let text: string;
	try {
		text = await readFile(join(folder, COPY_RECORD), "utf8");
	} catch {
		return { kind: "incomplete" };
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return { kind: "incomplete" };
	}
	// Checked just above against its schema.
	return checkValue(CopyRecord, value) === undefined
		? { kind: "complete", record: value as CopyRecord }
		: { kind: "incomplete" };
}

/** Every complete copy in `copies` with its record (an incomplete one, or a folder not Pi Roam's, is none). */
export async function completeCopies(
	copies: string,
): Promise<readonly { readonly id: string; readonly record: CopyRecord }[]> {
	const found: { id: string; record: CopyRecord }[] = [];
	for (const id of await listed(copies)) {
		const state = await copyState(copies, id);
		if (state.kind === "complete") found.push({ id, record: state.record });
	}
	return found;
}

/**
 * Whether copy `id` holds exactly `artifact` of `source`, whole, its dependencies installed: what a record may run or
 * link (a copy from another source, of another artifact, or never finished is no copy of it).
 */
export async function copyHolds(
	copies: string,
	id: string,
	source: PluginSourceKey,
	artifact: Artifact,
): Promise<boolean> {
	const state = await copyState(copies, id);
	if (state.kind !== "complete") return false;
	const { record } = state;
	return record.source === source && record.deps === "installed" && sameArtifact(record.artifact, artifact);
}

/**
 * Where `artifact` of `source` is whole now: a folder source's folder that is there, or `copy`'s repository holding it
 * exactly (`copyHolds`); undefined when it isn't. `copies` is the copies folder.
 */
export async function wholeAt(
	artifact: Artifact,
	copy: string | undefined,
	source: PluginSourceKey,
	copies: string,
): Promise<string | undefined> {
	if (artifact.kind === "dir") return (await folderExists(artifact.path)) ? artifact.path : undefined;
	if (copy === undefined || !(await copyHolds(copies, copy, source, artifact))) return undefined;
	return copyPackage(copies, copy);
}

/** Whether `path` is a folder there now. */
export async function folderExists(path: string): Promise<boolean> {
	return (await lstat(path).catch(() => undefined))?.isDirectory() === true;
}

/** Writes copy `id`'s record whole (a write then a rename: a reader sees the old record or the new). */
export async function writeCopyRecord(copies: string, id: string, record: CopyRecord): Promise<void> {
	const file = join(copies, id, COPY_RECORD);
	await writeFile(`${file}.tmp`, JSON.stringify(record));
	await rename(`${file}.tmp`, file);
}

/** Where a source's link points: a copy's repository, or a folder source's folder. */
export function copyPackage(copies: string, id: string): string {
	return join(copies, id, COPY_PACKAGE);
}

/**
 * What is at the source link `name` in `root`: nothing (only `ENOENT` says so), a link with its target (absolute), or
 * something else (never Pi Roam's to replace or remove). Any other failure to look throws: nothing is known then.
 */
export async function linkAt(
	root: string,
	name: string,
): Promise<
	{ readonly kind: "none" } | { readonly kind: "link"; readonly target: string } | { readonly kind: "other" }
> {
	const path = join(root, name);
	let info: Stats;
	try {
		info = await lstat(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
		throw error;
	}
	if (!info.isSymbolicLink()) return { kind: "other" };
	return { kind: "link", target: resolve(root, await readlink(path)) };
}

/** The target of the source link `name` in `root` (absolute), or undefined when no link is there. */
export async function linkTarget(root: string, name: string): Promise<string | undefined> {
	const at = await linkAt(root, name);
	return at.kind === "link" ? at.target : undefined;
}

/** What publishing a link over something that is no link is refused with: Pi Roam replaces only its own links. */
export class LinkOccupied extends Error {
	constructor(path: string) {
		super(`${path} is no link of Pi Roam's: move it away`);
		this.name = "LinkOccupied";
	}
}

/**
 * Points the source link `name` in `root` at `target`: on POSIX a link made beside it under a hidden temporary name,
 * then renamed over it (one step: discovery sees the old link or the new); on Windows a junction made where none is
 * (a junction is replaced only at a start, while nothing runs from it).
 */
export async function publishLink(root: string, name: string, target: string): Promise<void> {
	if ((await linkAt(root, name)).kind === "other") throw new LinkOccupied(join(root, name));
	if (process.platform === "win32") {
		await removeLink(root, name);
		await symlink(target, join(root, name), "junction");
		return;
	}
	const temp = join(root, `.${name}.${process.pid}-${Date.now()}.tmp`);
	await symlink(target, temp, "dir");
	try {
		await rename(temp, join(root, name));
	} catch (error) {
		await unlink(temp).catch(() => {});
		throw error;
	}
}

/** Removes the source link `name` from `root` when it is one (a link with a reserved name); never its target. */
export async function removeLink(root: string, name: string): Promise<void> {
	if (!reservedSourceName(name)) throw new Error(`plugin sources: ${name} is no source link's name`);
	if ((await linkAt(root, name)).kind === "link") await unlink(join(root, name));
}

/** What converging the links did: the links it changed, and the names something that is no link occupies. */
export type Converged = { readonly changed: readonly string[]; readonly occupied: readonly string[] };

/**
 * Makes `root`'s source links what `wanted` says (each link's name to its target): a link made or pointed elsewhere
 * where it differs, a source link not wanted removed, a temporary link left by a crash removed. Entries without a
 * reserved name are left alone, and so is anything at a reserved name that is no link (answered as `occupied`).
 */
export async function convergeLinks(
	root: string,
	wanted: ReadonlyMap<string, string>,
	context: Context,
): Promise<Converged> {
	const changed: string[] = [];
	const occupied: string[] = [];
	for (const name of await readdir(root)) {
		context.abortSignal?.throwIfAborted();
		if (!reservedSourceName(name) || wanted.has(name)) continue;
		if ((await linkAt(root, name)).kind !== "link") continue;
		await unlink(join(root, name));
		if (!name.startsWith(".")) changed.push(name);
	}
	for (const [name, target] of wanted) {
		context.abortSignal?.throwIfAborted();
		const at = await linkAt(root, name);
		if (at.kind === "other") {
			occupied.push(name);
			continue;
		}
		if (at.kind === "link" && at.target === resolve(target)) continue;
		await publishLink(root, name, target);
		changed.push(name);
	}
	return { changed, occupied };
}

/** What a sweep did: the copies it deleted, and the ones it left for the next start (busy: why). */
export type Swept = {
	readonly removed: readonly string[];
	readonly deferred: readonly { readonly copy: string; readonly why: string }[];
};

/**
 * Deletes every copy in `copies` Pi Roam owns (it holds `.pi-roam-copy`) that no link in `root` points at, except those
 * `keep` answers for (asked at each deletion: a staging copy made meanwhile, a copy a record names). A copy whose files
 * are busy (a process that outlived a crash, on Windows) is left for the next start. Nothing is deleted without the
 * whole inventory: a root or copies folder that can't be listed, or a link that can't be read, throws first.
 */
export async function sweepCopies(
	root: string,
	copies: string,
	keep: (id: string) => boolean,
	context: Context,
): Promise<Swept> {
	const linked = new Set<string>();
	for (const name of await listed(root)) {
		const target = await linkTarget(root, name);
		if (target !== undefined) linked.add(target);
	}
	const removed: string[] = [];
	const deferred: { copy: string; why: string }[] = [];
	for (const id of await listed(copies)) {
		context.abortSignal?.throwIfAborted();
		if (keep(id) || linked.has(copyPackage(copies, id))) continue;
		if ((await copyState(copies, id)).kind === "none") continue;
		// Asked again at the deletion: a staging may have begun while the inventory was read.
		if (keep(id)) continue;
		try {
			await rm(join(copies, id), { recursive: true });
			removed.push(id);
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code !== "EBUSY" && code !== "EPERM" && code !== "ENOTEMPTY") throw error;
			deferred.push({ copy: id, why: `${code}: in use` });
		}
	}
	return { removed, deferred };
}

/** The names in folder `dir`, none when it doesn't exist (only `ENOENT` says so); any other failure throws. */
async function listed(dir: string): Promise<readonly string[]> {
	try {
		return await readdir(dir);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}
