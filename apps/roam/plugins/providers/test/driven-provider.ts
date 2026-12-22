// A test model provider kind whose models a test drives (the providers plugin's tests): the faux kind
// (`pi.test-model-provider.faux`, served by this facet instead of the test model provider's) whose `models` list reads
// an ordered source the test controls. `rows`: its source attaches with one model and the test fails it or heals it
// with the same rows (`fail`, `heal`); `helper`: `modelRows` over a value the test fails or heals; `first-fails`: its
// source throws at every attach (a list that never gives a first value); `unlisted`: its models can't be listed
// (`info.catalog` failed, no models). It counts its attaches and tells when its source's object closed.

import {
	BACKGROUND_CONTEXT,
	constant,
	defineFacet,
	invalid,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { FauxModelProvider } from "../../../test/faux-model-provider.ts";
import { DEFAULT_PROMPT_CACHE, type ModelCatalog, type ModelInfo } from "../contract.ts";
import { messages } from "../messages.ts";
import { ModelRows, modelRows } from "../model-rows.ts";
import { own } from "./own-ids.ts";

/** How a driven provider's models behave (see the file's head). */
export type DrivenMode = "rows" | "helper" | "first-fails" | "unlisted";

/** A driven provider: its facet, and what the test drives and reads of it. */
export type DrivenProvider = {
	/** Served as the test model provider's plugin (`pi.test-model-provider`). */
	readonly facet: PluginFacet<PiRoamPrincipal>;
	/** Its one model. */
	readonly model: ModelInfo;
	/** How many times its source attached. */
	attaches(): number;
	/** Resolves at its source's first attach. */
	readonly entered: Promise<void>;
	/** Resolves at its source's second attach. */
	readonly retried: Promise<void>;
	/** Resolves once its source's object closed. */
	readonly closed: Promise<void>;
	/** Fails its models (`rows`, `helper`). */
	fail(): void;
	/** Heals them with the same rows (`rows`, `helper`). */
	heal(): void;
};

/** The driven source (one per test process: a test file is one). */
const DrivenRows = plugin("pi.test-model-provider").local("test-driven-rows", {
	version: 1,
	params: {},
	members: { rows: ModelRows },
});

/** A provider driven as `mode` says. */
export function drivenProvider(mode: DrivenMode): DrivenProvider {
	const model: ModelInfo = {
		model: own.model("m"),
		name: "M",
		reasoning: false,
		thinkingLevels: ["off"],
		contextWindow: 1,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	};
	let attaches = 0;
	let fail = () => {};
	let heal = () => {};
	const entered = Promise.withResolvers<void>();
	const retried = Promise.withResolvers<void>();
	const closed = Promise.withResolvers<void>();
	const catalog: ModelCatalog =
		mode === "unlisted"
			? { kind: "failed", message: messages.message("modelsUnlisted"), details: "the test's provider lists none" }
			: { kind: "listed" };
	const facet = defineFacet((host) => {
		host.serve(DrivenRows, (_params, self) => {
			self.open(
				async () => null,
				() => closed.resolve(),
			);
			if (mode === "helper") {
				const failed = self.writable(false);
				fail = () => failed.set(true);
				heal = () => failed.set(false);
				return {
					rows: modelRows(
						self,
						self.derive([failed], ([bad]) => {
							if (bad) throw new Error("the test's failure");
							return [model];
						}),
					),
				};
			}
			if (mode === "unlisted") return { rows: modelRows(self, constant([])) };
			return {
				rows: self.ordered(async (observer, ctx) => {
					attaches++;
					entered.resolve();
					if (attaches > 1) retried.resolve();
					if (mode === "first-fails") throw new Error("the test's models can't be read");
					fail = () => observer.advance({ kind: "failed", error: new Error("the test's failure") }, ctx);
					heal = () =>
						observer.advance({ kind: "value", value: [model], ops: [["r", [model]]], retired: false }, ctx);
					return { value: [model], detach: () => {} };
				}),
			};
		});
		thingServer(host, FauxModelProvider, {
			implement: ({ self }) => ({
				info: constant({
					providerType: own.providerType("faux"),
					providerName: "Driven",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog,
				}),
				models: self.list("models", self.get(DrivenRows, {}).rows).value,
				authorize: async () => ({ auth: { apiKey: "test" } }),
				signInAgain: async () => {
					throw invalid("args", "the driven provider: nothing to sign in to");
				},
				modelsRefreshedAt: constant({ kind: "none" as const }),
				refreshModels: async () => {
					throw invalid("args", "the driven provider: nothing to refresh");
				},
				promptCache: constant(DEFAULT_PROMPT_CACHE),
				setPromptCache: async () => {
					throw invalid("args", "the driven provider: its prompt cache settings are fixed");
				},
			}),
		});
	});
	return {
		facet: { name: "pi.test-model-provider", facet },
		model,
		attaches: () => attaches,
		entered: entered.promise,
		retried: retried.promise,
		closed: closed.promise,
		fail: () => fail(),
		heal: () => heal(),
	};
}

/** The kinds of the calls a watch got, in order, and a wait for the `n`-th, named `what` (a case that times out names it). */
export type Frames = { readonly kinds: string[]; seen(n: number, what: string): Promise<void> };

/** Records the calls of `watch` (started here). */
export function framesOf(watch: { start(listener: (call: { readonly kind: string }) => Promise<void>): void }): Frames {
	const kinds: string[] = [];
	const waits: { readonly n: number; readonly done: () => void }[] = [];
	watch.start(async (call) => {
		kinds.push(call.kind);
		for (const wait of waits.filter(({ n }) => kinds.length >= n)) wait.done();
	});
	return {
		kinds,
		seen: (n, what) => {
			within(what, BACKGROUND_CONTEXT);
			return kinds.length >= n
				? Promise.resolve()
				: new Promise<void>((resolve) => {
						waits.push({ n, done: resolve });
					});
		},
	};
}
