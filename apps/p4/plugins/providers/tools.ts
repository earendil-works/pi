// The models tool on a session's worker (`models__list`, namespace `models`, behind code mode): the models the
// session's agent may use, as `SessionModels.list` answers them (merged and filtered on the server). One tool whatever
// the number of model provider kinds.

import { arr, obj, opt, PluginError, str } from "@earendil-works/p4/v1";
import { defineTool } from "@earendil-works/p4/v1/worker";
import { ProviderRows } from "./contract.ts";
import type { ModelsInUse } from "./models-in-use.ts";
import { providersPlugin } from "./plugin.ts";

/** models__list: the session's model providers with their models, filtered by `query`. */
export function modelsList(inUse: ModelsInUse) {
	return defineTool({
		name: "models__list",
		description:
			"Lists the models you may use, grouped by model provider: each provider's id (`provider`) and `providerName` and " +
			"its models (`model`, `name`, `reasoning`, `contextWindow`, `cost` per million tokens). `query` filters by provider " +
			"and model name, each word a prefix.",
		parameters: obj({ query: opt(str({ max: 200 })) }),
		structuredOutputSchema: arr(ProviderRows),
		replay: "safe",
		execute: async ({ query }, _api, context) => {
			const list = inUse.sessionModels()?.list;
			if (list === undefined)
				throw new PluginError(providersPlugin.id("loading"), "providers: the session's models are still loading");
			const rows = await list(query === undefined ? {} : { query }, context);
			return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
		},
	});
}
