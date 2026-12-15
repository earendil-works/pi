// A facet build cache for test harnesses (decision "A facet build cache for test harnesses"): the facets a test run's
// processes build for plugins of the run's own checkout, kept in the run's own directory, so every test server and test
// process of the run takes a facet another one built. Only a caller that passes one uses it (a test harness); production
// builds every facet. Its contract, as the build memo's: the directories it is given (`under`: a checkout) do not
// change while the run runs; tests edit copies, never the checkout. So only a plugin whose root, folder, repository,
// linked repositories and API files lie there is kept and taken, by its absolute paths; any other (a test's copy, a
// root it made) is built every time. A kept facet is taken when its key matches (the facet kind, the build options, the
// plugin as discovery found it, Node's and esbuild's versions) and every file its build read is still that regular file,
// through no link, holding the bytes it read: an edit the contract rules out then misses rather than answers stale.
// A failed build, and one that went through a link or bundled a package, are never kept (everything else a build reads
// lies in its root, its linked repositories or the API's files, all in `under`). The cache's own file system failures
// are misses (a read, a listing, a hash) or keep nothing (a write): a lookup answers what the build answers.

import { lstat, mkdir, readdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { version as esbuildVersion } from "esbuild";
import { awaitWithContext, type Context } from "../../context/index.ts";
import { contentHash } from "./base-inputs.ts";
import { type BuildOptions, type BuiltFacet, buildFacet, linkedRepositories } from "./build.ts";
import { type Plugin, within } from "./discover.ts";

/** What a facet cache takes. */
export type FacetCacheOptions = {
	/** The run's own directory (made for the run, removed after it). */
	readonly dir: string;
	/** The directories the run never changes (a checkout): only their plugins' facets are kept and taken. */
	readonly under: readonly string[];
};

/** A successful build. */
type Script = Extract<BuiltFacet, { readonly kind: "script" }>;

/** A kept facet as stored: the build, its assets in base64. */
type Kept = Omit<Script, "assets"> & { readonly assets: readonly { name: string; bytes: string }[] };

/** How a kept facet's file name ends: anything else in a key's folder (a file being written) is none. */
const KEPT = ".json";

/** The facets a test run builds for its checkout's plugins, kept on disk for every process of the run. */
export class FacetCache {
	readonly #dir: string;
	readonly #under: readonly string[];
	/** The kept facets this process read or wrote, by key, each by its file's name. */
	readonly #kept = new Map<string, Map<string, Kept>>();
	/** The builds under way in this process, by key: a lookup of the same key waits for it, then looks again. */
	readonly #building = new Map<string, Promise<void>>();

	constructor(options: FacetCacheOptions) {
		this.#dir = options.dir;
		this.#under = options.under;
	}

	/**
	 * `plugin`'s facet of `kind` as `buildFacet` makes it with `options`: a kept one when one fits, else a new build, kept
	 * when it may be. A plugin outside the run's unchanging directories is built every time. Waits no longer than
	 * `context` for a build of the same key this process started. Every call gets its own object.
	 */
	async facet(plugin: Plugin, kind: string, options: BuildOptions, context: Context): Promise<BuiltFacet> {
		if (!this.#unchanging(plugin, options)) return buildFacet(plugin, kind, options, context);
		const key = keyOf(plugin, kind, options);
		for (;;) {
			const kept = await this.#take(key);
			if (kept !== undefined) return kept;
			const building = this.#building.get(key);
			if (building === undefined) return this.#build(key, plugin, kind, options, context);
			await awaitWithContext(building, context);
		}
	}

	/** Whether every place `plugin`'s build may read from lies in the run's unchanging directories. */
	#unchanging(plugin: Plugin, options: BuildOptions): boolean {
		const places = [plugin.root, plugin.dir, plugin.repo, ...linkedRepositories(plugin, options)];
		const files = options.api?.files;
		if (files !== undefined) places.push(files.dir);
		if (options.hostExports !== undefined) places.push(options.hostExports.resolution.dir);
		return places.every((place) => this.#under.some((dir) => within(dir, place)));
	}

	/** A kept facet of `key` that fits now (`fits`), as a new object; `undefined` when none does. */
	async #take(key: string): Promise<BuiltFacet | undefined> {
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
				each = await readKept(join(this.#dir, key, name));
				if (each === undefined) continue;
				kept.set(name, each);
			}
			if (await fits(each)) return builtOf(each);
		}
		return undefined;
	}

	/** Builds `key`'s facet, which lookups of the key in this process wait for, and keeps a successful one it may keep. */
	async #build(
		key: string,
		plugin: Plugin,
		kind: string,
		options: BuildOptions,
		context: Context,
	): Promise<BuiltFacet> {
		const ended = Promise.withResolvers<void>();
		this.#building.set(key, ended.promise);
		try {
			const built = await buildFacet(plugin, kind, options, context);
			// Its fit checks files, not the links on their way; installed packages are not compared: neither is kept.
			if (built.kind === "script" && built.links.length === 0 && built.tops.length === 0)
				await this.#write(key, built);
			return built;
		} finally {
			this.#building.delete(key);
			ended.resolve();
		}
	}

	/**
	 * Writes `built` under `key` (a whole file or none: written aside, then renamed) and keeps it in memory. A write that
	 * fails (the run's directory gone at the run's end, or not writable) keeps nothing: the build is answered all the same.
	 */
	async #write(key: string, built: Script): Promise<void> {
		const kept: Kept = { ...built, assets: built.assets.map(({ name, bytes }) => ({ name, bytes: base64(bytes) })) };
		const text = JSON.stringify(kept);
		const name = `${contentHash(Buffer.from(text))}${KEPT}`;
		const dir = join(this.#dir, key);
		try {
			// Not recursive: a run's directory removed (the run ended or was stopped) is never made again.
			await mkdir(dir).catch((error: NodeJS.ErrnoException) => {
				if (error.code !== "EEXIST") throw error;
			});
			const aside = join(dir, `${name}.${process.pid}.${crypto.randomUUID()}.tmp`);
			await writeFile(aside, text);
			await rename(aside, join(dir, name));
		} catch {
			return;
		}
		// `#take` made the key's map before any build of it.
		this.#kept.get(key)!.set(name, kept);
	}
}

/**
 * The key of `plugin`'s facet of `kind` built with `options`: what a build depends on besides the files it read, by
 * absolute paths (no kept facet serves another place).
 */
function keyOf(plugin: Plugin, kind: string, options: BuildOptions): string {
	const { api } = options;
	const files = api?.files;
	const parts = [
		process.version,
		esbuildVersion,
		kind,
		options.platform,
		options.hostPackages,
		options.publicPath ?? "/",
		api === undefined ? null : [api.name, api.versions],
		files === undefined ? null : [files.dir, files.modules, files.conditions ?? []],
		// Checked against the host packages' names, where they are read; or not checked.
		options.hostExports?.resolution ?? null,
		linkedRepositories(plugin, options),
		plugin.name,
		plugin.layout,
		plugin.root,
		plugin.dir,
		plugin.repo,
		plugin.facets[kind] ?? null,
		plugin.package ?? null,
	];
	return contentHash(Buffer.from(JSON.stringify(parts)));
}

/** Whether every file `kept`'s build read is still that regular file, through no link, holding the bytes it read. */
async function fits(kept: Kept): Promise<boolean> {
	for (const { file, hash } of kept.inputs) if ((await hashOf(file)) !== hash) return false;
	return true;
}

/** `kept` as a build: a new object, its assets' bytes decoded. */
function builtOf(kept: Kept): BuiltFacet {
	return {
		...kept,
		assets: kept.assets.map(({ name, bytes }) => ({ name, bytes: new Uint8Array(Buffer.from(bytes, "base64")) })),
	};
}

/**
 * The hash of the bytes of file `path` (`contentHash`) when it is a regular file reached through no link (its real path
 * is itself); `undefined` when it is gone, another kind, reached through a link, or can't be read (the build then reports
 * its own failure).
 */
async function hashOf(path: string): Promise<string | undefined> {
	try {
		if ((await realpath(path)) !== path || !(await lstat(path)).isFile()) return undefined;
		return contentHash(await readFile(path));
	} catch {
		return undefined;
	}
}

/**
 * The kept facet in file `path`; `undefined` when it can't be read or holds no JSON (the run's own file, never another's:
 * a miss, never an error).
 */
async function readKept(path: string): Promise<Kept | undefined> {
	try {
		return JSON.parse(await readFile(path, "utf8")) as Kept;
	} catch {
		return undefined;
	}
}

/** The names in directory `dir`; none when it can't be listed (gone, or not readable): a miss, never an error. */
async function namesOf(dir: string): Promise<string[]> {
	try {
		return await readdir(dir);
	} catch {
		return [];
	}
}

/** `bytes` in base64. */
function base64(bytes: Uint8Array): string {
	return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}
