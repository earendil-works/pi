// The one reader of a plugin's own files (plugins.md §1, "The manifest"): its manifest and maker for the selection,
// its README, CHANGELOG and `docs/` topics for its page and the agents' docs. A file is named by what it is, never by a
// path; its real path must lie inside the folder its location captured; it is opened without blocking or following a
// link, checked to be a regular file on that descriptor, read within its bound, and closed in the same call.

import { constants, type Stats } from "node:fs";
import { type FileHandle, open, readdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { Plugin } from "@earendil-works/chord/plugins";
import { MANIFEST_BOUNDS, type PluginText, type UnshownWhy } from "@earendil-works/pi-roam/v1";

/**
 * Where a plugin's files are: its folder and its maker's folder (the facet files' folder: `src/` in layout B), both
 * real paths captured when the location is made, and its layout. Made by the base (`pluginLocation` from Chord's
 * discovery, `folderLocation` for Pi Roam's own package), never from a caller's path.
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

/** The bound of a README, CHANGELOG or topic: the files plugin's text (`FILES_TEXT_MAX`, one method answer, 1 MiB). */
export const PLUGIN_TEXT_MAX = 1024 * 1024;

/** A topic's name: `docs/<topic>.md`, kebab case. */
const TOPIC = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * The location of a folder that is one plugin (or Pi Roam's own package), `dir` its real path (resolved by the caller).
 */
export function folderLocation(dir: string): PluginLocation {
	return { dir, makerDir: dir, layout: "directory" };
}

/**
 * Where `plugin`'s files are, as Chord's discovery found it: its folder (a real path: discovery resolves each repository
 * it lists) and its maker's folder beside its facet files, resolved here once (Chord joins `src/` as found, and it may be
 * a link). A maker's folder resolving outside the plugin's folder stays as found: its maker reads `outside`.
 */
export async function pluginLocation(plugin: Plugin): Promise<PluginLocation> {
	const facet = Object.values(plugin.facets)[0];
	const found = facet === undefined ? plugin.dir : dirname(facet);
	if (found === plugin.dir) return { dir: plugin.dir, makerDir: found, layout: plugin.layout };
	let makerDir: string;
	try {
		makerDir = await realpath(found);
	} catch (error) {
		// Can't be resolved (gone since discovery, a loop, no access): its reads answer as the reader finds it then.
		if (outOfDescriptors(error)) throw error;
		makerDir = found;
	}
	const inPlugin = makerDir === plugin.dir || inside(plugin.dir, makerDir);
	return { dir: plugin.dir, makerDir: inPlugin ? makerDir : found, layout: plugin.layout };
}

/** `file`'s metadata: opens, checks and closes its own descriptor. */
export async function statPluginFile(location: PluginLocation, file: PluginFile, context: Context): Promise<FileStat> {
	const found = await checkedPath(location, file);
	if (found.kind !== "path") return found;
	return statOf(found.path, context);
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
	if (found.kind !== "path") return found;
	return opened(found.path, context, (handle, stats) =>
		head === undefined ? wholeText(handle, stats, boundOf(file), context) : headText(handle, stats, head, context),
	);
}

/** A file's whole text, and the checked real path it was read at when it was read (server-side only). */
export type PluginTextAt = { readonly text: PluginText; readonly path: string | undefined };

/**
 * `file`'s whole text within its bound and the path it was read at, from one open descriptor: for a caller showing
 * both (the docs plugin, a path only under Work), without opening the file a second time for its path.
 */
export async function readPluginFileAt(
	location: PluginLocation,
	file: PluginFile,
	context: Context,
): Promise<PluginTextAt> {
	const found = await checkedPath(location, file);
	if (found.kind !== "path") return { text: found, path: undefined };
	const text = await opened(found.path, context, (handle, stats) => wholeText(handle, stats, boundOf(file), context));
	return { text, path: text.kind === "text" ? found.path : undefined };
}

/**
 * One of Pi Roam's own package files (`folderLocation` of Pi Roam's folder, never a plugin's) whole, as large as its
 * descriptor says when opened: Pi Roam ships it, so no plugin text's bound applies; its reader bounds what it answers
 * instead (the shipped docs read by section, `shipped-docs.ts`). Grown past that size while read: `too_large`.
 */
export async function readOwnFile(location: PluginLocation, file: PluginFile, context: Context): Promise<PluginTextAt> {
	const found = await checkedPath(location, file);
	if (found.kind !== "path") return { text: found, path: undefined };
	const text = await opened(found.path, context, (handle, stats) => wholeText(handle, stats, stats.size, context));
	return { text, path: text.kind === "text" ? found.path : undefined };
}

/** The topics of the plugin's `docs/`, by name, each with its `statPluginFile` outcome; a bad entry never fails it. */
export async function listPluginTopics(location: PluginLocation, context: Context): Promise<readonly TopicEntry[]> {
	const listed = await topicsIn(location, context);
	const entries: TopicEntry[] = [];
	for (const topic of listed.topics) {
		context.abortSignal?.throwIfAborted();
		entries.push({ topic, stat: await topicStat(listed.docs, topic, location, context) });
	}
	return entries;
}

/**
 * The names of the plugin's `docs/` topics, sorted, without opening any: what a caller showing them a page at a time
 * stats only for its page (`statPluginFile` with `{ kind: "topic", topic }`).
 */
export async function pluginTopicNames(location: PluginLocation, context: Context): Promise<readonly string[]> {
	return (await topicsIn(location, context)).topics;
}

/** The plugin's `docs/` (its checked real path) and its topics' names, sorted; none when it has no such folder. */
async function topicsIn(
	location: PluginLocation,
	context: Context,
): Promise<{ readonly docs: string; readonly topics: readonly string[] }> {
	if (location.layout === "file") return NO_TOPICS;
	const docs = await containedPath(location.dir, join(location.dir, "docs"));
	if (docs.kind !== "path") return NO_TOPICS;
	// Checked between the folder's resolve and its listing, as between a file's reads.
	context.abortSignal?.throwIfAborted();
	let names: string[];
	try {
		// `docs/` that is no directory fails here (`ENOTDIR`): no topics.
		names = await readdir(docs.path);
	} catch (error) {
		if (outOfDescriptors(error)) throw error;
		return NO_TOPICS;
	}
	const topics = names
		.filter((name) => name.endsWith(".md") && TOPIC.test(name.slice(0, -3)))
		.map((name) => name.slice(0, -3))
		.sort();
	return { docs: docs.path, topics };
}

/** No `docs/` folder: one value. */
const NO_TOPICS = { docs: "", topics: [] } as const;

/** Topic `topic` of the checked `docs/` folder `docs`: its real path contained in the plugin's folder, then its metadata. */
async function topicStat(docs: string, topic: string, location: PluginLocation, context: Context): Promise<FileStat> {
	const found = await containedPath(location.dir, join(docs, `${topic}.md`));
	return found.kind === "path" ? statOf(found.path, context) : found;
}

/** The metadata of the checked real path `path`, from its own descriptor. */
function statOf(path: string, context: Context): Promise<FileStat> {
	return opened(path, context, async (_handle, stats) => ({
		kind: "file",
		size: stats.size,
		mtimeMs: stats.mtimeMs,
		path,
	}));
}

/** The bound of `file`'s whole text: the manifest and maker are read before anything about the plugin is trusted. */
function boundOf(file: PluginFile): number {
	return file.kind === "manifest" || file.kind === "maker" ? MANIFEST_BOUNDS.file : PLUGIN_TEXT_MAX;
}

/** What stands in for a file that isn't shown: nothing there, or why not. */
type NotShown = Exclude<FileStat, { kind: "file" }>;

/** A file's real path once checked to lie inside its plugin's folder, or what stands instead. */
type Checked = { readonly kind: "path"; readonly path: string } | NotShown;

/** Nothing there: one value. */
const NONE: NotShown = { kind: "none" };

/** `file`'s real path under `location`, checked to lie inside its captured folder (the maker's for the maker). */
async function checkedPath(location: PluginLocation, file: PluginFile): Promise<Checked> {
	if (location.layout === "file") return NONE;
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
			if (!TOPIC.test(file.topic)) return NONE;
			// `docs/` itself is checked first: a link out of the folder never lists or reads a topic.
			const docs = await containedPath(location.dir, join(location.dir, "docs"));
			if (docs.kind !== "path") return docs;
			return containedPath(location.dir, join(docs.path, `${file.topic}.md`));
		}
	}
}

/** Outside its folder: one value. */
const OUTSIDE: NotShown = { kind: "unshown", why: "outside", bytes: null };

/** Can't be read: one value. */
const UNREADABLE: NotShown = { kind: "unshown", why: "unreadable", bytes: null };

/**
 * `path`'s real path (links and intermediate folders resolved) when it lies inside `folder`, the real path the location
 * captured: never resolved again, so a folder swapped for a link since doesn't move the boundary with it.
 */
async function containedPath(folder: string, path: string): Promise<Checked> {
	try {
		const real = await realpath(path);
		return inside(folder, real) ? { kind: "path", path: real } : OUTSIDE;
	} catch (error) {
		return failed(error);
	}
}

/**
 * Whether `path` lies inside directory `dir` (both absolute; not `dir` itself): Chord's discovery's `inside`, which
 * Chord's package doesn't export. A `..` component or another root leaves it, a name starting with `..` (`..generated`)
 * does not.
 */
function inside(dir: string, path: string): boolean {
	const rest = relative(dir, path);
	return rest !== "" && rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/** What an error of a filesystem call stands for: nothing there, or unreadable; out of descriptors is rethrown. */
function failed(error: unknown): NotShown {
	if (outOfDescriptors(error)) throw error;
	const code = (error as NodeJS.ErrnoException).code;
	return code === "ENOENT" || code === "ENOTDIR" ? NONE : UNREADABLE;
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
 * closes the descriptor whatever happens. A failure of the open, the use or the close is this file's (unreadable or
 * none); a context's end and running out of descriptors are rethrown.
 */
async function opened<T extends { readonly kind: string }>(
	path: string,
	context: Context,
	use: (handle: FileHandle, stats: Stats) => Promise<T>,
): Promise<T | NotShown> {
	try {
		const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
		let result: T | NotShown;
		try {
			const stats = await handle.stat();
			context.abortSignal?.throwIfAborted();
			result = stats.isFile() ? await use(handle, stats) : { kind: "unshown", why: "not_a_file", bytes: stats.size };
		} finally {
			await handle.close();
		}
		return result;
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw context.abortSignal.reason;
		return failed(error);
	}
}

/**
 * The whole text within `bound` bytes: at most the bound and one byte read, even if the file grows meanwhile. Past the
 * bound its size from the descriptor: the `fstat` taken at the open, or, when it grew past that, a fresh one.
 */
async function wholeText(handle: FileHandle, stats: Stats, bound: number, context: Context): Promise<PluginText> {
	const bytes = await readUpTo(handle, bound + 1, stats.size, context);
	if (bytes.length <= bound) return decoded(bytes, false);
	const size = bytes.length > stats.size ? (await handle.stat()).size : stats.size;
	return { kind: "unshown", why: "too_large", bytes: size };
}

/**
 * The first `head` bytes as text. One byte more is read to learn whether the head cut the file: only then is a valid
 * character cut at its end dropped; a file ending within the head is judged whole.
 */
async function headText(handle: FileHandle, stats: Stats, head: number, context: Context): Promise<PluginText> {
	const bytes = await readUpTo(handle, head + 1, stats.size, context);
	return bytes.length > head ? decoded(bytes.subarray(0, head), true) : decoded(bytes, false);
}

/**
 * `bytes` as text, or `not_utf8`. A cut text is decoded streaming and never flushed: a valid sequence left incomplete
 * at its end stays pending (dropped), an invalid one throws. A fresh decoder per text: a streaming one holds state.
 */
function decoded(bytes: Uint8Array, cut: boolean): PluginText {
	try {
		return { kind: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: cut }) };
	} catch {
		return { kind: "unshown", why: "not_utf8", bytes: null };
	}
}

/** How much one read step takes. */
const STEP = 64 * 1024;

/**
 * Reads at most `limit` bytes from the start, a step at a time, checking `context` between steps. The buffer starts at
 * the size `fstat` gave and one byte more, so a small file is read in one call: a short read once every byte of that
 * size is in is its end (Chord's `readOnce`); a short read before that is partial and reads on; a full buffer means it
 * grew, and the buffer grows within `limit`.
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
		const wanted = Math.min(STEP, buffer.length - total);
		const { bytesRead } = await handle.read(buffer, total, wanted, total);
		context.abortSignal?.throwIfAborted();
		total += bytesRead;
		if (bytesRead === 0 || (bytesRead < wanted && total >= size)) break;
	}
	return buffer.subarray(0, total);
}
