// A non-model consumer contributing two synthetic flows through the public server API.

import { defineFacet } from "@earendil-works/p4/v1";
import { CredentialFlows } from "@earendil-works/p4/v1/server";
import { FLOWS, messages } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(
		CredentialFlows,
		FLOWS.map((flow) => ({
			flow,
			methods: [{ method: "token", label: messages.message("token") }],
			run: async (interaction) => ({ grant: await interaction.prompt({ type: "secret", message: "Grant" }) }),
		})),
	);
});
