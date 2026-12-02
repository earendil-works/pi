// One model provider's account (`model-provider-account.ts`): its provider loaded when the object activates, which
// goes live only with its models (no holder reads an account without them); its account's models cut to the row's
// ids; `null` for a thing without a row of its provider, or a provider no plugin contributes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Provider } from "@earendil-works/p4/v1";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { ModelProviderAccount, ModelProviderStore, ModelProviderTypes } from "../contract.server.ts";
import { modelInfos } from "../model-provider-account.ts";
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
								id: "test-gated",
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
		await store.create({ thing: "t1", provider: "test-gated", credential: KEY }, context);
		const before = loads;
		gate = open.promise;
		let account: unknown;
		const read = s.host.get(ModelProviderAccount, { thing: "t1", provider: "test-gated" }, context).then((ref) => {
			account = ref.account.value;
		});
		await turns();
		assert.equal(account, undefined, "not live while its provider loads");
		assert.equal(loads, before + 1);
		open.resolve();
		await read;
		const small = provider.getModels().filter(({ id }) => id === "small");
		assert.deepEqual(account, {
			provider: "test-gated",
			providerName: "Gated",
			models: [JSON.parse(JSON.stringify(small[0]))],
			infos: modelInfos(small),
		});
	});

	it("is null for a thing without a row of its provider, and for a provider no plugin contributes", async () => {
		const other = fauxProvider({ provider: "test-other", models: [{ id: "small" }] }).provider;
		s = await providersServer([
			{ flow: "test.gated", provider },
			{ flow: "test.other", provider: other },
		]);
		const store = await s.host.get(ModelProviderStore, {}, context);
		await store.create({ thing: "t1", provider: "test-gated", credential: KEY }, context);
		const read = async (thing: string, of: string) =>
			(await s!.host.get(ModelProviderAccount, { thing, provider: of }, context)).account.value;
		assert.equal(await read("t2", "test-gated"), null);
		assert.equal(await read("t1", "test-other"), null);
		assert.notEqual(await read("t1", "test-gated"), null);
	});
});
