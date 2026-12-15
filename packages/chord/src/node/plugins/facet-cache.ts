// A facet build cache for test harnesses (decision "A facet build cache for test harnesses"): the facets a test run's
// processes build, kept in the run's own directory, so every test server and test process of the run takes a facet
// another one built. Only a caller that passes one uses it (a test harness); production builds every facet. A kept
// facet is taken only when the record production's watcher compares to call a running build current (decision "One file
// watcher: changed is what differs from what runs") holds at the plugin's place now: every file the build read holds
// the bytes it read, every directory outside the plugin's folder one of those files lies in (and an `index.*` file's
// parent) lists the same names, and the plugin's folder holds the same files. Everything else a build depends on is the
// key: the facet kind, the build options, the plugin as discovery found it (relative to its root), the repositories
// linked into its root, Node's and esbuild's versions. A facet whose build went through a link or bundled a package is
// never kept. What neither covers (Chord's own code, a manifest or tsconfig above the plugin's root) is the run's
// contract, as for `BuildMemo`: unchanged while the run runs. A facet built in a root that shares no directory with the
// app's API files is taken for the same plugin in another root (a test's copy), its paths moved there, when every path
// its script and stylesheet name relative to the plugin's folder stays the same: the build there makes the same output.

import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { version as esbuildVersion } from "esbuild";
import { awaitWithContext, type Context } from "../../context/index.ts";
import { ignored } from "../files/file-targets.ts";
import { contentHash } from "./base-inputs.ts";
import { type BuildOptions, type BuiltFacet, linkedRepositories } from "./build.ts";
import { type Plugin, within } from "./discover.ts";
import { directoriesOf } from "./running-records.ts";

/** What a facet cache takes: its directory, the run's own (made for the run, removed after it). */
export type FacetCacheOptions = { readonly dir: string };

/** A successful build. */
type Script = Extract<BuiltFacet, { readonly kind: "script" }>;

/** A kept facet as stored: where it was built, the build (its assets in base64), and what the build saw. */
type Kept = {
	/** The plugin's root where it was built (a real path). */
	readonly root: string;
	/** The plugin's folder there. */
	readonly dir: string;
	readonly built: Omit<Script, "assets"> & { readonly assets: readonly { name: string; bytes: string }[] };
	/** The plugin folder's entries but its directories, relative to it, sorted; none for a single-file plugin. */
	readonly folder: readonly string[] | undefined;
	/** Each directory a copied file lies in (and an `index.*` file's parent), with its names, sorted. */
	readonly listings: readonly { readonly dir: string; readonly names: readonly string[] }[];
	/** The paths the script's and the stylesheet's source maps name, relative to the plugin's folder. */
	readonly sources: readonly string[];
};

/** How a kept facet's file name ends: anything else in a key's folder (a file being written) is none. */
const KEPT = ".json";

/** The facets a test run builds, kept on disk for every process of the run (a test harness's). */
export class FacetCache {
	readonly #dir: string;
	/** The kept facets this process read or wrote, by key, each by its file's name. */
	readonly #kept = new Map<string, Map<string, Kept>>();
	/** The builds under way in this process, by key: a lookup of the same key waits for it, then looks again. */
	readonly #building = new Map<string, Promise<void>>();

	constructor(options: FacetCacheOptions) {
		this.#dir = options.dir;
	}

	/**
	 * `plugin`'s facet of `kind` as `build()` (its `buildFacet` with `options`) makes it: a kept one when one fits the
	 * plugin's place now, else `build()`'s, kept when it may be. Waits no longer than `context` for a build of the same
	 * key this process started. Every call gets its own object.
	 */
	async facet(
		plugin: Plugin,
		kind: string,
		options: BuildOptions,
		build: () => Promise<BuiltFacet>,
		context: Context,
	): Promise<BuiltFacet> {
		if (plugin.facets[kind] === undefined) return build();
		const key = keyOf(plugin, kind, options);
		for (;;) {
			const kept = await this.#take(key, plugin);
			if (kept !== undefined) return kept;
			const building = this.#building.get(key);
			if (building === undefined) return this.#build(key, plugin, options, build);
			await awaitWithContext(building, context);
		}
	}

	/** A kept facet of `key` that fits `plugin` now, moved to its place; `undefined` when none does. */
	async #take(key: string, plugin: Plugin): Promise<BuiltFacet | undefined> {
		let kept = this.#kept.get(key);
		if (kept === undefined) {
			kept = new Map();
			this.#kept.set(key, kept);
		}
		// Every lookup lists the key's folder: other processes of the run keep facets too.
		for (const name of await namesOf(join(this.#dir, key))) {
			// A file being written by another process is no kept facet yet.
			if (!name.endsWith(KEPT)) continue;
			let each = kept.get(name);
			if (each === undefined) {
				each = JSON.parse(await readFile(join(this.#dir, key, name), "utf8")) as Kept;
				kept.set(name, each);
			}
			const moved = movedTo(each, plugin);
			if (await fits(each, moved, plugin)) return builtAt(each, moved);
		}
		return undefined;
	}

	/**
	 * Builds `key`'s facet, which lookups of the key in this process wait for, and keeps a successful one whose build saw
	 * what its record says: the trees it may copy from listed before it, the same after it.
	 */
	async #build(
		key: string,
		plugin: Plugin,
		options: BuildOptions,
		build: () => Promise<BuiltFacet>,
	): Promise<BuiltFacet> {
		const ended = Promise.withResolvers<void>();
		this.#building.set(key, ended.promise);
		try {
			const trees = [plugin.root, ...linkedRepositories(plugin, options)];
			const before = await listTrees(trees);
			const built = await build();
			if (built.kind === "script") {
				const kept = await keptOf(plugin, built, trees, before);
				if (kept !== undefined) await this.#write(key, kept);
			}
			return built;
		} finally {
			this.#building.delete(key);
			ended.resolve();
		}
	}

	/** Writes `kept` under `key` (a whole file or none: written aside, then renamed) and keeps it in memory. */
	async #write(key: string, kept: Kept): Promise<void> {
		const text = JSON.stringify(kept);
		const name = `${contentHash(Buffer.from(text))}${KEPT}`;
		const dir = join(this.#dir, key);
		await mkdir(dir, { recursive: true });
		const aside = join(dir, `${name}.${process.pid}.${crypto.randomUUID()}.tmp`);
		await writeFile(aside, text);
		await rename(aside, join(dir, name));
		this.#kept.get(key)?.set(name, kept);
	}
}

/**
 * The key of `plugin`'s facet of `kind` built with `options`: what a build depends on besides the files its record
 * names, its paths relative to the plugin's root; the root itself when it shares a directory with the API's files (a
 * path moved from it could be an API file, which stays where it is). The facet file is the record's: discovery takes a
 * directory plugin's from its folder's files, and a single-file plugin's file is an input.
 */
function keyOf(plugin: Plugin, kind: string, options: BuildOptions): string {
	const { api } = options;
	const files = api?.files;
	const place = files !== undefined && overlap(plugin.root, files.dir) ? plugin.root : null;
	const fromRoot = (path: string) => relative(plugin.root, path);
	const pkg = plugin.package;
	const parts = [
		process.version,
		esbuildVersion,
		kind,
		options.platform,
		options.hostPackages,
		options.publicPath ?? "/",
		api === undefined ? null : [api.name, api.versions],
		files === undefined ? null : [files.dir, files.modules, files.conditions ?? []],
		linkedRepositories(plugin, options),
		place,
		plugin.name,
		plugin.layout,
		fromRoot(plugin.dir),
		fromRoot(plugin.repo),
		pkg === undefined ? null : [fromRoot(pkg.dir), fromRoot(pkg.top), pkg.dependencies, pkg.external, pkg.hash],
	];
	return contentHash(Buffer.from(JSON.stringify(parts)));
}

/** Whether one of two directories is or lies inside the other. */
function overlap(a: string, b: string): boolean {
	return within(a, b) || within(b, a);
}

/** `kept`'s paths moved to `plugin`'s root: a path inside the root it was built in to the same place in this one. */
function movedTo(kept: Kept, plugin: Plugin): (path: string) => string {
	if (kept.root === plugin.root) return (path) => path;
	return (path) => (within(kept.root, path) ? join(plugin.root, relative(kept.root, path)) : path);
}

/**
 * Whether `kept`, its paths moved by `move`, fits `plugin` now: every path its output names relative to the folder stays
 * the same there, its folder holds the same files, each listed directory the same names, each file it read the same
 * bytes.
 */
async function fits(kept: Kept, move: (path: string) => string, plugin: Plugin): Promise<boolean> {
	for (const source of kept.sources)
		if (relative(plugin.dir, move(resolve(kept.dir, source))) !== source) return false;
	if (kept.folder !== undefined && !sameNames(kept.folder, await filesUnder(plugin.dir))) return false;
	for (const { dir, names } of kept.listings) if (!sameNames(names, await namesOf(move(dir)))) return false;
	for (const { file, hash } of kept.built.inputs) if ((await hashOf(move(file))) !== hash) return false;
	return true;
}

/** `kept`'s build with its paths moved by `move`: a new object. */
function builtAt(kept: Kept, move: (path: string) => string): BuiltFacet {
	const { built } = kept;
	return {
		...built,
		inputs: built.inputs.map(({ file, hash }) => ({ file: move(file), hash })),
		copied: built.copied.map(move),
		assets: built.assets.map(({ name, bytes }) => ({ name, bytes: new Uint8Array(Buffer.from(bytes, "base64")) })),
	};
}

/**
 * What `built` of `plugin` keeps, when it may be kept: a build that went through no link and bundled no package, whose
 * folder and listed directories inside `trees` (the root, its linked repositories) are as `before` (listed before the
 * build) had them. A directory outside them (the API's files) is listed after the build: the run's contract.
 */
async function keptOf(
	plugin: Plugin,
	built: Script,
	trees: readonly string[],
	before: ReadonlyMap<string, readonly string[]>,
): Promise<Kept | undefined> {
	if (built.links.length > 0 || built.tops.length > 0) return undefined;
	const listings: { dir: string; names: string[] }[] = [];
	for (const dir of directoriesOf(built.copied)) {
		const names = await namesOf(dir);
		const listed = trees.some((tree) => within(tree, dir) && !ignored(relative(tree, dir)));
		if (listed && !sameNames(before.get(dir) ?? [], names)) return undefined;
		listings.push({ dir, names });
	}
	let folder: string[] | undefined;
	if (plugin.layout === "directory") {
		folder = await filesUnder(plugin.dir);
		if (!sameNames(folder, filesIn(before, plugin.dir))) return undefined;
	}
	return {
		root: plugin.root,
		dir: plugin.dir,
		built: { ...built, assets: built.assets.map(({ name, bytes }) => ({ name, bytes: base64(bytes) })) },
		folder,
		listings,
		sources: [...mapSources(built.source), ...(built.css === undefined ? [] : mapSources(built.css.text))],
	};
}

/** The names in every directory of `trees` (`node_modules` and `.git` not listed), sorted, by directory. */
async function listTrees(trees: readonly string[]): Promise<Map<string, string[]>> {
	const listed = new Map<string, string[]>();
	const visit = async (dir: string): Promise<void> => {
		const entries = await readdir(dir, { withFileTypes: true });
		listed.set(dir, entries.map(({ name }) => name).sort());
		for (const entry of entries) {
			if (entry.isDirectory() && !ignored(entry.name)) await visit(join(dir, entry.name));
		}
	};
	for (const tree of trees) await visit(tree);
	return listed;
}

/**
 * Every entry under directory `dir` but its directories (a directory not listed, `node_modules` or `.git`, counts as
 * an entry), relative to it, sorted, as `listed` has them.
 */
function filesIn(listed: ReadonlyMap<string, readonly string[]>, dir: string): string[] {
	const files: string[] = [];
	const walk = (at: string): void => {
		for (const name of listed.get(at) ?? []) {
			const path = join(at, name);
			if (listed.has(path)) walk(path);
			else files.push(relative(dir, path));
		}
	};
	walk(dir);
	return files.sort();
}

/** `filesIn` of directory `dir` as it is now. */
async function filesUnder(dir: string): Promise<string[]> {
	return filesIn(await listTrees([dir]), dir);
}

/** The names in directory `dir`, sorted; none when it is gone. */
async function namesOf(dir: string): Promise<string[]> {
	try {
		return (await readdir(dir)).sort();
	} catch (error) {
		if (isGone(error)) return [];
		throw error;
	}
}

/** The hash of file `path`'s bytes (`contentHash`); `undefined` when it is gone or no file. */
async function hashOf(path: string): Promise<string | undefined> {
	try {
		return contentHash(await readFile(path));
	} catch (error) {
		if (isGone(error) || (error as NodeJS.ErrnoException).code === "EISDIR") return undefined;
		throw error;
	}
}

/** Whether a file system call failed because its path is gone (or a file stands where a directory was). */
function isGone(error: unknown): boolean {
	const code = (error as NodeJS.ErrnoException).code;
	return code === "ENOENT" || code === "ENOTDIR";
}

/** Whether two sorted lists of names are the same. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, index) => name === b[index]);
}

/** The paths the inline source map at the end of `text` names (a script's or a stylesheet's); none without one. */
function mapSources(text: string): string[] {
	const map = INLINE_MAP.exec(text);
	if (map === null) return [];
	return (JSON.parse(Buffer.from(map[1]!, "base64").toString("utf8")) as { sources: string[] }).sources;
}

/** An inline source map esbuild appends: `//# sourceMappingURL=…` to a script, `/*# sourceMappingURL=… *\/` to CSS. */
const INLINE_MAP = /sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)\s*(?:\*\/\s*)?$/;

/** `bytes` in base64. */
function base64(bytes: Uint8Array): string {
	return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}
