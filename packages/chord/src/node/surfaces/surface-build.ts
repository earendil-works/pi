// A client surface's build (owner decision "A" on startup cost): its base bundle and its kind's first published set,
// made off the server's start: the kit starts it right after the server listens, and every request for the page or a
// surface file waits for it (and starts it when nothing did). A base that does not build fails only what needs it:
// those requests answer 503, the server runs on. Built from the real files at every start; a change of a file it read
// asks for a restart (decision "A base change answers restart needed": the app records `inputs` with
// `Plugins.watchBase`). What the scripts objects show (building, then each set) is followed, never pushed.

import { awaitWithContext, BACKGROUND_CONTEXT, type Context, withCancel } from "../../context/index.ts";
import type { FollowAttach, FollowObserver } from "../../host/index.ts";
import type { ScriptSet, ScriptsState } from "../../surfaces/index.ts";
import type { HttpResponse } from "../http/index.ts";
import type { BaseInputs, Built, Plugins, RolloutStep } from "../plugins/index.ts";
import type { BuildMemo } from "./build-memo.ts";
import { type BaseBundle, type BasePlatform, type BaseResolution, buildBase, processConditions } from "./bundle.ts";
import { PublishedScripts } from "./published.ts";
import type { PagePosition } from "./script-positions.ts";
import { served } from "./served.ts";

/** How a surface's build ended: built (its base bundle's hash and inputs), or failed (esbuild's failure). */
export type SurfaceBuilt =
	| { readonly kind: "built"; readonly base: string; readonly inputs: BaseInputs }
	| { readonly kind: "failed"; readonly error: unknown };

/** What a surface builds: its kind, entry, how its base resolves, the plugins component. */
export type SurfaceBuildOptions = {
	readonly kind: string;
	readonly entry: string;
	readonly resolution: BaseResolution;
	readonly plugins: Plugins;
	/** Base bundles kept across the process's surfaces (a test harness's); without one, the surface builds its own. */
	readonly memo?: BuildMemo;
};

/** A built surface's parts, or why there are none. */
type Outcome =
	| { readonly kind: "built"; readonly base: BaseBundle; readonly published: PublishedScripts }
	| { readonly kind: "failed"; readonly error: unknown };

/** What the scripts objects show until the first set is published. */
const BUILDING: ScriptsState = { kind: "building" };

/** A surface's base bundle and first set, built once, after the server's load. */
export class SurfaceBuild {
	readonly #platform: BasePlatform;
	readonly #prefix: string;
	readonly #options: SurfaceBuildOptions;
	/** The surface's lifetime: its close (or its context's abort) ends the build, its child killed. */
	readonly #own: { readonly context: Context; readonly cancel: (reason?: unknown) => void };
	#building: Promise<Outcome> | undefined;
	#outcome: Outcome | undefined;
	/** What the scripts objects show, and the observers following it (`attach`). */
	#state: ScriptsState = BUILDING;
	readonly #observers = new Set<FollowObserver<unknown>>();

	constructor(platform: BasePlatform, prefix: string, options: SurfaceBuildOptions, context: Context) {
		this.#platform = platform;
		this.#prefix = prefix;
		this.#options = options;
		this.#own = withCancel(context);
	}

	/** How the build ended, once it did. */
	get built(): SurfaceBuilt | undefined {
		return this.#outcome === undefined ? undefined : publicOutcome(this.#outcome);
	}

	/**
	 * Builds the base bundle and publishes the kind's first set (its plugins' facets built on first use), once (after
	 * the server's load: the scripts objects must be served). Shared by every waiter, so no caller's abort ends it (the
	 * surface's close does). Never rejects: its outcome.
	 */
	async build(): Promise<SurfaceBuilt> {
		return publicOutcome(await this.#ready());
	}

	/**
	 * The response for a file of the built surface (its base bundle's, a published set's), encoded as `accepts` (the
	 * request's `Accept-Encoding`) allows; 503 when the build failed.
	 */
	async file(path: string, accepts: string | null): Promise<HttpResponse> {
		const outcome = await this.#ready();
		if (outcome.kind === "failed") return { kind: "error", status: 503 };
		return served(outcome.base.files.get(path) ?? outcome.published.file(path), accepts);
	}

	/** The built parts for a request (the build started when nothing did), `undefined` when it failed. */
	async parts(): Promise<{ readonly base: BaseBundle; readonly published: PublishedScripts } | undefined> {
		const outcome = await this.#ready();
		return outcome.kind === "built" ? outcome : undefined;
	}

	/**
	 * Where a position a page's stack names in a published file is in its plugin's sources (`PublishedScripts`'
	 * `pagePosition`); `undefined` until the build published its first set, and after a failed build.
	 */
	pagePosition(url: string, line: number, column: number, fn?: string): PagePosition | undefined {
		return this.#outcome?.kind === "built" ? this.#outcome.published.pagePosition(url, line, column, fn) : undefined;
	}

	/** Follows what the scripts objects show (`self.follow`): building, then each set published. */
	readonly attach: FollowAttach<ScriptsState> = async (observer) => {
		this.#observers.add(observer);
		return { value: this.#state, detach: () => void this.#observers.delete(observer) };
	};

	/**
	 * The rollout step publishing the kind's current set as the rollout applied it, after the build: a failed build
	 * fails the step's one host (`name`), whose plugins stay dirty; the rollout's abort ends its wait for the build (the
	 * step rejects, the rollout stops there; the build goes on).
	 */
	step(name: string): RolloutStep {
		return {
			name,
			kinds: [this.#options.kind],
			reload: async (_built: Built, context: Context) => {
				const { plugins, kind } = this.#options;
				// Read as the rollout applied its build, before the wait below lets another rollout change the set.
				const current = plugins.current(kind);
				const outcome = await awaitWithContext(this.#ready(), context);
				if (outcome.kind === "failed") return { hosts: [{ kind: "failed", host: name, error: outcome.error }] };
				const scripts = current ?? (await plugins.scripts(kind, context));
				const { plugins: changed, failed } = outcome.published.publish(scripts);
				this.#show(outcome.published.set);
				return { hosts: [{ kind: "reloaded", host: name, report: { plugins: changed, failed, objects: [] } }] };
			},
		};
	}

	/** Ends the surface's own work: a build under way stops, its child killed. */
	close(): void {
		this.#own.cancel(new Error("chord: the surface closed"));
		this.#observers.clear();
	}

	/** The build, started once. */
	#ready(): Promise<Outcome> {
		this.#building ??= this.#run().then((outcome) => {
			this.#outcome = outcome;
			return outcome;
		});
		return this.#building;
	}

	/** Builds the base bundle (in the base child), takes the kind's current set as the first and publishes it. */
	async #run(): Promise<Outcome> {
		const { kind, entry, resolution, plugins, memo } = this.#options;
		const context = this.#own.context;
		try {
			// The kind's plugins build here while the base builds in its own process.
			const scripts = plugins.scripts(kind, context);
			scripts.catch(() => {});
			// The conditions resolved once, for the build and the memo's key alike (`NODE_OPTIONS` may change meanwhile).
			const conditions = resolution.conditions ?? processConditions(process.execArgv, process.env.NODE_OPTIONS);
			const resolved = { ...resolution, conditions };
			const fresh = () => buildBase(entry, this.#platform, this.#prefix, resolved, context);
			const request = { entry, platform: this.#platform, prefix: this.#prefix, resolution: resolved };
			const base = await (memo === undefined ? fresh() : memo.base(request, fresh, context));
			const published = new PublishedScripts(this.#prefix, base.hash);
			published.publish(await scripts);
			this.#show(published.set);
			return { kind: "built", base, published };
		} catch (error) {
			return { kind: "failed", error };
		}
	}

	/** Shows `set` to the scripts objects, unless they show it already. */
	#show(set: ScriptSet): void {
		if (this.#state.kind === "built" && this.#state.set === set) return;
		const state: ScriptsState = { kind: "built", set };
		this.#state = state;
		for (const observer of this.#observers) {
			observer.advance({ kind: "value", value: state, ops: [["r", state]], retired: false }, BACKGROUND_CONTEXT);
		}
	}
}

/** `outcome` as callers see it. */
function publicOutcome(outcome: Outcome): SurfaceBuilt {
	return outcome.kind === "built"
		? { kind: "built", base: outcome.base.hash, inputs: outcome.base.inputs }
		: { kind: "failed", error: outcome.error };
}
