// Independently bundled request tools, using the same invocation context as the built-in Question tool.

import { defineFacet, SessionRequestReceipt } from "@earendil-works/pi-roam/v1";
import { defineExtension, raiseAsAgents, ThingRequest } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { Review } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: "roam-test-request-raise-probe",
			tools: [
				defineTool({
					name: "request_raise_probe__review",
					description: "Asks a person to review a subject.",
					parameters: Review.input,
					structuredOutputSchema: SessionRequestReceipt,
					execute: async (input, _api, context) =>
						answered(await raiseAsAgents(Review, { input, why: "Review this subject" }, context)),
				}),
				defineTool({
					name: "request_raise_probe__make",
					description: "Asks a person to make a thing of the given kind.",
					parameters: ThingRequest.input,
					structuredOutputSchema: SessionRequestReceipt,
					execute: async ({ kind }, _api, context) =>
						answered(await raiseAsAgents(ThingRequest, { input: { kind }, why: "Make this thing" }, context)),
				}),
			],
		}),
	]);
});
