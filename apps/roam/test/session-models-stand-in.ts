// A stand-in of the models agents may use, for built-in plugins' page tests: `SessionModels` listing the given
// providers (at every workspace, for a session's own agents and a new one's alike, complete), and each one's
// `ModelProviderModels`, so `useSessionModels` answers exactly the rows given.

import { allow, constant, listOf, obj, ordered, plugin, Server, str } from "@earendil-works/pi-roam/v1";
import {
	ListedProvider,
	ModelInfo,
	ModelsRefreshedAt,
	ProviderId,
	type ProviderRows,
	SessionModels,
} from "@earendil-works/pi-roam/v1/providers";
import { type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";

/**
 * The providers plugin's object `useSessionModels` holds per provider, declared here too: its own file isn't a shared
 * helper's to import, and a hold binds only to the same version and shape, so a change of it fails these cases.
 */
const ModelProviderModels = plugin("pi.providers").remote("model-provider-models", {
	version: 2,
	params: { provider: ProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { providerName: str(), refreshedAt: ModelsRefreshedAt, defined: str(), models: listOf(ModelInfo) },
});

/** The models as `rows` gives them, nearest provider last. */
export function sessionModelsStandIn(rows: readonly ProviderRows[]): StandIn {
	const listed = standInRows(
		"session-models-listed",
		ordered(ListedProvider, { key: ["provider"], order: ["at"] }),
		rows.map(({ provider, name }, at) => ({ provider, name, at })),
	);
	const models = new Map(
		rows.map((row, at) => [
			row.provider,
			standInRows(
				`session-models-${at}`,
				ordered(ModelInfo, { key: ["model"], order: ["name", "model"] }),
				row.models,
			),
		]),
	);
	return {
		serve: (host, calls) => {
			listed.serve(host);
			for (const list of models.values()) list.serve(host);
			host.serve(
				SessionModels,
				(params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: constant(rows.map(({ provider }) => provider)),
					listed: listed.list(self, "listed").value,
					definition: (args, ctx) =>
						calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
					list: async () => [...rows],
					typed: async () => [],
				}),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				ModelProviderModels,
				({ provider }, _principal, _admitted, self) => ({
					// Held only for a listed provider.
					providerName: constant(rows.find((row) => row.provider === provider)!.providerName),
					refreshedAt: constant({ kind: "none" as const }),
					defined: constant(""),
					models: models.get(provider)!.list(self, "models").value,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}
