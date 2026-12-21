// models.json's shapes (`models-file-schema.ts`): the root closed (`providers` required, a misspelling a problem, never
// "no providers"), each entry raw; pi's own documented example entries pass the provider shape, an unknown field in an
// entry too; a model's headers take empty values (as pi); the contracts that carry configuration pieces as JSON
// records (`map(unknown())`) declare.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { FileModel, FileOverride, FileProvider, ModelsFileRoot } from "../models-file-schema.ts";

describe("the root", () => {
	it("needs providers, refuses another field, and takes any entry raw", () => {
		assert.equal(checkValue(ModelsFileRoot, { providers: {} }), undefined);
		assert.equal(checkValue(ModelsFileRoot, { providers: { x: 5 } }), undefined, "an entry is its owner's to check");
		assert.notEqual(checkValue(ModelsFileRoot, {}), undefined);
		assert.notEqual(checkValue(ModelsFileRoot, { provider: {} }), undefined, "a misspelling is a problem");
	});
});

describe("a provider's entry", () => {
	it("takes pi's documented examples", () => {
		const examples = [
			{
				baseUrl: "http://localhost:11434/v1",
				api: "openai-completions",
				apiKey: "ollama",
				models: [{ id: "llama3.1:8b" }, { id: "qwen2.5-coder:7b" }],
			},
			{
				baseUrl: "https://proxy.example.com/v1",
				headers: { "x-portkey-api-key": "PORTKEY_API_KEY" },
				compat: { supportsDeveloperRole: false, openRouterRouting: { order: ["anthropic"] } },
				authHeader: true,
			},
			{
				modelOverrides: {
					"anthropic/claude-sonnet-4": {
						name: "Claude Sonnet 4 (Bedrock Route)",
						cost: { input: 3 },
						contextWindow: 500000,
						samplingParamsByThinkingLevel: { high: { top_p: 0.9 } },
					},
				},
			},
			{
				models: [
					{
						id: "custom",
						name: "Custom",
						reasoning: true,
						input: ["text", "image"],
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
						contextWindow: 128000,
						maxTokens: 16384,
						headers: { "x-empty": "" },
						thinkingLevelMap: { minimal: null, high: "high" },
						promptCache: { short: 300 },
					},
				],
			},
		];
		for (const example of examples) assert.equal(checkValue(FileProvider, example), undefined);
	});

	it("passes an unknown field, refuses a non-positive context window", () => {
		assert.equal(checkValue(FileProvider, { later: true, models: [{ id: "m", later: 1 }] }), undefined);
		assert.notEqual(checkValue(FileModel, { id: "m", contextWindow: 0 }), undefined);
		assert.notEqual(checkValue(FileOverride, { maxTokens: -1 }), undefined);
	});
});
