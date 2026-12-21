// A held provider's definitions over a list of models, for the tests of a held provider of another plugin's kind (one
// whose requests aren't bound to a revision): each model as defined, none to wait for, no other API's request code.

import type { Api, Model } from "@earendil-works/pi-roam/v1";
import type { ProviderSource } from "../held-provider.ts";

/** The definitions a held provider reads, `models` now. */
export function modelsSource(
	models: () => readonly Model<Api>[],
): Pick<ProviderSource, "models" | "allModels" | "definition" | "redefined" | "streams"> {
	return {
		models,
		allModels: models,
		definition: (_provider, id) => {
			const model = models().find((one) => one.id === id);
			return model === undefined ? undefined : { kind: "plain" as const, model };
		},
		redefined: async () => {},
		streams: (api) => {
			throw new Error(`no request code for ${api} in this test`);
		},
	};
}
