// Plugin sources on disk (target §21, "Plugin sources"): the sources root holds one symlink per source (a directory
// junction on Windows), each pointing at a fetched copy's repository or a folder source's folder; the copies live in
// their own folder outside every root. p4 deletes only what it owns: in the root a link with a reserved name, in the
// copies folder a folder holding `.p4-copy`; a folder source's folder is never touched.

import {
	lstat,
	mkdir,
	readdir,
	readFile,
	readlink,
	rename,
	rm,
	stat,
	symlink,
	unlink,
	writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { Artifact, bool, checkValue, obj, oneOf, PluginSourceKey, type Static, str } from "@earendil-works/p4/v1";
import { reservedSourceName } from "./source.ts";

/** The file marking a copy folder as p4's, written before any fetch. */
export const COPY_MARK = ".p4-copy";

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

/** A copy's state as found: complete (with its record), incomplete (marked, no record), or not p4's. */
export type CopyState =
	| { readonly kind: "complete"; readonly record: CopyRecord }
	| { readonly kind: "incomplete" }
	| { readonly kind: "none" };

/** Copy `id`'s state in `copies` (its record a trust boundary: a file on disk, checked). */
export async function copyState(copies: string, id: string): Promise<CopyState> {
	const folder = join(copies, id);
	if ((await stat(join(folder, COPY_MARK)).catch(() => undefined)) === undefined) return { kind: "none" };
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

/** The target of the source link `name` in `root` (absolute), or undefined when there is none (or it is no link). */
export async function linkTarget(root: string, name: string): Promise<string | undefined> {
	const path = join(root, name);
	const info = await lstat(path).catch(() => undefined);
	if (info === undefined || !info.isSymbolicLink()) return undefined;
	return resolve(root, await readlink(path));
}

/**
 * Points the source link `name` in `root` at `target`: on POSIX a link made beside it under a hidden temporary name,
 * then renamed over it (one step: discovery sees the old link or the new); on Windows a junction made where none is
 * (a junction is replaced only at a start, while nothing runs from it).
 */
export async function publishLink(root: string, name: string, target: string): Promise<void> {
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
	const path = join(root, name);
	const info = await lstat(path).catch(() => undefined);
	if (info?.isSymbolicLink() === true) await unlink(path);
}

/**
 * Makes `root`'s source links what `wanted` says (each link's name to its target): a link made or pointed elsewhere
 * where it differs, a source link not wanted removed, a temporary link left by a crash removed. Entries without a
 * reserved name are left alone. Answers the links it changed.
 */
export async function convergeLinks(
	root: string,
	wanted: ReadonlyMap<string, string>,
	context: Context,
): Promise<readonly string[]> {
	await mkdir(root, { recursive: true });
	const changed: string[] = [];
	for (const name of await readdir(root)) {
		context.abortSignal?.throwIfAborted();
		if (!reservedSourceName(name) || wanted.has(name)) continue;
		const info = await lstat(join(root, name)).catch(() => undefined);
		if (info?.isSymbolicLink() !== true) continue;
		await unlink(join(root, name));
		if (!name.startsWith(".")) changed.push(name);
	}
	for (const [name, target] of wanted) {
		context.abortSignal?.throwIfAborted();
		if ((await linkTarget(root, name)) === resolve(target)) continue;
		await publishLink(root, name, target);
		changed.push(name);
	}
	return changed;
}

/** What a sweep did: the copies it deleted, and the ones it left for the next start (busy: why). */
export type Swept = {
	readonly removed: readonly string[];
	readonly deferred: readonly { readonly copy: string; readonly why: string }[];
};

/**
 * Deletes every copy in `copies` p4 owns (it holds `.p4-copy`) that no link in `root` points at, except `keep` (a
 * staging copy made meanwhile). A copy whose files are busy (a process that outlived a crash, on Windows) is left for
 * the next start.
 */
export async function sweepCopies(
	root: string,
	copies: string,
	keep: ReadonlySet<string>,
	context: Context,
): Promise<Swept> {
	const linked = new Set<string>();
	for (const name of await readdir(root).catch(() => [] as string[])) {
		const target = await linkTarget(root, name);
		if (target !== undefined) linked.add(target);
	}
	const removed: string[] = [];
	const deferred: { copy: string; why: string }[] = [];
	for (const id of await readdir(copies).catch(() => [] as string[])) {
		context.abortSignal?.throwIfAborted();
		if (keep.has(id) || linked.has(copyPackage(copies, id))) continue;
		if ((await copyState(copies, id)).kind === "none") continue;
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
