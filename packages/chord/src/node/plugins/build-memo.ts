// A build memo for a test harness (ERNDL-1586; decision "A build memo for test harnesses"): facet builds and base bundles
// kept across the plugin components and surfaces of one process, for plugins and base entries under the directories the
// harness names (a checkout, which tests never write: they edit copies). Production passes none: a server is one
// component per process, which keeps its latest build per facet already. A kept build is handed out only while it is
// current by the watcher's own rules and reads (`ContentReads`): every input's bytes, every directory holding one (its
// identity and its entries, a link's target included), the `package.json` files above them, the install tops' npm
// lockfiles. What those are compared with is read before the build (a walk of `under`, no timestamps), so a change made
// while esbuild resolved differs at the next check. Nothing failed is kept; one build per key at a time.

import { dirname, join, sep } from "node:path";
import { BACKGROUND_CONTEXT } from "../../context/index.ts";
import type { BaseInputs } from "./base-inputs.ts";
import { type BuildOptions, type BuiltFacet, inside } from "./build.ts";
import { type ContentRead, ContentReads, type Listing } from "./content-reads.ts";
import type { Plugin } from "./discover.ts";

/** What a build memo serves: plugins and base entries under these directories (real paths). */
export type BuildMemoOptions = { readonly under: readonly string[] };

/** A base bundle's request, as `buildBase` takes it: its key. */
export type BaseRequestKey = {
	readonly entry: string;
	readonly platform: string;
	readonly prefix: string;
	readonly resolution: { readonly conditions?: readonly string[]; readonly tsconfig?: string };
};

/** Builds kept across the plugin components and surfaces of one process: a test harness's (`createPlugins`' `memo`). */
export class BuildMemo {
	readonly #under: readonly string[];
	readonly #reads = new ContentReads();
	readonly #entries = new Map<string, Entry<unknown>>();
	/**
	 * The latest read or listing of each path a check made, with when it started (`#clock`): a check reuses one started
	 * after the check began, which shows the path as it is since then (a server's facets check at once and share their
	 * files); an older one is read again. One entry per path read, the checkout's files at most.
	 */
	readonly #latest = new Map<string, Latest>();
	/** Orders the checks' beginnings and the reads' starts. */
	#clock = 0;
	/** The walk of `under` under way: shared by the builds that start while it runs. */
	#walking: Promise<Walk> | undefined;

	constructor(options: BuildMemoOptions) {
		this.#under = options.under;
	}

	/** `build()`'s result for `plugin`'s facet of `kind` built with `options`, or a kept one that is still current. */
	facet(plugin: Plugin, kind: string, options: BuildOptions, build: () => Promise<BuiltFacet>): Promise<BuiltFacet> {
		if (!this.#serves(plugin.dir)) return build();
		const key = `facet\0${JSON.stringify([
			plugin.name,
			plugin.dir,
			plugin.root,
			plugin.repo,
			plugin.layout,
			plugin.facets[kind],
			plugin.package,
			kind,
			options.platform,
			options.hostPackages,
			options.api,
			options.publicPath,
			linkedRepositories(plugin, options),
		])}`;
		return this.#lookup(key, build, (built) => (built.kind === "script" ? usedBy(built) : undefined));
	}

	/** `build()`'s base bundle for `request`, or a kept one that is still current. */
	base<B extends { readonly inputs: BaseInputs }>(request: BaseRequestKey, build: () => Promise<B>): Promise<B> {
		if (!this.#serves(request.entry)) return build();
		const key = `base\0${JSON.stringify([request.entry, request.platform, request.prefix, request.resolution])}`;
		return this.#lookup(key, build, (bundle) => ({ files: [...bundle.inputs], tops: [], links: [] }));
	}

	/** Whether `path` lies under one of the memo's directories. */
	#serves(path: string): boolean {
		return this.#under.some((dir) => dir === path || inside(dir, path));
	}

	/**
	 * The kept result of `key` while it is current; else `build()`'s, kept when `used` says what it used and all of it lies
	 * in the walk taken before it. A build under way is joined; one that rejects (its owner's context ended) leaves the
	 * joiner to build itself.
	 */
	async #lookup<T>(key: string, build: () => Promise<T>, used: (result: T) => Used | undefined): Promise<T> {
		const entry = this.#entries.get(key) as Entry<T> | undefined;
		if (entry?.kind === "building") {
			const joined = await entry.result.then(
				(result) => ({ kind: "built", result }) as const,
				() => ({ kind: "rejected" }) as const,
			);
			if (joined.kind === "rejected") return this.#build(key, build, used);
			if (this.#entries.get(key)?.kind === "kept") return this.#lookup(key, build, used);
			return joined.result;
		}
		if (entry?.kind === "kept" && (await this.#current(entry.record))) return entry.result;
		return this.#build(key, build, used);
	}

	/** Builds `key` after a walk of `under`, kept while it builds (joined) and after, when what it used is in the walk. */
	async #build<T>(key: string, build: () => Promise<T>, used: (result: T) => Used | undefined): Promise<T> {
		const walk = this.#walk();
		const result = walk.then(() => build());
		const building: Entry<T> = { kind: "building", result };
		this.#entries.set(key, building);
		try {
			const built = await result;
			const usedNow = used(built);
			const record = usedNow === undefined ? undefined : recordOf(usedNow, await walk);
			if (this.#entries.get(key) === building) {
				if (record === undefined) this.#entries.delete(key);
				else this.#entries.set(key, { kind: "kept", result: built, record });
			}
			return built;
		} catch (error) {
			if (this.#entries.get(key) === building) this.#entries.delete(key);
			throw error;
		}
	}

	/** Whether everything `record` compares is as it was: any difference, or a read without an answer, is "no". */
	async #current(record: Compared): Promise<boolean> {
		const since = ++this.#clock;
		const files = [...record.files].map(async ([path, hash]) => {
			const read = (await this.#since(since, `f${path}`, () =>
				this.#reads.read(path, BACKGROUND_CONTEXT),
			)) as ContentRead;
			return hash === undefined ? read.kind === "gone" : read.kind === "bytes" && read.hash === hash;
		});
		const directories = [...record.directories].map(async ([path, seen]) => {
			const listing = (await this.#since(since, `d${path}`, () =>
				this.#reads.list(path, BACKGROUND_CONTEXT),
			)) as Listing;
			return listing.kind === "listed" && sameListing(listing, seen);
		});
		return (await Promise.all([...files, ...directories])).every(Boolean);
	}

	/**
	 * The latest read of `key` if it starts after `since` (it has not started yet, or started after); else a new read,
	 * now the latest. A new read starts on the next turn of the event loop, so the checks begun in this turn (a server's
	 * facets, checked from one loop) share it.
	 */
	#since<T extends ContentRead | Listing | undefined>(since: number, key: string, read: () => Promise<T>): Promise<T> {
		const latest = this.#latest.get(key);
		if (latest !== undefined && (latest.started === undefined || latest.started > since))
			return latest.read as Promise<T>;
		const { promise, resolve } = Promise.withResolvers<ContentRead | Listing | undefined>();
		const entry: Latest = { started: undefined, read: promise };
		setImmediate(() => {
			entry.started = ++this.#clock;
			resolve(read());
		});
		this.#latest.set(key, entry);
		return entry.read as Promise<T>;
	}

	/** The walk of `under`: the one under way, or a new one. */
	#walk(): Promise<Walk> {
		this.#walking ??= walkUnder(this.#under, this.#reads).finally(() => {
			this.#walking = undefined;
		});
		return this.#walking;
	}
}

/** A path's latest read: when it started (`undefined` until it does), and what it gives. */
type Latest = { started: number | undefined; read: Promise<ContentRead | Listing | undefined> };

/** A kept build, or one under way. */
type Entry<T> =
	| { readonly kind: "building"; readonly result: Promise<T> }
	| { readonly kind: "kept"; readonly result: T; readonly record: Compared };

/** What a build used: its files with their hashes, its install tops and the links it went through. */
type Used = {
	readonly files: readonly (readonly [string, string])[];
	readonly tops: readonly string[];
	readonly links: readonly string[];
};

/** What a kept build is compared with: files by path (a hash, or `undefined`: not there) and directories' listings. */
type Compared = {
	readonly files: ReadonlyMap<string, string | undefined>;
	readonly directories: ReadonlyMap<string, Listed>;
};

/** A listing that found its directory. */
type Listed = Extract<Listing, { readonly kind: "listed" }>;

/**
 * A walk of a memo's directories, taken before a build: each directory's listing (`node_modules` and `.git` not
 * entered, as the watcher leaves them), and each `package.json` and npm lockfile (`node_modules/.package-lock.json`) in
 * them, read.
 */
type Walk = { readonly directories: ReadonlyMap<string, Listed>; readonly files: ReadonlyMap<string, ContentRead> };

/** What the build of a facet used. */
function usedBy(built: Extract<BuiltFacet, { readonly kind: "script" }>): Used {
	return { files: built.inputs.map(({ file, hash }) => [file, hash] as const), tops: built.tops, links: built.links };
}

/**
 * The record of `used` from `walk`: each file's hash as built; from the walk, every directory from a file's (or a link's)
 * up to the walked directory it lies in, with the `package.json` files in them, and each install top's lockfile. A file
 * under an install top's `node_modules` is compared by that top's lockfile only, as the watcher never reads
 * `node_modules` (a package changes by an install, which rewrites the lockfile).
 * `undefined` when anything lies outside the walk: such a build is not kept.
 */
function recordOf(used: Used, walk: Walk): Compared | undefined {
	const files = new Map<string, string | undefined>();
	const directories = new Map<string, Listed>();
	const lockfiles = new Set<string>();
	/** Adds `dir` and every walked directory above it; `false` when `dir` is not in the walk. */
	const climb = (dir: string): boolean => {
		if (!walk.directories.has(dir)) return false;
		for (let at = dir; walk.directories.has(at); at = dirname(at)) {
			if (directories.has(at)) break;
			const listing = walk.directories.get(at)!;
			directories.set(at, listing);
			if (listing.entries.has("package.json"))
				files.set(join(at, "package.json"), hashOf(walk, join(at, "package.json")));
			if (at === dirname(at)) break;
		}
		return true;
	};
	for (const [file, hash] of used.files) {
		const top = installTopOf(file);
		if (top !== undefined) lockfiles.add(top);
		else if (climb(dirname(file))) files.set(file, hash);
		else return undefined;
	}
	for (const link of used.links) if (!climb(dirname(link))) return undefined;
	for (const top of [...used.tops, ...lockfiles]) {
		if (!climb(top)) return undefined;
		const lockfile = join(top, "node_modules", ".package-lock.json");
		files.set(lockfile, hashOf(walk, lockfile));
	}
	return { files, directories };
}

/** The hash the walk read of `path`; `undefined` when it found nothing there. */
function hashOf(walk: Walk, path: string): string | undefined {
	const read = walk.files.get(path);
	return read?.kind === "bytes" ? read.hash : undefined;
}

/** The directory whose `node_modules` holds `file`, or `undefined` for a file outside every `node_modules`. */
function installTopOf(file: string): string | undefined {
	const at = file.lastIndexOf(`${sep}node_modules${sep}`);
	return at < 0 ? undefined : file.slice(0, at);
}

/**
 * Walks `under`: every directory listed (never through a link), `node_modules` and `.git` not entered, each
 * `package.json` and each `node_modules/.package-lock.json` beside a listed `node_modules` read. A listing or read without
 * an answer leaves its path out (a build using it is not kept).
 */
async function walkUnder(under: readonly string[], reads: ContentReads): Promise<Walk> {
	const directories = new Map<string, Listed>();
	const files = new Map<string, ContentRead>();
	const visit = async (dir: string): Promise<void> => {
		const listing = await reads.list(dir, BACKGROUND_CONTEXT);
		if (listing?.kind !== "listed") return;
		directories.set(dir, listing);
		const reading: Promise<void>[] = [];
		const read = async (path: string) => {
			const answer = await reads.read(path, BACKGROUND_CONTEXT);
			if (answer !== undefined && answer.kind !== "unknown") files.set(path, answer);
		};
		if (listing.entries.has("package.json")) reading.push(read(join(dir, "package.json")));
		if (listing.directories.has("node_modules")) reading.push(read(join(dir, "node_modules", ".package-lock.json")));
		for (const name of listing.directories) {
			if (name !== "node_modules" && name !== ".git") reading.push(visit(join(dir, name)));
		}
		await Promise.all(reading);
	};
	await Promise.all(under.map(visit));
	return { directories, files };
}

/** Whether two listings of a directory show the same directory with the same entries (a link's target included). */
function sameListing(a: Listed, b: Listed): boolean {
	if (a.identity !== b.identity || a.entries.size !== b.entries.size) return false;
	for (const [name, target] of a.entries) if (b.entries.get(name) !== target) return false;
	return true;
}

/** The repositories linked into `plugin`'s root (the build copies their files as the root's): sorted. */
function linkedRepositories(plugin: Plugin, options: BuildOptions): string[] {
	const repos = (options.plugins ?? [])
		.filter(({ root, repo, layout }) => root === plugin.root && layout === "directory" && !inside(root, repo))
		.map(({ repo }) => repo);
	return [...new Set(repos)].sort();
}
