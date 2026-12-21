// The redirect probe's server facet (test code): an https host it admits (`PROBE_HOST`); a flow whose every method asks Auth's redirect catcher for one kind of
// address (`own.ts`, `ACCEPTS`), never calling out. Without a catcher, or one that answers nothing, it finishes at once
// with `{ caught: false }`; with one it shows the provider's address (the catcher's `uri` and the flow's `state` in its
// query, as a provider's authorization address carries them) and finishes with the address the browser reached. And
// a login flow shaped as pi-ai's browser logins (`LOGIN_FLOW`): `oauth` (a browser method) asks a choice whose default is
// its browser login, which shows the provider's address and then a pasted code (finishing with what was pasted), beside
// a device code (shown, then waiting); `plain` asks a choice without a default (finishing with the pick); `key` asks a
// secret (finishing with it); `device`, a browser method showing a device code first.

import { defineFacet, type JsonValue } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, type CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import { messages } from "./messages.ts";
import { ACCEPTS, LOGIN_FLOW, PROBE_CODE, PROBE_FLOW, PROBE_HOST } from "./own.ts";

export default defineFacet((_host, self) => {
	self.contribute(Http, { hosts: [PROBE_HOST] });
	self.contribute(CredentialFlows, [
		{
			flow: PROBE_FLOW,
			methods: Object.keys(ACCEPTS).map((method) => ({ method, label: messages.message("label", method) })),
			run: async (interaction, { method }): Promise<JsonValue> => {
				const state = crypto.randomUUID();
				// The attempts start only a method the flow lists.
				const accepts = ACCEPTS[method]!;
				const redirect = await interaction.catchRedirect?.({ accepts, state, signal: interaction.signal });
				if (redirect === undefined) return { caught: false };
				const query = new URLSearchParams({ redirect_uri: redirect.uri, state });
				interaction.notify({ type: "auth_url", url: `https://provider.invalid/authorize?${query}` });
				return { caught: true, address: await redirect.wait() };
			},
		},
		{
			flow: LOGIN_FLOW,
			methods: [
				{ method: "oauth", label: messages.message("label", "Browser"), browser: true },
				{ method: "plain", label: messages.message("label", "Plain") },
				{ method: "key", label: messages.message("label", "API key") },
				{ method: "device", label: messages.message("label", "Device"), browser: true },
			],
			run: async (interaction, { method }): Promise<JsonValue> => {
				if (method === "key") return { key: await interaction.prompt({ type: "secret", message: "API key" }) };
				if (method === "device") return showCode(interaction);
				if (method === "plain") {
					const picked = await interaction.prompt({
						type: "select",
						message: "Which one?",
						options: [
							{ id: "one", label: "One" },
							{ id: "two", label: "Two" },
						],
					});
					return { picked };
				}
				const how = await interaction.prompt({
					type: "select",
					// pi-ai's Radius choice, word for word: the form says it in the person's words (`pi-ai-texts.ts`).
					message: "Sign in to Radius:",
					options: [
						{ id: "browser", label: "Sign in with browser (recommended)" },
						{ id: "device", label: "Sign in with device code (when signing in from another device)" },
					],
					default: "browser",
				});
				if (how === "device") return showCode(interaction);
				interaction.notify({ type: "auth_url", url: "https://provider.invalid/login" });
				const pasted = await interaction.prompt({
					type: "manual_code",
					message: "Paste the address",
					placeholder: "http://localhost:1/callback?code=…",
				});
				return { pasted };
			},
		},
	]);
});

/** Shows the probe's device code, then waits until the sign-in ends. */
function showCode(interaction: CredentialInteraction): Promise<JsonValue> {
	interaction.notify({
		type: "device_code",
		userCode: PROBE_CODE,
		verificationUri: "https://provider.invalid/device",
	});
	return new Promise((_, reject) =>
		interaction.signal.addEventListener("abort", () => reject(interaction.signal.reason), { once: true }),
	);
}
