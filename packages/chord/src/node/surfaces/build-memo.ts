// A build memo for a test harness (ERNDL-1586; decision "A build memo for test harnesses"): a surface's base bundle and
// a worker kind's base kept for the life of the process, by their request, for absolute, normalized entries naming a
// file whose real path lies under the directories the harness names (any other entry is built every time). Its
// contract, not a check: those directories (a checkout) do not change while the process runs. Tests edit copies, never
// the checkout. An edit made there during a run (a developer's) reaches the processes started after it, and fails, at
// their end, the processes then running whose kept base read the file (their results may come from the old base):
// `changedInputs` names it to their harness, which fails loudly; rerun them. It detects changed recorded inputs only,
// not a changed resolution: the contract covers the checkout's dependencies and resolution metadata too. The memo
// checks nothing before a reuse (three rounds of validating resolution each found another way esbuild consults the file
// system unrecorded). Production passes none: a server builds its bases once per start. One build per request at a
// time; failures never kept.

import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve, sep } from "node:path";
import { awaitWithContext, type Context } from "../../context/index.ts";
import { type BaseInputs, contentHash } from "../plugins/base-inputs.ts";
import { within } from "../plugins/discover.ts";
import type { WorkerBaseRequest, WorkerBundle } from "../workers/base.ts";
import type { BaseBundle, BasePlatform } from "./bundle.ts";

/**
 * What a build memo serves: entries naming a file whose real path lies under these directories (real paths), which the
 * process never changes.
 */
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
	 * caller started. A request the memo does not keep (`#keeps`) is built every time.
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
	 * its own directory). A request the memo does not keep (`#keeps`) is built every time.
	 */
	async workerBase(
		request: WorkerBaseRequest,
		build: () => Promise<WorkerBundle>,
		context: Context,
	): Promise<WorkerBundle> {
		if (!this.#keeps(request.entry)) return build();
		return kept(this.#workerBases, JSON.stringify([request.entry, request.conditions]), build, context);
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

	/**
	 * Whether the memo keeps a request for `entry`: an absolute, normalized path naming a file whose real path lies under
	 * the memo's directories, so a link out of them is no way in. Any other entry is built every time: a relative one
	 * (esbuild resolves it against the working directory it saved when it loaded, maybe not this process's now), one not
	 * normalized (esbuild drops a `..` after a link lexically, the kernel follows the link: another file), a package
	 * specifier, a directory (esbuild takes its index, or a sibling file it completes with an extension), a path missing
	 * its extension. Synchronous: a lookup takes or joins its build in the turn it was asked, so a close before the
	 * owner's build settles is seen, and a bypassed build starts at once. A request is kept by its entry as spelled.
	 */
	#keeps(entry: string): boolean {
		if (!isAbsolute(entry) || resolve(entry) !== entry) return false;
		try {
			if (!statSync(entry).isFile()) return false;
			const real = realpathSync.native(entry);
			return this.#under.some((dir) => within(dir, real));
		} catch {
			// No such file.
			return false;
		}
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
