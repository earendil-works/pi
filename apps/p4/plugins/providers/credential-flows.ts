// The model providers' flows contributed to Auth: one per built-in kind, named as the kind, its methods from
// the built-in list's labels (`kinds.ts`, pinned to pi-ai's `provider.auth`), running its pi-ai provider's own login
// (OAuth, or an API key), the provider loaded when a sign-in starts. A login that fails ends the attempt with Auth's
// word for pi-ai's failure (`signInFailure`): pi-ai's text as far as Auth's table passes it, else none of it, so a
// provider's answer never reaches the person's page. Other plugins add theirs (the MCP server's).

import type { Credential, JsonValue, Provider } from "@earendil-works/p4/v1";
import type { FlowName } from "@earendil-works/p4/v1/auth";
import { type CredentialFlow, type CredentialMethod, signInFailure } from "@earendil-works/p4/v1/server/auth";
import { messages } from "./messages.ts";
import { ModelProviderStore } from "./own.server.ts";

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
			const keyLogin = apiKey?.login?.bind(apiKey);
			let login: () => Promise<Credential>;
			if (method === "oauth" && oauth !== undefined) {
				// The device id some providers sign in with, made at the first sign-in that needs it.
				const deviceId = await (await ctx.get(ModelProviderStore, {})).device({}, ctx);
				interaction.signal.throwIfAborted();
				login = () => oauth.login(interaction, { getDeviceId: () => deviceId });
			} else if (method === "api_key" && keyLogin !== undefined) {
				login = () => keyLogin(interaction);
			} else {
				// The attempts start only a method the flow lists.
				throw new Error(`providers: ${flow} has no sign-in by ${method}`);
			}
			const credential = await login().catch((error: unknown) => {
				throw signInFailure(error);
			});
			// pi-ai's credentials are JSON (its stores write them as files).
			return credential as unknown as JsonValue;
		},
	};
}
