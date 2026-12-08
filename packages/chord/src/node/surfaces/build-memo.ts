// A build memo for a test harness (ERNDL-1586; decision "A build memo for test harnesses"): a surface's base bundle
// kept for the life of the process, by its request, for base entries under the directories the harness names. Its
// contract, not a check: those directories (a checkout) do not change while the process runs. Tests edit copies,
// never the checkout. An edit made there during a run (a developer's) reaches the processes started after it, and
// fails, at their end, the processes then running whose kept base read the file (their results may come from the old
// base): `changedInputs` names it to their harness, which fails loudly; rerun them. It detects changed recorded inputs
// only, not a changed resolution: the contract covers the checkout's dependencies and resolution metadata too. The
// memo checks nothing before a reuse (three rounds of validating resolution each found another way esbuild consults
// the file system unrecorded).
// Production passes none: a server builds its base once per start. One build per request at a time; failures never
// kept.

import { readFileSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { awaitWithContext, type Context } from "../../context/index.ts";
import { contentHash } from "../plugins/base-inputs.ts";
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

/** Base bundles kept for the life of the process: a test harness's (`webSurface`'s `memo`). */
export class BuildMemo {
	readonly #under: readonly string[];
	/** Each request's kept base, or its build under way. */
	readonly #kept = new Map<string, Kept>();

	constructor(options: BuildMemoOptions) {
		this.#under = options.under;
	}

	/**
	 * The base kept for `request`, or `build()`'s, kept from then on; waits no longer than `context` for a build another
	 * caller started. A request whose entry lies outside the memo's directories is built every time.
	 */
	async base(request: BundleRequest, build: () => Promise<BaseBundle>, context: Context): Promise<BaseBundle> {
		if (!this.#under.some((dir) => within(dir, request.entry))) return build();
		const key = JSON.stringify([
			request.entry,
			request.platform,
			request.prefix,
			request.resolution.conditions,
			request.resolution.tsconfig,
		]);
		for (;;) {
			const kept = this.#kept.get(key);
			if (kept?.kind === "built") return kept.result;
			if (kept === undefined) return this.#build(key, build);
			// Another caller's build: waited for (bounded by this caller), then looked at again (a failed one is gone).
			await awaitWithContext(kept.ended, context);
		}
	}

	/**
	 * The inputs of the kept bases (`node_modules` aside: packages change by an install, not an edit) whose bytes differ
	 * from what their build read, or that are gone: an edit the contract rules out, for the harness to report when its
	 * process ends. A tripwire, not a validation: an edit restored meanwhile, a new file resolution would now prefer, a
	 * `package.json`, tsconfig or link change and an install leave the recorded inputs as they were. Synchronous, for an
	 * `exit` handler.
	 */
	changedInputs(): string[] {
		const changed: string[] = [];
		for (const kept of this.#kept.values()) {
			if (kept.kind !== "built") continue;
			for (const [file, hash] of kept.result.inputs) {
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

	/** Builds `key`, its entry `building` meanwhile; keeps the result, or forgets the key when the build fails. */
	async #build(key: string, build: () => Promise<BaseBundle>): Promise<BaseBundle> {
		const ended = Promise.withResolvers<void>();
		this.#kept.set(key, { kind: "building", ended: ended.promise });
		try {
			const result = await build();
			this.#kept.set(key, { kind: "built", result });
			return result;
		} catch (error) {
			this.#kept.delete(key);
			throw error;
		} finally {
			ended.resolve();
		}
	}
}

/** A request's kept base, or its build under way (`ended` once it settled, however). */
type Kept =
	| { readonly kind: "building"; readonly ended: Promise<void> }
	| { readonly kind: "built"; readonly result: BaseBundle };

/** Whether `path` is `dir` or lies under it: a `..` component leaves it, a name beginning with two dots does not. */
function within(dir: string, path: string): boolean {
	const rest = relative(dir, path);
	return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}
