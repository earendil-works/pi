// The providers plugin's server with logins following environment variables, for its tests of them: a stand-in API key
// provider's kind (`test-env`) beside the plugin, the shell environment plugin a stand-in (`shell-stand-in.ts`) when a
// test passes one, and `login`, a login of a key made as server code makes one, following a variable or used as stored.

import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	type Provider,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { LoginSourceInfo, ModelProviderInput, ModelProviderV1, type ProviderId } from "../contract.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { ModelProviderStore } from "../own.server.ts";
import { providersPlugin } from "../plugin.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer } from "./server-world.ts";

export const TEST_ENV = own.providerType("test-env");

export const Kind = providersPlugin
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

/** The providers plugin's server with the `test-env` kind and `more`; `login` makes a login there. */
export async function envWorld(more: readonly PluginFacet<P4Principal>[] = []): Promise<{
	readonly s: ProvidersServer;
	login(key: string, variable?: string): Promise<ProviderId>;
}> {
	const provider = apiKeyProvider();
	const s = await providersServer(
		[{ flow: flowOf(Kind), provider }],
		[
			...more,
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
	/** A login of `key`, following `variable` (none: used as stored), made as server code makes one. */
	const login = async (key: string, variable?: string) => {
		const thing = await s.thing();
		const source = variable === undefined ? undefined : ({ kind: "env", variable } as const);
		const signIn = await holdProviderSignIn(
			s.host,
			{ provider: thing, providerType: TEST_ENV, flow: flowOf(Kind), credential: { type: "api_key", key }, source },
			context,
		);
		await (await s.host.get(ModelProviderStore, {}, context)).create(signIn, context);
		return thing;
	};
	return { s, login };
}
