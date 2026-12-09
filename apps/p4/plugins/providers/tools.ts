// The models tool on a session's worker (`pi__providers__model_provider__models`, in the model provider interface's
// namespace, behind code mode): the models the session's agent may use, as `SessionModels.list` answers them (merged
// and filtered on the server). One tool whatever the number of model provider kinds.

import { agentTool, arr, obj, opt, PluginError, str } from "@earendil-works/p4/v1";
import { defineTool } from "@earendil-works/p4/v1/worker";
import { ModelProviderV1, ProviderRows } from "./contract.ts";
import type { ModelsInUse } from "./models-in-use.ts";
import { providersPlugin } from "./plugin.ts";

/** The models tool: the session's model providers with their models, filtered by `query`. */
export function modelsTool(inUse: ModelsInUse) {
	return defineTool({
		name: agentTool(ModelProviderV1.name, "models"),
		description:
			"The models this session's agents may use, with each one's provider and id. Grouped by model provider: each " +
			"provider's id (`provider`) and `providerName` and its models (`model`, `name`, `reasoning`, `contextWindow`, " +
			"`cost` per million tokens). `query` filters by model name, id and provider name: each word's characters in " +
			'order ("opus55" finds "Claude Opus 5.5").',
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
