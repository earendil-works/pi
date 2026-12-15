// The one reader of a plugin's own files (plugins.md §1, "The manifest"): its manifest and maker for the selection,
// its README, CHANGELOG and `docs/` topics for its page and the agents' docs. A file is named by what it is, never by a
// path; its real path must lie inside the plugin's folder; it is opened without blocking or following a link, checked to
// be a regular file on that descriptor, read within its bound, and closed in the same call.

import { constants, type Stats } from "node:fs";
import { type FileHandle, open, readdir, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { MANIFEST_BOUNDS, type PluginText, type UnshownWhy } from "@earendil-works/p4/v1";

/**
 * Where a plugin's files are: its folder (real path), its maker's folder (the facet files' folder: `src/` in layout B)
 * and its layout. Made by the selection from Chord's discovery, never from a caller's path.
 */
export type PluginLocation = {
	readonly dir: string;
	readonly makerDir: string;
	readonly layout: "directory" | "file";
};

/** A file of a plugin, never a path: its manifest, its maker, its README, its CHANGELOG, or a topic of its `docs/`. */
export type PluginFile =
	| { readonly kind: "manifest" }
	| { readonly kind: "maker" }
	| { readonly kind: "readme" }
	| { readonly kind: "changelog" }
	| { readonly kind: "topic"; readonly topic: string };

/**
 * A file's metadata from its own open descriptor: none there, not shown (why; its size where known), or a regular file
 * with its size, its modification time and its checked real path (server-side only).
 */
export type FileStat =
	| { readonly kind: "none" }
	| { readonly kind: "unshown"; readonly why: UnshownWhy; readonly bytes: number | null }
	| { readonly kind: "file"; readonly size: number; readonly mtimeMs: number; readonly path: string };

/** A topic of a plugin's `docs/` with what `statPluginFile` found of it. */
export type TopicEntry = { readonly topic: string; readonly stat: FileStat };

/** A topic's name: `docs/<topic>.md`, kebab case. */
const TOPIC = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * The bound of a whole text: README, CHANGELOG and topics as the files plugin's text (one method answer, 1 MiB); the
 * manifest and the maker `MANIFEST_BOUNDS.file`, read before anything about the plugin is trusted.
 */
const TEXT_MAX = 1024 * 1024;

/** The location of a folder that is one plugin (or p4's own package): its files beside its maker. */
export function folderLocation(dir: string): PluginLocation {
	return { dir, makerDir: dir, layout: "directory" };
}

/** `file`'s metadata: opens, checks and closes its own descriptor. */
export async function statPluginFile(location: PluginLocation, file: PluginFile, context: Context): Promise<FileStat> {
	const found = await checkedPath(location, file);
	if (found.kind !== "path") return found;
	return opened(found.path, context, async (_handle, stats) => ({
		kind: "file",
		size: stats.size,
		mtimeMs: stats.mtimeMs,
		path: found.path,
	}));
}

/**
 * `file`'s text: opens, reads and closes its own descriptor. Whole within its bound (past it `too_large` with its size),
 * or with `head` its first `head` bytes: a head of a larger file is no `too_large`, and a character cut at its end is
 * dropped, never `not_utf8`.
 */
export async function readPluginFile(
	location: PluginLocation,
	file: PluginFile,
	context: Context,
	head?: number,
): Promise<PluginText> {
	const found = await checkedPath(location, file);
	if (found.kind === "none") return NONE;
	if (found.kind === "unshown") return { kind: "unshown", why: found.why, bytes: found.bytes };
	const read = await opened(found.path, context, (handle, stats) =>
		head === undefined ? wholeText(handle, stats, boundOf(file), context) : headText(handle, stats, head, context),
	);
	return read.kind === "file" ? read.text : read.kind === "none" ? NONE : read;
}

/** The topics of the plugin's `docs/`, by name, each with its `statPluginFile` outcome; a bad entry never fails it. */
export async function listPluginTopics(location: PluginLocation, context: Context): Promise<readonly TopicEntry[]> {
	if (location.layout === "file") return [];
	const docs = await containedPath(location.dir, join(location.dir, "docs"));
	if (docs.kind !== "path") return [];
	let names: string[];
	try {
		if (!(await stat(docs.path)).isDirectory()) return [];
		names = await readdir(docs.path);
	} catch (error) {
		if (outOfDescriptors(error)) throw error;
		return [];
	}
	const topics = names
		.filter((name) => name.endsWith(".md") && TOPIC.test(name.slice(0, -3)))
		.map((name) => name.slice(0, -3))
		.sort();
	const entries: TopicEntry[] = [];
	for (const topic of topics) {
		context.abortSignal?.throwIfAborted();
		entries.push({ topic, stat: await statPluginFile(location, { kind: "topic", topic }, context) });
	}
	return entries;
}

/** Nothing there: one value. */
const NONE: PluginText = { kind: "none" };

/** The bound of `file`'s whole text. */
function boundOf(file: PluginFile): number {
	return file.kind === "manifest" || file.kind === "maker" ? MANIFEST_BOUNDS.file : TEXT_MAX;
}

/** What stands in for a file that isn't shown: nothing there, or why not. */
type NotShown = Exclude<FileStat, { kind: "file" }>;

/** A file's real path once checked to lie inside its plugin's folder, or what stands instead. */
type Checked = { readonly kind: "path"; readonly path: string } | NotShown;

/** `file`'s real path under `location`, checked to lie inside its folder (the maker's for the maker). */
async function checkedPath(location: PluginLocation, file: PluginFile): Promise<Checked> {
	if (location.layout === "file") return NONE_STAT;
	switch (file.kind) {
		case "manifest":
			return containedPath(location.dir, join(location.dir, "plugin.json"));
		case "maker":
			return containedPath(location.makerDir, join(location.makerDir, "plugin.ts"));
		case "readme":
			return containedPath(location.dir, join(location.dir, "README.md"));
		case "changelog":
			return containedPath(location.dir, join(location.dir, "CHANGELOG.md"));
		case "topic": {
			if (!TOPIC.test(file.topic)) return NONE_STAT;
			// `docs/` itself is checked first: a link out of the folder never lists or reads a topic.
			const docs = await containedPath(location.dir, join(location.dir, "docs"));
			if (docs.kind !== "path") return docs;
			return containedPath(location.dir, join(docs.path, `${file.topic}.md`));
		}
	}
}

/** Nothing there: one value. */
const NONE_STAT: NotShown = { kind: "none" };

/** Outside its folder: one value. */
const OUTSIDE: NotShown = { kind: "unshown", why: "outside", bytes: null };

/** Can't be read: one value. */
const UNREADABLE: NotShown = { kind: "unshown", why: "unreadable", bytes: null };

/** `path`'s real path (links and intermediate folders resolved) when it lies inside `folder`'s. */
async function containedPath(folder: string, path: string): Promise<Checked> {
	try {
		const [real, realFolder] = await Promise.all([realpath(path), realpath(folder)]);
		return real.startsWith(realFolder + sep) ? { kind: "path", path: real } : OUTSIDE;
	} catch (error) {
		return failed(error);
	}
}

/** What an error of a filesystem call stands for: nothing there, or unreadable; out of descriptors is rethrown. */
function failed(error: unknown): NotShown {
	if (outOfDescriptors(error)) throw error;
	const code = (error as NodeJS.ErrnoException).code;
	return code === "ENOENT" || code === "ENOTDIR" ? NONE_STAT : UNREADABLE;
}

/** Whether `error` says the process has no descriptor to spare: nothing is observed then, so it is rethrown. */
function outOfDescriptors(error: unknown): boolean {
	// A trust boundary of a kind: Node's errors carry their `code`.
	const code = (error as NodeJS.ErrnoException).code;
	return code === "EMFILE" || code === "ENFILE";
}

/**
 * Opens the checked real path without blocking (a pipe opens without waiting for a writer) and without following a
 * link where the platform can (one swapped in after the check fails the open), runs `use` on a regular file, and
 * closes the descriptor whatever happens.
 */
async function opened<T extends { readonly kind: string }>(
	path: string,
	context: Context,
	use: (handle: FileHandle, stats: Stats) => Promise<T>,
): Promise<T | NotShown> {
	let handle: FileHandle | undefined;
	try {
		handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
		const stats = await handle.stat();
		context.abortSignal?.throwIfAborted();
		if (!stats.isFile()) return { kind: "unshown", why: "not_a_file", bytes: stats.size };
		return await use(handle, stats);
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw context.abortSignal.reason;
		return failed(error);
	} finally {
		await handle?.close();
	}
}

/** A text read: its text, or why it isn't shown. */
type TextRead = { readonly kind: "file"; readonly text: PluginText };

/** Strict UTF-8: a file that isn't is not shown. */
const UTF8 = new TextDecoder("utf-8", { fatal: true });

/** The whole text within `bound` bytes: at most the bound and one byte read, even if the file grows meanwhile. */
async function wholeText(handle: FileHandle, stats: Stats, bound: number, context: Context): Promise<TextRead> {
	const bytes = await readUpTo(handle, bound + 1, stats.size, context);
	if (bytes.length > bound)
		return { kind: "file", text: { kind: "unshown", why: "too_large", bytes: Math.max(stats.size, bytes.length) } };
	return { kind: "file", text: decoded(bytes) };
}

/** The first `head` bytes as text, a multibyte character cut at their end dropped. */
async function headText(handle: FileHandle, stats: Stats, head: number, context: Context): Promise<TextRead> {
	const bytes = await readUpTo(handle, head, stats.size, context);
	return { kind: "file", text: decoded(bytes.length === head ? bytes.subarray(0, completeEnd(bytes)) : bytes) };
}

/** `bytes` as text, or `not_utf8`. */
function decoded(bytes: Uint8Array): PluginText {
	try {
		return { kind: "text", text: UTF8.decode(bytes) };
	} catch {
		return { kind: "unshown", why: "not_utf8", bytes: null };
	}
}

/**
 * Where `bytes` end without an incomplete UTF-8 sequence: a lead byte in the last three whose sequence needs more bytes
 * than follow it is cut with what follows; anything else is left for the strict decode to judge.
 */
function completeEnd(bytes: Uint8Array): number {
	for (let back = 1; back <= Math.min(3, bytes.length); back++) {
		const byte = bytes[bytes.length - back]!;
		// A continuation byte (10xxxxxx): the sequence starts further back.
		if ((byte & 0xc0) === 0x80) continue;
		const length = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
		return length > back ? bytes.length - back : bytes.length;
	}
	return bytes.length;
}

/** How much one read step takes. */
const STEP = 64 * 1024;

/**
 * Reads at most `limit` bytes from the start, a step at a time, checking `context` between steps. The buffer starts at
 * the size `fstat` gave and one byte more (one read finds a small file's end) and grows only if the file grew.
 */
async function readUpTo(handle: FileHandle, limit: number, size: number, context: Context): Promise<Uint8Array> {
	let buffer = Buffer.allocUnsafe(Math.min(limit, size + 1));
	let total = 0;
	while (total < limit) {
		if (total === buffer.length) {
			const grown = Buffer.allocUnsafe(Math.min(limit, buffer.length * 2));
			buffer.copy(grown, 0, 0, total);
			buffer = grown;
		}
		const { bytesRead } = await handle.read(buffer, total, Math.min(STEP, buffer.length - total), total);
		context.abortSignal?.throwIfAborted();
		if (bytesRead === 0) break;
		total += bytesRead;
	}
	return buffer.subarray(0, total);
}
