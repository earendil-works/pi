// A build memo for a test harness (ERNDL-1586; decision "A build memo for test harnesses"): a surface's base bundle
// kept across the surfaces of one process, for base entries under the directories the harness names (a checkout, which
// tests never write: they edit copies). Production passes none: a server builds its base once per start. A kept base is
// handed out only while the closed world esbuild could consult resolving it is as a walk found it before it was built,
// read the watcher's way (`ContentReads`): every directory under `under` by identity and entries (kind, link target);
// above `under` up to the file system's top, each directory's entries a resolution looks for there (a `package.json`, a
// `node_modules`, Yarn's PnP manifests); every `package.json` in those; each install top's `node_modules` layer (its
// listing and its scopes', the workspace links) and npm lockfile; and the base's inputs' bytes. A base that read
// anything outside that world, or one built through a tsconfig, is not kept. Two edits within one build that leave the
// world as it was (a save and its revert) are not seen; nor is a package edited by hand under `node_modules` without an
// install, as the watcher never reads it. One build per slot at a time; failures never kept; one kept base per slot.

import { dirname, join, sep } from "node:path";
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

	constructor(options: BuildMemoOptions) {
		this.#under = options.under;
	}

	/**
	 * `build()`'s base bundle for `request`, or a kept one that is still current; waits no longer than `context`. A base
	 * built through a tsconfig is never kept: its `paths` and `extends` are nothing the memo compares.
	 */
	async base<B extends { readonly inputs: BaseInputs }>(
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
	 * first lookup to look); keeps the bundle when everything it read lies in the walk.
	 */
	async #build<B extends { readonly inputs: BaseInputs }>(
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
			const record = walk.complete ? recordOf(result.inputs, walk) : undefined;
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
			const listing = await this.#next(this.#listings, path, () => this.#reads.list(path, BACKGROUND_CONTEXT));
			if (listing?.kind !== "listed") return false;
			const now = record.above.has(path) ? only(listing, ABOVE) : listing;
			return now.identity === seen.identity && changedEntries(seen, now).length === 0;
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

	/** The walk starting on the next turn: the one asked for already, or a new one. */
	#walked(): Promise<Walk> {
		this.#walk ??= new Promise<Walk>((resolve) =>
			setImmediate(() => {
				this.#walk = undefined;
				resolve(walkWorld(this.#under, this.#reads));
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
 * What a kept base is compared with: files by path (a hash, or `undefined`: not there), directories' listings, and the
 * directories above the memo's, whose listings are compared by `ABOVE`'s entries only.
 */
type Compared = {
	readonly files: ReadonlyMap<string, string | undefined>;
	readonly directories: ReadonlyMap<string, Listed>;
	readonly above: ReadonlySet<string>;
};

/**
 * The closed world a walk found before a build: directory listings (under `under` every directory, `node_modules` and
 * `.git` not entered; above it, the directories up to the top, compared only by `ABOVE`'s entries), the files read
 * (every `package.json`, Yarn's PnP manifests, each lockfile), and each install top's `node_modules` layer; `complete`
 * unless a listing or read found no descriptor.
 */
type Walk = {
	readonly directories: ReadonlyMap<string, Listed>;
	readonly above: ReadonlySet<string>;
	readonly files: ReadonlyMap<string, ContentRead>;
	readonly layers: ReadonlyMap<string, ReadonlyMap<string, Listed>>;
	readonly complete: boolean;
};

/**
 * What a resolution looks for in a directory above the memo's (esbuild walks up from an importer for these): the rest
 * of such a directory's entries (a home directory's) cannot change a build, so they are left out of its listing.
 */
const ABOVE = new Set(["package.json", "node_modules", ".pnp.cjs", ".pnp.js", ".pnp.data.json"]);

/** Files read where a directory has them, under `under` and above it. */
const READ = ["package.json", ".pnp.cjs", ".pnp.js", ".pnp.data.json"];

/**
 * The record of a base that read `inputs` (file to hash), from `walk`: the whole world (every listing, file and layer)
 * and each input's hash; an input under a walked install top's `node_modules` is compared by that top's layer and
 * lockfile only. `undefined` when an input lies outside the world: such a base is not kept.
 */
function recordOf(inputs: BaseInputs, walk: Walk): Compared | undefined {
	const files = new Map<string, string | undefined>();
	for (const [path, read] of walk.files) files.set(path, read.kind === "bytes" ? read.hash : undefined);
	const directories = new Map(walk.directories);
	for (const layer of walk.layers.values()) for (const [path, listed] of layer) directories.set(path, listed);
	for (const [file, hash] of inputs) {
		if (installTopIn(walk, file) !== undefined) continue;
		// Inside the world means under `under`: a directory above it is compared by its resolution entries only, so a new
		// candidate beside a file read there would go unseen.
		if (!walk.directories.has(dirname(file)) || walk.above.has(dirname(file))) return undefined;
		files.set(file, hash);
	}
	return { files, directories, above: walk.above };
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
 * Walks the world a resolution in `under` can consult: every directory under `under` listed (never through a link),
 * `node_modules` and `.git` not entered; every directory above it up to the top listed, kept with `ABOVE`'s entries
 * only; in each, the `READ` files read; beside each `node_modules`, its listing, its scopes' (`@acme`) and its
 * `.package-lock.json`.
 */
async function walkWorld(under: readonly string[], reads: ContentReads): Promise<Walk> {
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
	/** `dir`'s listing kept (whole, or `ABOVE`'s entries only), its files read, its `node_modules` layer. */
	const look = async (dir: string, listing: Listed, kept: Listed): Promise<void> => {
		directories.set(dir, kept);
		await Promise.all([
			...READ.filter((name) => listing.entries.has(name)).map((name) => read(join(dir, name))),
			...(listing.directories.has("node_modules") ? [layer(dir)] : []),
		]);
	};
	const visit = async (dir: string): Promise<void> => {
		const listing = await list(dir);
		if (listing === undefined) return;
		await Promise.all([
			look(dir, listing, listing),
			...[...listing.directories]
				.filter((name) => name !== "node_modules" && name !== ".git")
				.map((name) => visit(join(dir, name))),
		]);
	};
	const above = new Set<string>();
	for (const dir of under) {
		for (let at = dirname(dir); !under.includes(at) && !above.has(at); at = dirname(at)) {
			above.add(at);
		}
	}
	await Promise.all([
		...under.map(visit),
		...[...above].map(async (dir) => {
			const listing = await list(dir);
			if (listing !== undefined) await look(dir, listing, only(listing, ABOVE));
		}),
	]);
	return { directories, above, files, layers, complete };
}

/** `listing` with only the entries named in `names` (its identity kept). */
function only(listing: Listed, names: ReadonlySet<string>): Listed {
	const entries = new Map([...listing.entries].filter(([name]) => names.has(name)));
	const directories = new Set([...listing.directories].filter((name) => names.has(name)));
	return { ...listing, entries, directories };
}
