// One model provider's account (`model-provider-account.ts`): its provider loaded when the object activates, which
// goes live only with its models (no holder reads an account without them); its account's models cut to the row's
// ids; `null` for a thing without a row of its provider, or a provider no plugin contributes; a provider's models
// shared by its accounts, each copied only once some account's cut has it, read again only for a new entry of that
// provider, and let go with the entry.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	type Provider,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { collected } from "../../../test/until.ts";
import { ModelProviderTypes } from "../contract.server.ts";
import { ModelProviderV1, type ProviderId } from "../contract.ts";
import { modelInfo } from "../model-provider-account.ts";
import { ModelProviderAccount, ModelProviderStore } from "../own.server.ts";
import { own } from "./own-ids.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

/** A provider of two models whose account has the first only. */
const provider: Provider = {
	...fauxProvider({ provider: "test-gated", models: [{ id: "small" }, { id: "large" }] }).provider,
	filterModels: (models) => models.filter(({ id }) => id === "small"),
};

/** An API key credential. */
const KEY = { type: "api_key", key: "k" } as const;

/** Lets the event loop turn a few times (what was ready to run has run). */
async function turns(): Promise<void> {
	for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

describe("the account", () => {
	it("loads its provider when it activates, and goes live only with its models", async () => {
		let loads = 0;
		let gate: Promise<void> = Promise.resolve();
		const open = Promise.withResolvers<void>();
		s = await providersServer(
			[],
			[
				{
					name: "test-gated",
					facet: defineFacet((_host, self) =>
						self.contribute(ModelProviderTypes, [
							{
								providerType: own.providerType("test-gated"),
								name: "Gated",
								load: async () => {
									loads++;
									await gate;
									return provider;
								},
							},
						]),
					),
				},
			],
		);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		await store.create({ provider: thing, providerType: own.providerType("test-gated"), credential: KEY }, context);
		const before = loads;
		gate = open.promise;
		let account: unknown;
		const read = s.host
			.get(ModelProviderAccount, { provider: thing, providerType: own.providerType("test-gated") }, context)
			.then((ref) => {
				account = ref.account.value;
			});
		await turns();
		assert.equal(account, undefined, "not live while its provider loads");
		assert.equal(loads, before + 1);
		open.resolve();
		await read;
		const small = provider.getModels().filter(({ id }) => id === "small");
		assert.deepEqual(account, {
			providerType: "test-gated",
			providerName: "Gated",
			models: [JSON.parse(JSON.stringify(small[0]))],
			infos: small.map(modelInfo),
		});
	});

	it("is null for a thing without a row of its provider, and for a provider no plugin contributes", async () => {
		const other = fauxProvider({ provider: "test-other", models: [{ id: "small" }] }).provider;
		s = await providersServer([
			{ flow: own.flow("test.gated"), provider },
			{ flow: own.flow("test.other"), provider: other },
		]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		await store.create({ provider: thing, providerType: own.providerType("test-gated"), credential: KEY }, context);
		const read = async (provider: ProviderId, providerType: string) =>
			(await s!.host.get(ModelProviderAccount, { provider, providerType: own.providerType(providerType) }, context))
				.account.value;
		assert.equal(await read(ids.thing("no-row", ModelProviderV1), "test-gated"), null);
		assert.equal(await read(thing, "test-other"), null);
		assert.notEqual(await read(thing, "test-gated"), null);
	});

	it("copies no model outside its cut, and shares its provider's definitions with the other accounts", async () => {
		let reads = 0;
		const [small, large] = provider.getModels();
		const counted: Provider = {
			...provider,
			id: "test-counted",
			// The large model's endpoint, counted: only a copy of its definition reads it.
			getModels: () => [
				{ ...small!, provider: "test-counted" },
				{
					...large!,
					provider: "test-counted",
					get baseUrl() {
						reads++;
						return "https://example.invalid";
					},
				},
			],
		};
		s = await providersServer([{ flow: own.flow("test.counted"), provider: counted }]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const things = [await s.thing(), await s.thing()];
		for (const thing of things) {
			await store.create(
				{ provider: thing, providerType: own.providerType("test-counted"), credential: KEY },
				context,
			);
		}
		const [one, two] = await Promise.all(
			things.map(
				async (thing) =>
					(
						await s!.host.get(
							ModelProviderAccount,
							{ provider: thing, providerType: own.providerType("test-counted") },
							context,
						)
					).account.value,
			),
		);
		assert.deepEqual(
			one?.infos.map(({ model }) => model),
			["small"],
		);
		assert.equal(reads, 0, "the large model, cut away, was copied");
		assert.equal(one?.models[0], two?.models[0], "each account made its own copy");
	});

	it("reads its provider's models again for a new entry of its provider only", async () => {
		let catalogs = 0;
		const counted: Provider = {
			...provider,
			id: "test-counted",
			getModels: () => {
				catalogs++;
				return provider.getModels();
			},
		};
		const other = (): PluginFacet<P4Principal> => ({
			name: "test-other",
			facet: defineFacet((_host, self) =>
				self.contribute(ModelProviderTypes, [
					{ providerType: own.providerType("test-other"), name: "Other", load: async () => provider },
				]),
			),
		});
		s = await providersServer([{ flow: own.flow("test.counted"), provider: counted }], [other()]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		await store.create({ provider: thing, providerType: own.providerType("test-counted"), credential: KEY }, context);
		await s.host.root(async (ctx) => {
			const account = await ctx.get(ModelProviderAccount, {
				provider: thing,
				providerType: own.providerType("test-counted"),
			});
			assert.notEqual(account.account.value, null);
			const before = catalogs;
			await s!.w.reload("test-other", context, other().facet);
			await turns();
			assert.equal(catalogs, before, "another provider's change read this one's models again");
		}, context);
	});

	it("lets its provider's shared models go with the registry's entry", async () => {
		s = await providersServer([{ flow: own.flow("test.gated"), provider }]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const thing = await s.thing();
		await store.create({ provider: thing, providerType: own.providerType("test-gated"), credential: KEY }, context);
		const kept = await s.host.root(async (ctx) => {
			const account = await ctx.get(ModelProviderAccount, {
				provider: thing,
				providerType: own.providerType("test-gated"),
			});
			return new WeakRef(account.account.value!.infos[0]!);
		}, context);
		await s.close();
		s = undefined;
		assert.ok(await collected([kept]), "a provider's models outlived its entry");
	});
});
