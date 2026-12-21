// The providers plugin's server with a stand-in API key provider's kind (`test-key`) beside the plugin, and `login`, a
// login of a key made as server code makes one.

import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	type Provider,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { fauxProvider } from "@earendil-works/pi-roam/v1/worker";
import type { ProviderId } from "../contract.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { ModelProviderStore } from "../own.server.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer, testProviderKind } from "./server-world.ts";

export const TEST_KEY = own.providerType("test-key");

export const Kind = testProviderKind("test-key");

/** A provider signing in with an API key only. */
function apiKeyProvider(): Provider {
	const faux = fauxProvider({ provider: "test-key", models: [{ id: "small" }] });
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

/** The providers plugin's server with the `test-key` kind and `more`; `login` makes a login there. */
export async function keyWorld(more: readonly PluginFacet<PiRoamPrincipal>[] = []): Promise<{
	readonly s: ProvidersServer;
	login(key: string): Promise<ProviderId>;
}> {
	const provider = apiKeyProvider();
	const s = await providersServer(
		[{ flow: flowOf(Kind), provider }],
		[
			...more,
			{
				name: "test-key-kind",
				facet: defineFacet((host) =>
					serveBuiltInKind(host, Kind, {
						providerType: TEST_KEY,
						name: provider.name,
						load: async () => provider,
					}),
				),
			},
		],
	);
	/** A login of `key`, made as server code makes one. */
	const login = async (key: string) => {
		const thing = await s.thing();
		const signIn = await holdProviderSignIn(
			s.host,
			{ provider: thing, providerType: TEST_KEY, flow: flowOf(Kind), credential: { type: "api_key", key } },
			context,
		);
		await (await s.host.get(ModelProviderStore, {}, context)).create(signIn, context);
		return thing;
	};
	return { s, login };
}
