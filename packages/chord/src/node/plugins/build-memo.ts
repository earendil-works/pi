// A build memo for a test harness (ERNDL-1586; decision "A build memo for test harnesses"): facet builds and base bundles
// kept across the plugin components and surfaces of one process, for plugins and base entries under the directories the
// harness names (a checkout, which tests never write: they edit copies). Production passes none: a server is one
// component per process, which keeps its latest build per facet already. A kept build is handed out only while the
// region its resolution could consult is as it was before it was built, read the watcher's way (`ContentReads`): every
// directory of the region by identity and entries (kind, link target), its `package.json` files, each install top's
// `node_modules` (its listing and its scopes', the workspace links) and npm lockfile, and the build's inputs' bytes. A
// facet's region is its root's tree and the repositories linked into it; a base's, all of `under`. What it compares with
// is read before the build (a walk, no timestamps), so a change made during the build differs at the next check. Two
// edits within one build that leave the region as it was (a save and its revert) are not seen. One build per slot at a
// time; failures never kept; one kept build per slot (a newer one replaces it).

import { dirname, join, sep } from "node:path";
import { awaitWithContext, BACKGROUND_CONTEXT, type Context } from "../../context/index.ts";
import type { BaseInputs } from "./base-inputs.ts";
import { type BuildOptions, type BuiltFacet, inside, linkedRepositories } from "./build.ts";
import { type ContentRead, ContentReads, type Listing } from "./content-reads.ts";
import type { Plugin } from "./discover.ts";
import { changedEntries, type Listed } from "./fingerprints.ts";

/** What a build memo serves: plugins and base entries under these directories (real paths). */
export type BuildMemoOptions = { readonly under: readonly string[] };

/**
 * A base bundle's request as `buildBase` takes it, its conditions resolved (the surface's, or its process's): the
 * surfaces' `BaseResolution` and platform, restated here since the plugins component does not import the surfaces.
 */
export type BaseRequest = {
	readonly entry: string;
	readonly platform: "browser" | "sandbox";
	readonly prefix: string;
	readonly resolution: { readonly conditions: readonly string[]; readonly tsconfig?: string };
};

/** Builds kept across the plugin components and surfaces of one process: a test harness's (`createPlugins`' `memo`). */
export class BuildMemo {
	readonly #under: readonly string[];
	readonly #reads = new ContentReads();
	/** Each slot's kept build or build under way. */
	readonly #slots = new Map<string, Slot>();
	/** Reads asked for that have not started: shared by every check asking before they start (the next turn). */
	readonly #files = new Map<string, Promise<ContentRead | undefined>>();
	readonly #listings = new Map<string, Promise<Listing | undefined>>();
	/** The walk of `under` asked for that has not started: shared by the builds asking before it starts. */
	#walk: Promise<Walk> | undefined;

	constructor(options: BuildMemoOptions) {
		this.#under = options.under;
	}

	/**
	 * `build()`'s result for `plugin`'s facet of `kind` built with `options`, or a kept one that is still current; waits
	 * no longer than `context`.
	 */
	async facet(
		plugin: Plugin,
		kind: string,
		options: BuildOptions,
		build: () => Promise<BuiltFacet>,
		context: Context,
	): Promise<BuiltFacet> {
		if (!this.#serves(plugin.dir)) return build();
		const linked = linkedRepositories(plugin, options.plugins ?? []);
		// The slot: what the build is of (one kept build each); the identity: what a newer discovery may change in it.
		const slot = JSON.stringify([
			"facet",
			plugin.name,
			plugin.dir,
			plugin.root,
			plugin.repo,
			plugin.layout,
			linked,
			kind,
			options.platform,
			options.hostPackages,
			options.api,
			options.publicPath,
		]);
		const identity = JSON.stringify([plugin.facets[kind], plugin.package]);
		const regions = [plugin.root, plugin.repo, plugin.dir, ...linked];
		const kept = await this.#lookup(
			slot,
			identity,
			build,
			// A root outside `under` (a harness's root of links) is listed beside the walk: its links are the region's.
			() => this.#rootListing(plugin.root),
			(built, walk, root) =>
				built.kind === "script"
					? recordOf(
							built.inputs.map(({ file, hash }) => [file, hash]),
							built.tops,
							regions,
							walk,
							root,
						)
					: undefined,
			context,
		);
		// A slot's entry holds the type its method stores: a facet slot, a `BuiltFacet`.
		return kept as BuiltFacet;
	}

	/**
	 * `build()`'s base bundle for `request`, or a kept one that is still current; waits no longer than `context`. A base
	 * built through a tsconfig is never kept: its `paths` and `extends` are no input it records.
	 */
	async base<B extends { readonly inputs: BaseInputs }>(
		request: BaseRequest,
		build: () => Promise<B>,
		context: Context,
	): Promise<B> {
		if (!this.#serves(request.entry) || request.resolution.tsconfig !== undefined) return build();
		const slot = JSON.stringify(["base", request.entry, request.platform, request.prefix]);
		const identity = JSON.stringify(request.resolution.conditions);
		const kept = await this.#lookup(
			slot,
			identity,
			build,
			async () => undefined,
			(bundle, walk) => recordOf([...bundle.inputs], [], this.#under, walk, undefined),
			context,
		);
		// A slot's entry holds the type its method stores: a base slot, the caller's bundle (generic: the plugins
		// component does not import the surfaces' `BaseBundle`).
		return kept as B;
	}

	/** Whether `path` lies under one of the memo's directories. */
	#serves(path: string): boolean {
		return this.#under.some((dir) => dir === path || inside(dir, path));
	}

	/**
	 * The kept result of `slot` while it has `identity` and is current; else `build()`'s, kept when `recorded` gives its
	 * record from the walk taken before it. A lookup finding a build under way waits for it to end and looks again: a
	 * kept result is checked like any (the build started before this lookup asked), anything else is built again, by
	 * the first lookup to look; the others join that build.
	 */
	async #lookup<T, R>(
		slot: string,
		identity: string,
		build: () => Promise<T>,
		before: () => Promise<R>,
		recorded: (result: T, walk: Walk, read: R) => Compared | undefined,
		context: Context,
	): Promise<unknown> {
		for (;;) {
			const entry = this.#slots.get(slot);
			if (entry?.kind === "building") {
				await awaitWithContext(entry.ended, context);
				continue;
			}
			if (entry?.kind === "kept" && entry.identity === identity && (await this.#current(entry.record, context))) {
				return entry.result;
			}
			// Another lookup may have begun a build while this one checked.
			if (this.#slots.get(slot) !== entry) continue;
			return this.#build(slot, identity, build, before, recorded, context);
		}
	}

	/**
	 * Builds `slot` after a walk and `before`'s reads, its entry `building` meanwhile; keeps the result when `recorded`
	 * gives its record from them.
	 */
	async #build<T, R>(
		slot: string,
		identity: string,
		build: () => Promise<T>,
		before: () => Promise<R>,
		recorded: (result: T, walk: Walk, read: R) => Compared | undefined,
		context: Context,
	): Promise<T> {
		const ended = Promise.withResolvers<void>();
		const building: Slot = { kind: "building", ended: ended.promise };
		this.#slots.set(slot, building);
		try {
			const walk = await awaitWithContext(this.#walked(), context);
			const read = await before();
			const result = await build();
			const record = walk.complete ? recorded(result, walk, read) : undefined;
			if (this.#slots.get(slot) === building) {
				if (record === undefined) this.#slots.delete(slot);
				else this.#slots.set(slot, { kind: "kept", identity, result, record });
			}
			return result;
		} catch (error) {
			if (this.#slots.get(slot) === building) this.#slots.delete(slot);
			throw error;
		} finally {
			ended.resolve();
		}
	}

	/** Whether everything `record` compares is as it was: any difference, or a read without an answer, is "no". */
	async #current(record: Compared, context: Context): Promise<boolean> {
		const files = [...record.files].map(async ([path, hash]) => {
			const read = await this.#next(this.#files, path, () => this.#reads.read(path, BACKGROUND_CONTEXT));
			return hash === undefined ? read?.kind === "gone" : read?.kind === "bytes" && read.hash === hash;
		});
		const directories = [...record.directories].map(async ([path, seen]) => {
			const now = await this.#next(this.#listings, path, () => this.#reads.list(path, BACKGROUND_CONTEXT));
			return now?.kind === "listed" && now.identity === seen.identity && changedEntries(seen, now).length === 0;
		});
		const answers = await awaitWithContext(Promise.all([...files, ...directories]), context);
		return answers.every(Boolean);
	}

	/** The read of `path` starting on the next turn of the event loop: the one asked for already, or a new one. */
	#next<T>(pending: Map<string, Promise<T>>, path: string, read: () => Promise<T>): Promise<T> {
		let next = pending.get(path);
		if (next === undefined) {
			next = new Promise<T>((resolve) =>
				setImmediate(() => {
					pending.delete(path);
					resolve(read());
				}),
			);
			pending.set(path, next);
		}
		return next;
	}

	/** The walk of `under` starting on the next turn: the one asked for already, or a new one. */
	#walked(): Promise<Walk> {
		this.#walk ??= new Promise<Walk>((resolve) =>
			setImmediate(() => {
				this.#walk = undefined;
				resolve(walkUnder(this.#under, this.#reads));
			}),
		);
		return this.#walk;
	}

	/**
	 * A plugin root outside `under` (a harness's root of links), listed for the record: its links are part of the region.
	 * `undefined` for a root the walk covers; `"unknown"` when the listing had no answer (nothing is kept then).
	 */
	async #rootListing(root: string): Promise<readonly [string, Listed] | "unknown" | undefined> {
		if (this.#serves(root)) return undefined;
		const listing = await this.#reads.list(root, BACKGROUND_CONTEXT);
		return listing?.kind === "listed" ? [root, listing] : "unknown";
	}
}

/** A slot's kept build, or its build under way (`ended` once it settled, however). */
type Slot =
	| { readonly kind: "building"; readonly ended: Promise<void> }
	| { readonly kind: "kept"; readonly identity: string; readonly result: unknown; readonly record: Compared };

/** What a kept build is compared with: files by path (a hash, or `undefined`: not there) and directories' listings. */
type Compared = {
	readonly files: ReadonlyMap<string, string | undefined>;
	readonly directories: ReadonlyMap<string, Listed>;
};

/**
 * A walk of a memo's directories, taken before a build: each directory's listing (`node_modules` and `.git` not entered,
 * as the watcher leaves them), each `package.json` in them read, and each install top's `node_modules` layer (its
 * listing and its scopes') and npm lockfile; `complete` unless a listing or read found no descriptor.
 */
type Walk = {
	readonly directories: ReadonlyMap<string, Listed>;
	readonly files: ReadonlyMap<string, ContentRead>;
	readonly layers: ReadonlyMap<string, ReadonlyMap<string, Listed>>;
	readonly complete: boolean;
};

/**
 * The record of a build that used `inputs` (file, hash) and install tops `tops`, from `walk`: every walked directory in
 * the `regions` (their trees) and above them up to the walk's top, with their `package.json` files and the install tops
 * among them (their `node_modules` layer and lockfile); each input's hash. An input under a walked install top's
 * `node_modules` is compared by that top's layer and lockfile only, as the watcher never reads `node_modules`.
 * `undefined` when anything it used lies outside the walk: such a build is not kept.
 */
function recordOf(
	inputs: readonly (readonly [string, string])[],
	tops: readonly string[],
	regions: readonly string[],
	walk: Walk,
	root: readonly [string, Listed] | "unknown" | undefined,
): Compared | undefined {
	if (root === "unknown") return undefined;
	const files = new Map<string, string | undefined>();
	const directories = new Map<string, Listed>(root === undefined ? [] : [root]);
	const add = (dir: string) => {
		for (let at = dir; !directories.has(at); at = dirname(at)) {
			const listing = walk.directories.get(at);
			if (listing === undefined) return;
			directories.set(at, listing);
			if (listing.entries.has("package.json"))
				files.set(join(at, "package.json"), hashOf(walk, join(at, "package.json")));
			const layer = walk.layers.get(at);
			if (layer !== undefined) {
				for (const [path, listed] of layer) directories.set(path, listed);
				const lockfile = join(at, "node_modules", ".package-lock.json");
				files.set(lockfile, hashOf(walk, lockfile));
			}
		}
	};
	for (const dir of walk.directories.keys()) {
		if (regions.some((region) => dir === region || inside(region, dir))) add(dir);
	}
	for (const [file, hash] of inputs) {
		const top = installTopIn(walk, file);
		if (top !== undefined) add(top);
		else if (walk.directories.has(dirname(file))) {
			add(dirname(file));
			files.set(file, hash);
		} else return undefined;
	}
	for (const top of tops) {
		if (!walk.layers.has(top)) return undefined;
		add(top);
	}
	return { files, directories };
}

/** The hash the walk read of `path`; `undefined` when it found nothing there. */
function hashOf(walk: Walk, path: string): string | undefined {
	const read = walk.files.get(path);
	return read?.kind === "bytes" ? read.hash : undefined;
}

/** The walked install top whose `node_modules` holds `file` (the outermost: nested packages are its install's). */
function installTopIn(walk: Walk, file: string): string | undefined {
	for (
		let at = file.indexOf(`${sep}node_modules${sep}`);
		at >= 0;
		at = file.indexOf(`${sep}node_modules${sep}`, at + 1)
	) {
		const top = file.slice(0, at);
		if (walk.layers.has(top)) return top;
	}
	return undefined;
}

/**
 * Walks `under`: every directory listed (never through a link), `node_modules` and `.git` not entered; each
 * `package.json` read; beside a `node_modules`, its listing, its scopes' (`@acme`) and its `.package-lock.json`.
 */
async function walkUnder(under: readonly string[], reads: ContentReads): Promise<Walk> {
	const directories = new Map<string, Listed>();
	const files = new Map<string, ContentRead>();
	const layers = new Map<string, Map<string, Listed>>();
	let complete = true;
	const list = async (dir: string): Promise<Listed | undefined> => {
		const listing = await reads.list(dir, BACKGROUND_CONTEXT);
		if (listing === undefined || listing.kind === "unknown") complete = false;
		return listing?.kind === "listed" ? listing : undefined;
	};
	const read = async (path: string) => {
		const answer = await reads.read(path, BACKGROUND_CONTEXT);
		if (answer === undefined || answer.kind === "unknown") complete = false;
		else files.set(path, answer);
	};
	const layer = async (top: string) => {
		const modules = join(top, "node_modules");
		const listing = await list(modules);
		if (listing === undefined) return;
		const listed = new Map<string, Listed>([[modules, listing]]);
		await Promise.all([
			read(join(modules, ".package-lock.json")),
			...[...listing.directories]
				.filter((name) => name.startsWith("@"))
				.map(async (scope) => {
					const scoped = await list(join(modules, scope));
					if (scoped !== undefined) listed.set(join(modules, scope), scoped);
				}),
		]);
		layers.set(top, listed);
	};
	const visit = async (dir: string): Promise<void> => {
		const listing = await list(dir);
		if (listing === undefined) return;
		directories.set(dir, listing);
		await Promise.all([
			...(listing.entries.has("package.json") ? [read(join(dir, "package.json"))] : []),
			...(listing.directories.has("node_modules") ? [layer(dir)] : []),
			...[...listing.directories]
				.filter((name) => name !== "node_modules" && name !== ".git")
				.map((name) => visit(join(dir, name))),
		]);
	};
	await Promise.all(under.map(visit));
	return { directories, files, layers, complete };
}
