// A scripted sign-in flow in place of OpenAI's (its server has no providers plugin), never calling out: one method, in the
// browser, its address told when the test says (`LateAddress`), then waiting until it is cancelled.
// roam-test: keeps state (whether the address was told; `src/api/v1/testing/kept-servers.ts`)

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { type CredentialFlow, CredentialFlows } from "@earendil-works/pi-roam/v1/server/auth";
import { ADDRESS, LateAddress } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((host, self) => {
	const told = Promise.withResolvers<void>();
	const flow: CredentialFlow = {
		flow: flowOf(builtInKindOf("openai")!),
		failures: "own",
		methods: [{ method: "oauth", label: messages.message("browser"), browser: true }],
		run: async ({ notify, signal }) => {
			const cancelled = new Promise<never>((_, reject) =>
				signal.addEventListener("abort", () => reject(signal.reason)),
			);
			await Promise.race([told.promise, cancelled]);
			notify({ type: "auth_url", url: ADDRESS });
			return cancelled;
		},
	};
	self.contribute(CredentialFlows, [flow]);
	host.serve(LateAddress, () => ({
		tell: async () => {
			told.resolve();
			return null;
		},
	}));
});
