// The sign-in flows on the server (`CredentialFlows`, D393's addendum): one entry per flow, keyed by its name, each
// with how it signs in and running it to a credential; the attempts (`credential-sign-ins.ts`) run any flow the same
// way. This plugin contributes the model providers' flows: one per built-in kind, named as the kind, built from its
// pi-ai provider (its methods from `provider.auth`, running its own login: OAuth, or an API key). MCP and Radius
// sign-ins add theirs later.

import type { Credential, FacetHost, JsonValue, P4Principal, Provider } from "@earendil-works/p4/v1";
import {
	type CredentialFlow,
	CredentialFlows,
	type CredentialMethod,
	ModelProviderStore,
} from "./contract.server.ts";
import { messages } from "./messages.ts";
import { firstByKey } from "./registries.ts";

/** Serves `CredentialFlows` on `host`: every contribution's flows by name, the first by plugin name keeping one. */
export function serveCredentialFlows(host: FacetHost<P4Principal>): void {
	host.serve(CredentialFlows, { compose: firstByKey((flow: CredentialFlow) => flow.flow) });
}

/**
 * The flow of model provider kind `flow` (its kind's name), signing in with pi-ai's `provider`: by OAuth when the
 * provider offers it (first: a subscription, mostly), by an API key when its key auth has a login.
 */
export function modelProviderFlow(flow: string, provider: Provider): CredentialFlow {
	const { oauth, apiKey } = provider.auth;
	const methods: CredentialMethod[] = [
		...(oauth === undefined
			? []
			: [{ method: "oauth", label: messages.message("providerText", oauth.loginLabel ?? oauth.name) }]),
		...(apiKey?.login === undefined
			? []
			: [{ method: "api_key", label: messages.message("providerText", apiKey.name) }]),
	];
	return {
		flow,
		methods,
		run: async (interaction, { method }, ctx) => {
			let credential: Credential;
			if (method === "oauth" && oauth !== undefined) {
				// The device id some providers sign in with, made at the first sign-in that needs it.
				const deviceId = await (await ctx.get(ModelProviderStore, {})).device({}, ctx);
				credential = await oauth.login(interaction, { getDeviceId: () => deviceId });
			} else if (method === "api_key" && apiKey?.login !== undefined) {
				credential = await apiKey.login(interaction);
			} else {
				// The attempts start only a method the flow lists.
				throw new Error(`providers: ${flow} has no sign-in by ${method}`);
			}
			// pi-ai's credentials are JSON (its stores write them as files).
			return credential as unknown as JsonValue;
		},
	};
}
