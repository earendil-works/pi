// The sign-in flow over a pi-ai provider's own login (`piAiFlow`: OAuth, or an API key, the provider loaded when a
// sign-in starts): the model providers' flows contributed to Auth, one per built-in kind, named as the kind, labelled
// with the built-in list's texts (`kinds.ts`, pinned to pi-ai's `provider.auth`; `labelsOf`), and the Radius plugin's
// sign-in. Its failures are pi-ai's (`failures: "pi-ai"`): Auth passes on only what its table of them keeps, so a
// provider's answer never reaches the person's page. Other plugins add theirs (the MCP server's).

import type { Credential, JsonValue, MessageData, Provider } from "@earendil-works/p4/v1";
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
 * The labels of `piAiFlow`'s methods: OAuth's, and its API key's when the key has a login; and whether its OAuth shows
 * a device code only (`deviceCode`), else it opens the provider's page first.
 */
type PiAiLabels = { readonly oauth?: MessageData; readonly apiKey?: MessageData; readonly deviceCode?: true };

/** pi-ai's two ways a provider signs in: its OAuth login and its API key's login. */
const OAUTH = "oauth";
const API_KEY = "api_key";

/** pi-ai's own texts of a provider's sign-in methods (`SignInLabels`) as `piAiFlow`'s labels, the person's words. */
export function labelsOf({ oauth, apiKey, deviceCode }: SignInLabels): PiAiLabels {
	return {
		...(oauth === undefined ? {} : { oauth: messages.message("providerText", oauth) }),
		...(apiKey === undefined ? {} : { apiKey: messages.message("providerText", apiKey) }),
		...(deviceCode === undefined ? {} : { deviceCode }),
	};
}

/**
 * Flow `flow` signing in with pi-ai's provider that `load` answers (loaded when a sign-in starts): by OAuth when
 * `labels` has it (first: a subscription, mostly; opening the provider's page first unless it shows a device code only),
 * by an API key when it has the key's. Its failures are pi-ai's.
 */
export function piAiFlow(flow: FlowName, labels: PiAiLabels, load: () => Promise<Provider>): CredentialFlow {
	const methods: CredentialMethod[] = [
		...(labels.oauth === undefined
			? []
			: [{ method: OAUTH, label: labels.oauth, ...(labels.deviceCode === true ? {} : { browser: true as const }) }]),
		...(labels.apiKey === undefined ? [] : [{ method: API_KEY, label: labels.apiKey }]),
	];
	return {
		flow,
		methods,
		failures: "pi-ai",
		run: async (interaction, { method }, ctx) => {
			const { oauth, apiKey } = (await load()).auth;
			// A sign-in cancelled while its provider loaded starts no login (one may start work outside, a listener).
			interaction.signal.throwIfAborted();
			let credential: Credential;
			if (method === OAUTH && oauth !== undefined) {
				// The device id some providers sign in with, made at the first sign-in that needs it.
				const deviceId = await (await ctx.get(ModelProviderStore, {})).device({}, ctx);
				interaction.signal.throwIfAborted();
				credential = await oauth.login(interaction, { getDeviceId: () => deviceId });
			} else if (method === API_KEY && apiKey?.login !== undefined) {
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
