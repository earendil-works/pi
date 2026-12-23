// The probe's server facet: its model provider kind served (signed in, its one model as a list over `ProbeModelRows`;
// no data of its own; no live catalog, pi's prompt cache settings, fixed) and its model's definition
// (`ModelDefinitions`), and a worker refusal for as long as a case asks for it.

import { constant, contribute, defineFacet, invalid, thingsMessages } from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { thingServer, WorkerRefusals } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelInfo, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { PROBE_MODEL, PROBE_PROVIDER, ProbeProvider, RefusedWorker } from "./contract.ts";
import { transcriptProbePlugin } from "./plugin.ts";

/** The provider's one model as rows, for its `models` list. */
const ProbeModelRows = transcriptProbePlugin.local("model-rows", {
	version: 1,
	params: {},
	members: { rows: ModelRows },
});

/** Its model as the list shows it. */
const INFOS = [modelInfo(PROBE_MODEL)];

export default defineFacet((host, self) => {
	host.serve(RefusedWorker, () => ({}));
	contribute(host, transcriptProbePlugin.id("refusals"), (object) => {
		// The case's page closes: the last hold and the refusal go together, even on a kept server.
		object.contribute(
			WorkerRefusals,
			object.derive([host.references(RefusedWorker)], ([holds]) =>
				Object.fromEntries(
					holds.map(({ params }) => [params.session, thingsMessages.message("restartToContinue")]),
				),
			),
		);
	});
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
