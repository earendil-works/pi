// The probe's server facet: its model provider kind served (signed in, its one model as a list over `ProbeModelRows`;
// no data of its own; no live catalog, pi's prompt cache settings, fixed) and its model's definition
// (`ModelDefinitions`).

import { constant, defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { PROBE_MODEL, PROBE_PROVIDER, ProbeProvider } from "./contract.ts";
import { transcriptProbePlugin } from "./plugin.ts";

/** The provider's one model as rows, for its `models` list. */
const ProbeModelRows = transcriptProbePlugin.local("model-rows", {
	version: 1,
	params: {},
	members: { rows: ModelRows },
});

/** Its model as the list shows it. */
const INFOS = [
	{
		model: PROBE_MODEL.id,
		name: PROBE_MODEL.name,
		reasoning: PROBE_MODEL.reasoning,
		contextWindow: PROBE_MODEL.contextWindow,
		cost: PROBE_MODEL.cost,
	},
];

export default defineFacet((host, self) => {
	host.serve(ProbeModelRows, (_params, object) => ({ rows: modelRows(object, constant(INFOS)) }));
	thingServer(host, ProbeProvider, {
		implement: ({ self: object }) => ({
			info: constant({
				providerType: PROBE_PROVIDER,
				providerName: "Probe",
				method: "api_key" as const,
				status: "signedIn" as const,
				catalog: { kind: "listed" as const },
			}),
			// Read whole: one model.
			models: object.list("models", object.get(ProbeModelRows, {}).rows).value,
			authorize: async () => ({ auth: { apiKey: "probe" } }),
			signInAgain: async () => {
				throw invalid("args", "transcript probe: nothing to sign in to");
			},
			modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
			refreshModels: async () => {
				throw invalid("args", "transcript probe: nothing to refresh");
			},
			promptCache: constant(DEFAULT_PROMPT_CACHE),
			setPromptCache: async () => {
				throw invalid("args", "transcript probe: its prompt cache settings are fixed");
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
