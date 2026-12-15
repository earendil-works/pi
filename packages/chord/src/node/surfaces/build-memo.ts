// A build memo for a test harness (ERNDL-1586; decision "A build memo for test harnesses"): a surface's base bundle
// kept for the life of the process, by its request, for base entries under the directories the harness names. Its
// contract, not a check: those directories (a checkout) do not change while the process runs. Tests edit copies,
// never the checkout. An edit made there during a run (a developer's) reaches the processes started after it, and
// fails, at their end, the processes then running whose kept base read the file (their results may come from the old
// base): `changedInputs` names it to their harness, which fails loudly; rerun them. It detects changed recorded inputs
// only, not a changed resolution: the contract covers the checkout's dependencies and resolution metadata too. The
// memo checks nothing before a reuse (three rounds of validating resolution each found another way esbuild consults
// the file system unrecorded).
// Production passes none: a server builds its bases once per start. One build per request at a time; failures never
// kept.

import { readFileSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, resolve, sep } from "node:path";
import { awaitWithContext, type Context } from "../../context/index.ts";
import { type BaseInputs, contentHash } from "../plugins/base-inputs.ts";
import { within } from "../plugins/discover.ts";
import type { WorkerBaseRequest, WorkerBundle } from "../workers/base.ts";
import type { BaseBundle, BasePlatform } from "./bundle.ts";

/** What a build memo serves: base entries under these directories (real paths), which the process never changes. */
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

/**
 * Base bundles and worker bases kept for the life of the process: a test harness's (`webSurface`'s and
 * `createWorkers`' `memo`).
 */
export class BuildMemo {
	readonly #under: readonly string[];
	/** Each surface request's kept base, or its build under way. */
	readonly #bases = new Map<string, Kept<BaseBundle>>();
	/** Each worker base request's kept bundle, or its build under way. */
	readonly #workerBases = new Map<string, Kept<WorkerBundle>>();

	constructor(options: BuildMemoOptions) {
		this.#under = options.under;
	}

	/**
	 * The base kept for `request`, or `build()`'s, kept from then on; waits no longer than `context` for a build another
	 * caller started. A request whose entry lies outside the memo's directories is built every time.
	 */
	async base(request: BundleRequest, build: () => Promise<BaseBundle>, context: Context): Promise<BaseBundle> {
		if (!this.#keeps(request.entry)) return build();
		const key = JSON.stringify([
			request.entry,
			request.platform,
			request.prefix,
			request.resolution.conditions,
			request.resolution.tsconfig,
		]);
		return kept(this.#bases, key, build, context);
	}

	/**
	 * The worker base kept for `request`, or `build()`'s, kept from then on, as `base` keeps a surface's: every
	 * `createWorkers` of the process with that entry and those conditions forks from one bundle (each writing it into
	 * its own directory). A request whose entry's real path lies outside the memo's directories (also through a link)
	 * or that names no file (a package specifier, a directory, a path missing its extension) is built every time.
	 */
	async workerBase(
		request: WorkerBaseRequest,
		build: () => Promise<WorkerBundle>,
		context: Context,
	): Promise<WorkerBundle> {
		const key = await this.#workerKey(request);
		if (key === undefined) return build();
		return kept(this.#workerBases, key, build, context);
	}

	/**
	 * The inputs of the kept bases and worker bases (`node_modules` aside: packages change by an install, not an edit)
	 * whose bytes differ from what their build read, or that are gone: an edit the contract rules out, for the harness to
	 * report when its process ends. A tripwire, not a validation: an edit restored meanwhile, a new file resolution would
	 * now prefer, a `package.json`, tsconfig or link change and an install leave the recorded inputs as they were.
	 * Synchronous, for an `exit` handler.
	 */
	changedInputs(): string[] {
		return [...changedOf(this.#bases), ...changedOf(this.#workerBases)];
	}

	/** Whether an entry lies under the memo's directories: only such a request is kept. */
	#keeps(entry: string): boolean {
		return this.#under.some((dir) => within(dir, entry));
	}

	/**
	 * A worker base request's key, when the memo keeps it: its entry names a file, by the path esbuild reads, whose real
	 * path lies under the memo's directories (a link out of them is no way in). Any other entry is built every time: a
	 * package specifier, a directory (esbuild takes its index, or a sibling file it completes with an extension) or a
	 * path missing its extension, where the file esbuild picks is not this path's. The key keeps the entry as spelled,
	 * with the working directory a relative one resolves against.
	 */
	async #workerKey(request: WorkerBaseRequest): Promise<string | undefined> {
		const path = resolve(request.entry);
		let real: string;
		try {
			if (!(await stat(path)).isFile()) return undefined;
			real = await realpath(path);
		} catch {
			// No such file.
			return undefined;
		}
		if (!this.#keeps(real)) return undefined;
		const base = isAbsolute(request.entry) ? undefined : process.cwd();
		return JSON.stringify([base, request.entry, request.conditions]);
	}
}

/** What a memo keeps: a surface's base bundle or a worker base, each with the files its build read. */
type Built = { readonly inputs: BaseInputs };

/** A request's kept build, or its build under way (`ended` once it settled, however). */
type Kept<T extends Built> =
	| { readonly kind: "building"; readonly ended: Promise<void> }
	| { readonly kind: "built"; readonly result: T };

/**
 * The build kept in `builds` for `key`, or `build()`'s, kept from then on; waits no longer than `context` for a build
 * another caller started.
 */
async function kept<T extends Built>(
	builds: Map<string, Kept<T>>,
	key: string,
	build: () => Promise<T>,
	context: Context,
): Promise<T> {
	for (;;) {
		const found = builds.get(key);
		if (found?.kind === "built") return found.result;
		if (found === undefined) return keptBuild(builds, key, build);
		// Another caller's build: waited for (bounded by this caller), then looked at again (a failed one is gone).
		await awaitWithContext(found.ended, context);
	}
}

/** Builds `key`, its entry `building` meanwhile; keeps the result, or forgets the key when the build fails. */
async function keptBuild<T extends Built>(
	builds: Map<string, Kept<T>>,
	key: string,
	build: () => Promise<T>,
): Promise<T> {
	const ended = Promise.withResolvers<void>();
	builds.set(key, { kind: "building", ended: ended.promise });
	try {
		const result = await build();
		builds.set(key, { kind: "built", result });
		return result;
	} catch (error) {
		builds.delete(key);
		throw error;
	} finally {
		ended.resolve();
	}
}

/** The inputs of the kept builds whose bytes differ from what their build read, or that are gone. */
function changedOf(builds: ReadonlyMap<string, Kept<Built>>): string[] {
	const changed: string[] = [];
	for (const found of builds.values()) {
		if (found.kind !== "built") continue;
		for (const [file, hash] of found.result.inputs) {
			if (file.includes(`${sep}node_modules${sep}`)) continue;
			let now: string | undefined;
			try {
				now = contentHash(readFileSync(file));
			} catch {
				// Gone, or no longer readable: changed all the same.
			}
			if (now !== hash) changed.push(file);
		}
	}
	return changed;
}
