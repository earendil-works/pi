// The logins following an environment variable as other plugins' server code reaches them (`EnvLogins`,
// `env-logins.ts`), on the providers plugin's server with a stand-in API key provider: `variables` answers each
// variable a login follows once, never one of a login used as stored; `keyChanged` hands a variable's new key to every
// login following it, which then authorizes with it, and changes nothing for a variable no login follows. The store's
// rules behind it (the token guard, a restored Pi's unreadable key, the log) are pinned in
// `model-provider-store.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Provider, type Reference } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { EnvLogins } from "../contract.server.ts";
import { LoginSourceInfo, ModelProviderInput, ModelProviderV1, type ProviderId } from "../contract.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { ModelProviderStore } from "../own.server.ts";
import { providersPlugin } from "../plugin.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer } from "./server-world.ts";

const TEST_ENV = own.providerType("test-env");

const Kind = providersPlugin
	.thing("test-env", {
		implements: ModelProviderV1,
		version: 1,
		make: { atLeast: "editor", for: "people" },
		ticks: {},
		input: ModelProviderInput,
	})
	.evolve((e) => e.addState("source", LoginSourceInfo));

/** A provider signing in with an API key only. */
function apiKeyProvider(): Provider {
	const faux = fauxProvider({ provider: "test-env", models: [{ id: "small" }] });
	return {
		...faux.provider,
		auth: {
			apiKey: {
				name: "Test API key",
				login: async () => ({ type: "api_key", key: "typed" }),
				resolve: async ({ credential }) =>
					credential?.type === "api_key" ? { auth: { apiKey: credential.key } } : undefined,
			},
		},
	};
}

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
let env: Reference<typeof EnvLogins>;

beforeEach(async () => {
	const provider = apiKeyProvider();
	s = await providersServer(
		[{ flow: flowOf(Kind), provider }],
		[
			{
				name: "test-env-kind",
				facet: defineFacet((host) =>
					serveBuiltInKind(host, Kind, {
						providerType: TEST_ENV,
						name: provider.name,
						load: async () => provider,
					}),
				),
			},
		],
	);
	store = await s.host.get(ModelProviderStore, {}, context);
	env = await s.host.get(EnvLogins, {}, context);
});

afterEach(() => s.close());

/** A login of `key`, following `variable` (none: used as stored); its model provider. */
async function login(key: string, variable?: string): Promise<ProviderId> {
	const provider = await s.thing();
	const source = variable === undefined ? undefined : ({ kind: "env", variable } as const);
	const signIn = await holdProviderSignIn(
		s.host,
		{ provider, providerType: TEST_ENV, flow: flowOf(Kind), credential: { type: "api_key", key }, source },
		context,
	);
	await store.create(signIn, context);
	return provider;
}

/** The API key model provider `provider` authorizes with now. */
const keyOf = async (provider: ProviderId) => (await store.authorize({ provider }, context)).auth.apiKey;

describe("the logins following a variable", () => {
	it("answers each variable a login follows once, never a stored login's", async () => {
		await login("sk-a", "A_KEY");
		await login("sk-a", "A_KEY");
		await login("sk-b", "B_KEY");
		await login("typed");
		assert.deepEqual(await env.variables({}, context), ["A_KEY", "B_KEY"]);
	});

	it("hands a variable's new key to every login following it, and nothing to another's", async () => {
		const first = await login("sk-a", "A_KEY");
		const second = await login("sk-a", "A_KEY");
		const other = await login("sk-b", "B_KEY");
		const typed = await login("typed");
		assert.equal(await env.keyChanged({ variable: "A_KEY", key: "sk-a-2" }, context), true);
		assert.deepEqual(
			[await keyOf(first), await keyOf(second), await keyOf(other), await keyOf(typed)],
			["sk-a-2", "sk-a-2", "sk-b", "typed"],
		);
		assert.equal(await env.keyChanged({ variable: "NO_KEY", key: "sk-none" }, context), false);
	});
});
