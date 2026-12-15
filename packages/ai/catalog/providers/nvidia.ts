import { defineProvider, modelsDevModels } from "../define.ts";
import { NVIDIA_BASE_URL, normalizeNvidiaModelId } from "../sources/index.ts";

// Listed by NIM but unusable through pi (no tool calls, broken streaming, or retired).
const UNSUPPORTED_MODEL_IDS = new Set(["mistralai/mistral-nemotron", "sarvamai/sarvam-m"]);

export default defineProvider({
	id: "nvidia",
	models: (ctx) => {
		const liveIds = ctx.sources.nvidiaModelIds;
		const liveId = (id: string) => liveIds.get(id) ?? liveIds.get(normalizeNvidiaModelId(id));
		return modelsDevModels(ctx, "nvidia", {
			api: "openai-completions",
			baseUrl: NVIDIA_BASE_URL,
			headers: { "NVCF-POLL-SECONDS": "3600" },
			compat: {
				supportsStore: false,
				supportsReasoningEffort: false,
				maxTokensField: "max_tokens",
				supportsStrictMode: false,
				supportsLongCacheRetention: false,
			},
			// Only models the live NIM API serves, under the id it uses.
			include: (source) => {
				if (!source.textInput || !source.textOutput) return false;
				const id = liveId(source.id);
				return id !== undefined && !UNSUPPORTED_MODEL_IDS.has(id);
			},
			map: (model) => {
				const id = liveId(model.id) ?? model.id;
				return { ...model, id, name: model.name === model.id ? id : model.name };
			},
		});
	},
	compat: {
		"openai-completions": {
			supportsStore: false,
			supportsReasoningEffort: false,
			maxTokensField: "max_tokens",
			supportsLongCacheRetention: false,
		},
	},
});
