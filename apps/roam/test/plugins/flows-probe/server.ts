// The flows probe's server facet (test code): a scripted sign-in flow in place of GitHub Copilot's (its plugin name
// sorts before the providers plugin's, so its flow is the one kept), one method per state a sign-in shows, never
// calling out: "browser", an address with instructions and the question repeating them ("bad" answers end it with an
// error, "cancel" with words of its own that pi-ai's table has too); "device", a device code, its address and progress, then waiting; "key", a secret question ("bad" refused).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { type CredentialFlow, CredentialFlows } from "@earendil-works/pi-roam/v1/server/auth";
import { messages } from "./messages.ts";

/** A method's label. */
const label = (text: string) => messages.message("label", text);

const flow: CredentialFlow = {
	flow: "pi.providers.github-copilot" as never,
	// Its failures are words written for the person ("That code was wrong."), shown as they are.
	failures: "own",
	methods: [
		{ method: "browser", label: label("Browser login") },
		{ method: "device", label: label("Device code") },
		{ method: "key", label: label("API key") },
	],
	run: async (interaction, { method }) => {
		if (method === "browser") {
			interaction.notify({
				type: "auth_url",
				url: "https://example.invalid/sign-in",
				instructions:
					"Complete login in your browser. If the browser is on another machine, paste the final redirect URL here.",
			});
			const answer = await interaction.prompt({
				type: "manual_code",
				message: "Complete login in your browser, or paste the code or the final redirect URL here:",
				placeholder: "https://…",
			});
			if (answer === "bad") throw new Error("That code was wrong.");
			if (answer === "cancel") throw new Error("Login cancelled");
			interaction.notify({ type: "progress", message: "Exchanging the code…" });
			return {};
		}
		if (method === "device") {
			interaction.notify({
				type: "device_code",
				userCode: "7F3A-K9QD",
				verificationUri: "https://github.com/login/device",
			});
			interaction.notify({ type: "progress", message: "Waiting for you to confirm on GitHub…" });
			await new Promise((_, reject) =>
				interaction.signal.addEventListener("abort", () => reject(interaction.signal.reason)),
			);
			return {};
		}
		const key = await interaction.prompt({ type: "secret", message: "Paste your API key:" });
		if (key === "bad") throw new Error("The key was refused.");
		return {};
	},
};

export default defineFacet((_host, self) => {
	self.contribute(CredentialFlows, [flow]);
});
