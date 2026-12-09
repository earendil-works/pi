// A built-in model provider's sign-in flow, contributed to Auth. The provider is loaded only when sign-in runs.

import type { Credential, FlowName, JsonValue, Provider } from "@earendil-works/p4/v1";
import type { CredentialFlow, CredentialMethod } from "@earendil-works/p4/v1/server";
import { ModelProviderStore } from "./contract.server.ts";
import { messages } from "./messages.ts";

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
