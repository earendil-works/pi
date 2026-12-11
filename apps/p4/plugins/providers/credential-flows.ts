// The sign-in flows on the server (`CredentialFlows`, generic by flow): one entry per flow, keyed by its name, each
// with how it signs in and running it to a credential; the attempts (`credential-sign-ins.ts`) run any flow the same
// way. This plugin contributes the model providers' flows: one per built-in kind, named as the kind, its methods from
// the built-in list's labels (`kinds.ts`, pinned to pi-ai's `provider.auth`), running its pi-ai provider's own login
// (OAuth, or an API key), the provider loaded when a sign-in starts. Other plugins add theirs (the MCP server's).

import type { Credential, FacetHost, JsonValue, P4Principal, Provider } from "@earendil-works/p4/v1";
import { type CredentialFlow, CredentialFlows, type CredentialMethod } from "./contract.server.ts";
import type { FlowName } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModelProviderStore } from "./own.server.ts";
import { firstByKey } from "./registries.ts";

/** Serves `CredentialFlows` on `host`: every contribution's flows by name, the first by plugin name keeping one. */
export function serveCredentialFlows(host: FacetHost<P4Principal>): void {
	host.serve(CredentialFlows, { compose: firstByKey((flow: CredentialFlow) => flow.flow) });
}

/** The labels of a provider's sign-in methods (pi-ai's texts): OAuth's, and its API key's when the key has a login. */
export type SignInLabels = { readonly oauth?: string; readonly apiKey?: string };

/**
 * The flow of model provider kind `flow` (its kind's name), signing in with the pi-ai provider `load` answers: by OAuth
 * when `labels` has it (first: a subscription, mostly), by an API key when it has the key's.
 */
export function modelProviderFlow(flow: FlowName, labels: SignInLabels, load: () => Promise<Provider>): CredentialFlow {
	const methods: CredentialMethod[] = [
		...(labels.oauth === undefined
			? []
			: [{ method: "oauth", label: messages.message("providerText", labels.oauth) }]),
		...(labels.apiKey === undefined
			? []
			: [{ method: "api_key", label: messages.message("providerText", labels.apiKey) }]),
	];
	return {
		flow,
		methods,
		run: async (interaction, { method }, ctx) => {
			const { oauth, apiKey } = (await load()).auth;
			// A sign-in cancelled while its provider loaded starts no login (one may start work outside, a listener).
			interaction.signal.throwIfAborted();
			let credential: Credential;
			if (method === "oauth" && oauth !== undefined) {
				// The device id some providers sign in with, made at the first sign-in that needs it.
				const deviceId = await (await ctx.get(ModelProviderStore, {})).device({}, ctx);
				interaction.signal.throwIfAborted();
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
