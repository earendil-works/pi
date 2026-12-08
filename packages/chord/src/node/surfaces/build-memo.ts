// A build memo for a test harness (ERNDL-1586; decision "A build memo for test harnesses"): a surface's base bundle
// kept across the surfaces of one process, for base entries under the directories the harness names (a checkout, which
// tests never write: they edit copies). Production passes none: a server builds its base once per start. A kept base is
// handed out only while the closed world esbuild could consult resolving it is as a walk found it before it was built,
// read the watcher's way (`ContentReads`): every directory under `under` by identity and entries (kind, link target);
// above `under` up to the file system's top, the paths a resolution looks for there (a `package.json`, a
// `node_modules`, Yarn's PnP manifests), probed; every `package.json` in those; each install top's `node_modules` layer
// (its listing and its scopes', the workspace links) and npm lockfile; and the base's inputs' bytes. The world is
// closed by two rules: a link leaving `under` keeps nothing, and so does a base whose lookups (its relative and
// absolute specifiers' directories, resolved or not) or inputs leave it. A base built through a tsconfig is never kept.
// Two edits within one build that leave the world as it was (a save and its revert) are not seen; nor is a package
// edited by hand under `node_modules` without an install, as the watcher never reads it. One build per slot at a time;
// failures never kept; one kept base per slot.

import { lstat, readlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { awaitWithContext, BACKGROUND_CONTEXT, type Context } from "../../context/index.ts";
import type { BaseInputs } from "../plugins/base-inputs.ts";
import { inside } from "../plugins/build.ts";
import { type ContentRead, ContentReads, type Listing } from "../plugins/content-reads.ts";
import { changedEntries, type Listed } from "../plugins/fingerprints.ts";
import type { BasePlatform } from "./bundle.ts";

/** What a build memo serves: base entries under these directories (real paths). */
export type BuildMemoOptions = { readonly under: readonly string[] };

/**
 * A base bundle's request as `buildBase` takes it, its conditions resolved (the surface's, or its process's): what a
 * kept base is kept for (the base child's own request is `base-process.ts`' `BaseRequest`).
 */
export type BundleRequest = {
	readonly entry: string;
	readonly platform: BasePlatform;
	readonly prefix: string;
	readonly resolution: { readonly conditions: readonly string[]; readonly tsconfig?: string };
};

/** Base bundles kept across the surfaces of one process: a test harness's (`webSurface`'s `memo`). */
export class BuildMemo {
	readonly #under: readonly string[];
	readonly #reads = new ContentReads();
	/** Each slot's kept base, or its build under way. */
	readonly #slots = new Map<string, Slot>();
	/** Reads asked for that have not started: shared by every check asking before they start (the next turn). */
	readonly #files = new Map<string, Promise<ContentRead | undefined>>();
	readonly #listings = new Map<string, Promise<Listing | undefined>>();
	/** The walk asked for that has not started: shared by the builds asking before it starts. */
	#walk: Promise<Walk> | undefined;

	readonly #probes = new Map<string, Promise<Probe | undefined>>();

	constructor(options: BuildMemoOptions) {
		// A directory inside another is covered by it: walked once, never also taken for a directory above.
		this.#under = options.under.filter((dir) => !options.under.some((other) => other !== dir && inside(other, dir)));
	}

	/**
	 * `build()`'s base bundle for `request`, or a kept one that is still current; waits no longer than `context`. A base
	 * built through a tsconfig is never kept: its `paths` and `extends` are nothing the memo compares.
	 */
	async base<B extends { readonly inputs: BaseInputs; readonly lookups: readonly string[] }>(
		request: BundleRequest,
		build: () => Promise<B>,
		context: Context,
	): Promise<B> {
		if (!this.#serves(request.entry) || request.resolution.tsconfig !== undefined) return build();
		// The slot: what the base is of (one kept base each); its identity, the conditions it resolved with.
		const slot = JSON.stringify([request.entry, request.platform, request.prefix]);
		const identity = JSON.stringify(request.resolution.conditions);
		for (;;) {
			const entry = this.#slots.get(slot);
			if (entry?.kind === "building") {
				await awaitWithContext(entry.ended, context);
				continue;
			}
			if (entry?.kind === "kept" && entry.identity === identity && (await this.#current(entry.record, context))) {
				// A slot keeps the bundle type its caller's build gives: one entry, one surface kind's bundles.
				return entry.result as B;
			}
			// Another lookup may have begun a build while this one checked.
			if (this.#slots.get(slot) !== entry) continue;
			return this.#build(slot, identity, build, context);
		}
	}

	/** Whether `path` lies under one of the memo's directories. */
	#serves(path: string): boolean {
		return this.#under.some((dir) => dir === path || inside(dir, path));
	}

	/**
	 * Builds `slot` after a walk, its entry `building` meanwhile (a lookup finding it waits, then looks again: a kept
	 * base is checked like any, since the build started before the lookup asked; anything else is built again by the
	 * first lookup to look); keeps the bundle when the walk found a closed world (no listing or read without an answer,
	 * no link leaving `under`) and every input and lookup of the bundle lies in it.
	 */
	async #build<B extends { readonly inputs: BaseInputs; readonly lookups: readonly string[] }>(
		slot: string,
		identity: string,
		build: () => Promise<B>,
		context: Context,
	): Promise<B> {
		const ended = Promise.withResolvers<void>();
		const building: Slot = { kind: "building", ended: ended.promise };
		this.#slots.set(slot, building);
		try {
			const walk = await awaitWithContext(this.#walked(), context);
			const result = await build();
			const closed = walk.complete && result.lookups.every((dir) => this.#serves(dir));
			const record = closed ? recordOf(result.inputs, walk) : undefined;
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
		const probes = [...record.probes].map(
			async ([path, seen]) => (await this.#next(this.#probes, path, () => probe(path, this.#reads))) === seen,
		);
		const answers = await awaitWithContext(Promise.all([...files, ...directories, ...probes]), context);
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

	/** The walk starting on the next turn: the one asked for already, or a new one. */
	#walked(): Promise<Walk> {
		this.#walk ??= new Promise<Walk>((resolve) =>
			setImmediate(() => {
				this.#walk = undefined;
				resolve(walkWorld(this.#under, this.#reads, (path) => this.#serves(path)));
			}),
		);
		return this.#walk;
	}
}

/** A slot's kept base, or its build under way (`ended` once it settled, however). */
type Slot =
	| { readonly kind: "building"; readonly ended: Promise<void> }
	| { readonly kind: "kept"; readonly identity: string; readonly result: unknown; readonly record: Compared };

/**
 * What a kept base is compared with: files by path (a hash, or `undefined`: not there), the listings of the directories
 * under the memo's and of the install tops' `node_modules`, and what a resolution looks for above the memo's
 * directories (`probe`).
 */
type Compared = {
	readonly files: ReadonlyMap<string, string | undefined>;
	readonly directories: ReadonlyMap<string, Listed>;
	readonly probes: ReadonlyMap<string, Probe>;
};

/**
 * What one path is, as a resolution sees it: nothing there, a file, a directory, or a link and its target (never
 * followed).
 */
type Probe = "none" | "file" | "directory" | "other" | `link:${string}`;

/**
 * The world a walk found before a build: the listings of every directory under the memo's (`node_modules` and `.git`
 * not entered) and of each install top's `node_modules` (its scopes' too); above the memo's directories, up to the file
 * system's top, the probes of what a resolution looks for there (`ABOVE`); the files read (every `package.json` and PnP
 * manifest, each lockfile). `complete` unless a listing, probe or read found no descriptor, or a link anywhere in it
 * leads out of the memo's directories (where nothing is walked): a world that is not complete keeps nothing.
 */
type Walk = {
	readonly directories: ReadonlyMap<string, Listed>;
	readonly probes: ReadonlyMap<string, Probe>;
	readonly files: ReadonlyMap<string, ContentRead>;
	readonly layers: ReadonlySet<string>;
	readonly complete: boolean;
};

/** What a resolution looks for in a directory above the memo's: esbuild walks up from an importer for these. */
const ABOVE = ["package.json", "node_modules", ".pnp.cjs", ".pnp.js", ".pnp.data.json"];

/** Files read where a directory has them, under `under` and above it. */
const READ = ["package.json", ".pnp.cjs", ".pnp.js", ".pnp.data.json"];

/**
 * The record of a base that read `inputs` (file to hash), from `walk`: the whole world (every listing, probe and file)
 * and each input's hash; an input under a walked install top's `node_modules` is compared by that top's layer and
 * lockfile only. `undefined` when an input lies elsewhere than a directory walked under the memo's (above them, its
 * directory is not listed): such a base is not kept.
 */
function recordOf(inputs: BaseInputs, walk: Walk): Compared | undefined {
	const files = new Map<string, string | undefined>();
	for (const [path, read] of walk.files) files.set(path, read.kind === "bytes" ? read.hash : undefined);
	for (const [file, hash] of inputs) {
		if (installTopIn(walk, file) !== undefined) continue;
		if (!walk.directories.has(dirname(file))) return undefined;
		files.set(file, hash);
	}
	return { files, directories: walk.directories, probes: walk.probes };
}

/** The walked install top whose `node_modules` holds `file` (the outermost: nested packages are its install's). */
function installTopIn(walk: Walk, file: string): string | undefined {
	const marker = `${sep}node_modules${sep}`;
	for (let at = file.indexOf(marker); at >= 0; at = file.indexOf(marker, at + 1)) {
		if (walk.layers.has(file.slice(0, at))) return file.slice(0, at);
	}
	return undefined;
}

/**
 * What `path` is (`Probe`), through the memo's reads (`ContentReads.perform`: its descriptor limit); `undefined` when
 * no descriptor was free (no answer).
 */
async function probe(path: string, reads: ContentReads): Promise<Probe | undefined> {
	try {
		return await reads.perform(async () => {
			try {
				const stats = await lstat(path);
				if (stats.isSymbolicLink()) return `link:${await readlink(path)}` as const;
				return stats.isFile() ? "file" : stats.isDirectory() ? "directory" : "other";
			} catch (error) {
				const code = (error as NodeJS.ErrnoException).code;
				if (code === "ENOENT" || code === "ENOTDIR") return "none";
				throw error;
			}
		}, BACKGROUND_CONTEXT);
	} catch {
		return undefined;
	}
}

/**
 * Walks the world a resolution in the memo's directories can consult: every directory under them listed (never
 * through a link), `node_modules` and `.git` not entered; above them, up to the top, `ABOVE`'s paths probed (nothing
 * else of those directories read: a home directory's or `/tmp`'s other entries change no build); everywhere, the
 * `READ` files a directory has read, and beside each `node_modules` its listing, its scopes' and its
 * `.package-lock.json`. A link whose target is not served (`serves`) makes the world incomplete: resolution through it
 * would read directories the walk never saw.
 */
async function walkWorld(
	under: readonly string[],
	reads: ContentReads,
	serves: (path: string) => boolean,
): Promise<Walk> {
	const directories = new Map<string, Listed>();
	const probes = new Map<string, Probe>();
	const files = new Map<string, ContentRead>();
	const layers = new Set<string>();
	let complete = true;
	/** Marks the world incomplete when `listing` holds a link (in `dir`) leading out of the memo's directories. */
	const linksIn = (dir: string, listing: Listed) => {
		for (const target of listing.entries.values()) {
			if (target !== "" && !serves(resolve(dir, target))) complete = false;
		}
	};
	const list = async (dir: string): Promise<Listed | undefined> => {
		const listing = await reads.list(dir, BACKGROUND_CONTEXT);
		if (listing === undefined || listing.kind === "unknown") complete = false;
		if (listing?.kind !== "listed") return undefined;
		linksIn(dir, listing);
		return listing;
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
		directories.set(modules, listing);
		layers.add(top);
		await Promise.all([
			read(join(modules, ".package-lock.json")),
			...[...listing.directories]
				.filter((name) => name.startsWith("@"))
				.map(async (scope) => {
					const scoped = await list(join(modules, scope));
					if (scoped !== undefined) directories.set(join(modules, scope), scoped);
				}),
		]);
	};
	const visit = async (dir: string): Promise<void> => {
		const listing = await list(dir);
		if (listing === undefined) return;
		directories.set(dir, listing);
		await Promise.all([
			...READ.filter((name) => listing.entries.has(name) && !listing.directories.has(name)).map((name) =>
				read(join(dir, name)),
			),
			...(listing.directories.has("node_modules") ? [layer(dir)] : []),
			...[...listing.directories]
				.filter((name) => name !== "node_modules" && name !== ".git")
				.map((name) => visit(join(dir, name))),
		]);
	};
	/** A directory above the memo's: its `ABOVE` paths probed, a file among them read, a `node_modules` its layer. */
	const above = async (dir: string): Promise<void> => {
		await Promise.all(
			ABOVE.map(async (name) => {
				const path = join(dir, name);
				const found = await probe(path, reads);
				if (found === undefined) {
					complete = false;
					return;
				}
				probes.set(path, found);
				if (found.startsWith("link:") && !serves(resolve(dir, found.slice("link:".length)))) complete = false;
				if (found === "file" && READ.includes(name)) await read(path);
				if (found === "directory" && name === "node_modules") await layer(dir);
			}),
		);
	};
	const ancestors = new Set<string>();
	for (const dir of under) {
		for (let at = dirname(dir); !serves(at) && !ancestors.has(at); at = dirname(at)) ancestors.add(at);
	}
	await Promise.all([...under.map(visit), ...[...ancestors].map(above)]);
	return { directories, probes, files, layers, complete };
}
