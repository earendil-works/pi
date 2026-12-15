// The prompt cache tiers of a model provider's models on the server (`prompt-cache-tiers.ts`): read from each listed
// model's definition as its kind gives it, whatever the kind (a built-in kind's pi-ai models: Anthropic's have tiers,
// OpenAI's none; a plugin's own kind alike); read again when its models change; a definition that can't be read
// leaves the tiers unknown (none) and the models listed.

import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	type Api,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	invalid,
	type Model,
	plugin,
	until,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { testModelProvider, within } from "@earendil-works/p4/v1/testing";
import { FauxModelProvider } from "../../../test/faux-model-provider.ts";
import { ModelDefinitions } from "../contract.server.ts";
import {
	BUILT_IN_MODEL_PROVIDERS,
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	ModelProviderPromptCache,
	type PromptCacheTier,
	type ProviderId,
} from "../contract.ts";
import { ModelRows, modelRows } from "../model-rows.ts";
import { ModelProviderModels } from "../own.ts";
import { tiersIn } from "../prompt-cache-tiers.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const kindNamed = (name: string) => BUILT_IN_MODEL_PROVIDERS.find((Kind) => Kind.name === `pi.providers.${name}`)!;

/** A model's summary, named `id`. */
const info = (id: string): ModelInfo => ({
	model: own.model(id),
	name: id,
	reasoning: false,
	contextWindow: 1,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** The faux kind's models, as the test sets them. */
const Listed = plugin("pi.test-model-provider").local("tiers-listed", {
	version: 1,
	params: {},
	members: { rows: ModelRows },
});

/**
 * The faux kind served with the models the test lists (`list`) and definitions the test gives (`defined`: a model's
 * `promptCache` by id; `fails`: every definition read throws).
 */
function listedKind() {
	let list: (models: readonly ModelInfo[]) => void = () => {};
	const defined = new Map<string, Model<Api>["promptCache"]>();
	const state = { fails: false };
	const facet = defineFacet((host, self) => {
		host.serve(Listed, (_params, object) => {
			const models = object.writable<ModelInfo[]>([]);
			list = (rows) => models.set([...rows]);
			return {
				rows: modelRows(
					object,
					object.derive([models], ([rows]) => rows),
				),
			};
		});
		thingServer(host, FauxModelProvider, {
			implement: ({ self: object }) => ({
				info: constant({
					providerType: own.providerType("faux"),
					providerName: "Listed",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: object.list("models", object.get(Listed, {}).rows).value,
				authorize: async () => ({ auth: { apiKey: "test" } }),
				signInAgain: async () => {
					throw invalid("args", "nothing to sign in to");
				},
				modelsRefreshedAt: constant({ kind: "none" as const }),
				refreshModels: async () => {
					throw invalid("args", "nothing to refresh");
				},
				promptCache: constant(DEFAULT_PROMPT_CACHE),
				setPromptCache: async () => DEFAULT_PROMPT_CACHE,
			}),
		});
		self.contribute(ModelDefinitions, [
			{
				kind: FauxModelProvider.name,
				definition: async (_provider, model) => {
					if (state.fails) throw new Error("the test's definitions can't be read");
					const promptCache = defined.get(model);
					return { id: model, ...(promptCache === undefined ? {} : { promptCache }) };
				},
			},
		]);
	});
	return {
		facet: { name: "pi.test-model-provider", facet },
		list: (rows: readonly ModelInfo[]) => list(rows),
		defined,
		state,
	};
}

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
	mock.restoreAll();
});

/** Runs `fn` with `provider`'s tiers held, and a wait until they are `expected` (named `what`). */
function withTiers(
	provider: ProviderId,
	fn: (become: (expected: readonly PromptCacheTier[], what: string) => Promise<void>) => Promise<void>,
): Promise<void> {
	return s!.host.root(async (ctx) => {
		const ref = await ctx.get(ModelProviderPromptCache, { provider });
		await fn(async (expected, what) => {
			await until(ref.tiers, (tiers) => isDeepStrictEqual(tiers, expected), within(what, ctx));
		});
	}, context);
}

describe("a model provider's prompt cache tiers", () => {
	it("are read from a built-in kind's pi-ai models: Anthropic's tiers", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const anthropic = await s.make(ann, s.pi, kindNamed("anthropic"));
		const openai = await s.make(ann, s.pi, kindNamed("openai"));
		const tiers = [
			{ retention: "short", seconds: 300 },
			{ retention: "long", seconds: 3600 },
		] as const;
		await withTiers(anthropic, (become) => become(tiers, "Anthropic's tiers"));
		// None from the start: OpenAI's models have no tiers (what a read finds of them: `tiersIn`'s case).
		await withTiers(openai, (become) => become([], "none of OpenAI's"));
	});

	it("follow a plugin kind's models as they change, and are none while a definition can't be read", async () => {
		const listed = listedKind();
		s = await providersServer([], [listed.facet]);
		const ann = await s.person("Ann");
		const workspace = await s.workspace("s1");
		const provider = await testModelProvider(s, { workspace, by: ann }, context);
		listed.defined.set("a", { short: 300 });
		listed.defined.set("b", { short: 600, long: 3600 });
		listed.list([info("a")]);
		const reported = mock.method(console, "error", () => {});
		await withTiers(provider, async (become) => {
			await become([{ retention: "short", seconds: 300 }], "the first model's tier");
			listed.list([info("a"), info("b")]);
			await become(
				[
					{ retention: "short", seconds: 300 },
					{ retention: "short", seconds: 600 },
					{ retention: "long", seconds: 3600 },
				],
				"the tiers of both, read again at the change",
			);
			assert.equal(reported.mock.callCount(), 0);
			listed.state.fails = true;
			listed.list([info("b")]);
			await become([], "none while a definition can't be read");
			assert.match(String(reported.mock.calls[0]?.arguments[0]), /reading the prompt cache tiers/);
		});
		await s.host.root(async (ctx) => {
			const models = await ctx.get(ModelProviderModels, { provider });
			assert.deepEqual(
				(await until(models.models, ({ rows }) => rows.length === 1, within("the models listed", ctx))).rows.map(
					({ model }) => model,
				),
				["b"],
			);
		}, context);
	});
});

describe("tiersIn", () => {
	it("lists each tier and lifetime once, short first, then by lifetime; none for models without tiers", () => {
		assert.deepEqual(
			tiersIn([{ promptCache: { long: 3600, short: 300 } }, undefined, {}, { promptCache: { short: 120 } }]),
			[
				{ retention: "short", seconds: 120 },
				{ retention: "short", seconds: 300 },
				{ retention: "long", seconds: 3600 },
			],
		);
		assert.deepEqual(tiersIn([{}, undefined]), []);
	});
});
