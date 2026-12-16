// The model provider interface's tools on a session's worker, one namespace whatever the number of model provider kinds:
// `models` (the models the session's agent may use, as `SessionModels.list` answers them), `config` (a provider's
// configuration, and one model's values) and `configure` (one change of it), the last two for this plugin's kinds and
// under Configure (an agent a person gave Admin). Agents never set a key or a key value and never sign in: a header
// value they set is a plain literal, never parsed.

import {
	agentTool,
	arr,
	type JsonValue,
	type KindName,
	lit,
	map,
	nul,
	obj,
	opt,
	PluginError,
	str,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { defineTool, getThingWith } from "@earendil-works/p4/v1/worker/harness";
import {
	builtInKindOf,
	CompatibleKind,
	ConnectionPatch,
	HeaderName,
	ModelId,
	ModelProviderV2,
	ModelView,
	ProviderConfigView,
	ProviderId,
	ProviderRows,
} from "./contract.ts";
import { messages } from "./messages.ts";
import type { ModelsInUse } from "./models-in-use.ts";
import { accountTypeOf } from "./own.ts";
import { providersPlugin } from "./plugin.ts";

/** The models tool: the session's model providers with their models, filtered by `query`. */
export function modelsTool(inUse: ModelsInUse) {
	return defineTool({
		name: agentTool(ModelProviderV2.name, "models"),
		description:
			"The models this session's agents may use, with each one's provider and id. Grouped by model provider: each " +
			"provider's id (`provider`) and `providerName` and its models (`model`, `name`, `reasoning`, `contextWindow`, " +
			"`cost` per million tokens). `query` filters by provider and model name, each word a prefix.",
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

/** One change of a provider's configuration, as the `configure` tool takes it (the kinds' setters, one each). */
const Change = union([
	obj({ kind: lit("connection"), patch: ConnectionPatch }),
	obj({ kind: lit("header"), name: HeaderName, value: union([str({ max: 8000 }), nul()]) }),
	obj({ kind: lit("model"), model: ModelId, definition: union([map(unknown()), nul()]) }),
	obj({ kind: lit("override"), model: ModelId, patch: map(unknown()) }),
]);

/**
 * The `config` and `configure` tools, for this plugin's kinds of the providers `kindOf` knows (the session's held model
 * providers: their kinds by thing).
 */
export function configTools(kindOf: (provider: ProviderId) => KindName | undefined) {
	/** Model provider `provider` with Configure, as the agents hold it; refused for another plugin's kind. */
	const configurable = async (provider: ProviderId, ctx: Parameters<typeof getThingWith>[3]) => {
		const kind = kindOf(provider);
		const Kind = kind === undefined ? undefined : configurableKind(kind);
		if (Kind === undefined) {
			throw new PluginError(
				providersPlugin.id("not-configurable"),
				`providers: ${provider} has no configuration here (another kind's, or not held by these agents)`,
				{ message: messages.message("notConfigurable") },
			);
		}
		// A kind's id: the provider is one of the kind it is held as.
		return getThingWith(Kind, provider as never, "configure", ctx);
	};
	return [
		defineTool({
			name: agentTool(ModelProviderV2.name, "config"),
			description:
				"A model provider's configuration (pi's models.json entry less its key): its connection (`baseUrl`, `api`, " +
				"`compat`, `authHeader`), its headers (a plain one's value; an owner's variable or command, never its text), " +
				"its custom models and per-model overrides, and its `revision`. With `model`, also that model's effective " +
				"values and its catalog's. Needs Configure (Admin) on the provider.",
			parameters: obj({ provider: ProviderId, model: opt(ModelId) }),
			structuredOutputSchema: obj({ config: ProviderConfigView, model: opt(ModelView) }),
			replay: "safe",
			execute: async ({ provider, model }, _api, context) => {
				const answer = await chord(async (ctx) => {
					const ref = await configurable(provider, ctx);
					const config = ref.config.value;
					return model === undefined ? { config } : { config, model: await ref.model({ model }, ctx) };
				}, context);
				// What the provider answered over the wire: JSON (`unknown` in the configuration's schema).
				const json = answer as typeof answer & { [key: string]: JsonValue };
				return { output: [{ type: "text", text: JSON.stringify(json) }], structuredOutput: json };
			},
		}),
		defineTool({
			name: agentTool(ModelProviderV2.name, "configure"),
			description:
				"Changes one part of a model provider's configuration and answers it as committed: `connection` (the fields " +
				"given; `null` clears one; a new address or API needs a person to sign in again), `header` (a plain value; " +
				"`null` removes it), `model` (a custom model, pi's model entry with its `id`; `null` removes it) or " +
				"`override` (fields of one model's override; `null` removes a field). Needs Configure (Admin) on the provider.",
			parameters: obj({ provider: ProviderId, change: Change }),
			structuredOutputSchema: ProviderConfigView,
			execute: async ({ provider, change }, _api, context) => {
				const config = await chord(async (ctx) => {
					const ref = await configurable(provider, ctx);
					switch (change.kind) {
						case "connection":
							return ref.setConnection(change.patch, ctx);
						case "header":
							return ref.setHeader({ name: change.name, value: change.value }, ctx);
						case "model":
							return ref.setModel({ model: change.model, definition: change.definition }, ctx);
						case "override":
							return ref.setOverride({ model: change.model, patch: change.patch }, ctx);
					}
				}, context);
				// What the provider answered over the wire: JSON (`unknown` in the configuration's schema).
				const json = config as typeof config & { [key: string]: JsonValue };
				return { output: [{ type: "text", text: JSON.stringify(json) }], structuredOutput: json };
			},
		}),
	];
}

/** The configurable kind named `kind` (a built-in kind, the compatible kind); `undefined` for another plugin's. */
function configurableKind(kind: KindName) {
	if (kind === CompatibleKind.name) return CompatibleKind;
	const providerType = accountTypeOf(kind);
	return providerType === undefined ? undefined : builtInKindOf(providerType);
}
