// The probe's server facet: its model provider kind served (signed in, its one model; no data of its own) and its
// model's definition (`ModelDefinitions`).

import { constant, defineFacet, invalid } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { ModelDefinitions } from "@earendil-works/p4/v1/server/providers";
import { PROBE_MODEL, PROBE_PROVIDER, ProbeProvider } from "./contract.ts";

export default defineFacet((host, self) => {
	thingServer(host, ProbeProvider, {
		implement: () => ({
			info: constant({
				providerType: PROBE_PROVIDER,
				providerName: "Probe",
				method: "api_key" as const,
				status: "signedIn" as const,
				models: [
					{
						model: PROBE_MODEL.id,
						name: PROBE_MODEL.name,
						reasoning: PROBE_MODEL.reasoning,
						contextWindow: PROBE_MODEL.contextWindow,
						cost: PROBE_MODEL.cost,
					},
				],
			}),
			authorize: async () => ({ auth: { apiKey: "probe" } }),
			signInAgain: async () => {
				throw invalid("args", "transcript probe: nothing to sign in to");
			},
		}),
	});
	self.contribute(ModelDefinitions, [
		{
			kind: ProbeProvider.name,
			definition: async (_thing, model) => (model === PROBE_MODEL.id ? PROBE_MODEL : undefined),
		},
	]);
});
