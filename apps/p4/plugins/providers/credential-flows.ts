// The model providers' flows contributed to Auth: one per built-in kind, named as the kind, its methods from
// the built-in list's labels (`kinds.ts`, pinned to pi-ai's `provider.auth`), running its pi-ai provider's own login
// (OAuth, or an API key), the provider loaded when a sign-in starts (`piAiFlow`, which the Radius plugin's sign-in
// runs too). Its failures are pi-ai's (`failures: "pi-ai"`): Auth passes on only what its table of them keeps, so a
// provider's answer never reaches the person's page. Other plugins add theirs (the MCP server's).

import type { Credential, JsonValue, Provider } from "@earendil-works/p4/v1";
import type { FlowName } from "@earendil-works/p4/v1/auth";
import type { CredentialFlow, CredentialMethod } from "@earendil-works/p4/v1/server/auth";
import { messages } from "./messages.ts";
import { ModelProviderStore } from "./own.server.ts";

/**
 * The labels of a provider's sign-in methods (pi-ai's texts): OAuth's, and its API key's when the key has a login; and
 * whether its OAuth shows a device code only (`deviceCode`), else it opens the provider's page first.
 */
export type SignInLabels = { readonly oauth?: string; readonly apiKey?: string; readonly deviceCode?: true };

/**
 * The flow of model provider kind `flow` (its kind's name), signing in with the pi-ai provider `load` answers: by OAuth
 * when `labels` has it (first: a subscription, mostly; opening the provider's page first unless it shows a device code
 * only), by an API key when it has the key's.
 */
export function modelProviderFlow(flow: FlowName, labels: SignInLabels, load: () => Promise<Provider>): CredentialFlow {
	return piAiFlow(
		flow,
		[
			...(labels.oauth === undefined
				? []
				: [
						{
							method: "oauth",
							label: messages.message("providerText", labels.oauth),
							...(labels.deviceCode === true ? {} : { browser: true as const }),
						},
					]),
			...(labels.apiKey === undefined
				? []
				: [{ method: "api_key", label: messages.message("providerText", labels.apiKey) }]),
		],
		load,
	);
}

/**
 * Flow `flow` signing in with pi-ai's provider that `load` answers (loaded when a sign-in starts), by its `methods`:
 * `"oauth"` (its OAuth login) and `"api_key"` (its API key's login). Its failures are pi-ai's.
 */
export function piAiFlow(
	flow: FlowName,
	methods: readonly CredentialMethod[],
	load: () => Promise<Provider>,
): CredentialFlow {
	return {
		flow,
		methods,
		failures: "pi-ai",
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
