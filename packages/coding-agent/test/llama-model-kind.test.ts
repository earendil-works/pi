import { describe, expect, it } from "vitest";
import type { LlamaModelInfo } from "../src/extensions/llama/client.ts";
import {
	classifyLlamaModels,
	compareLlamaEntries,
	llamaModelLabel,
	llamaModelRank,
} from "../src/extensions/llama/model-kind.ts";
import { routerCatalog } from "./fixtures/llama-router-catalog.ts";

function listed(catalog: readonly LlamaModelInfo[]): Array<[string, number, string | undefined]> {
	return classifyLlamaModels(catalog)
		.sort(compareLlamaEntries)
		.map((entry) => [entry.model.id, llamaModelRank(entry.kind), llamaModelLabel(entry.kind)]);
}

describe("llama.cpp model kinds", () => {
	it("ranks and labels every kind, listing loaded models first, then by rank and ID", () => {
		expect(listed(routerCatalog)).toEqual([
			["gemma-3-12b", 0, "preset"],
			["bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M", 1, "hf cache"],
			["my-finetune", 0, "models-dir"],
			["qwen3.8-27b", 0, "preset"],
			["ggml-org/gemma-3-12b-it-GGUF:Q4_K_M", 2, "hf cache · same repo as gemma-3-12b"],
			["ggml-org/gemma-3-12b-it-GGUF:Q8_0", 2, "hf cache · same repo as gemma-3-12b"],
			["unsloth/Qwen3.8-27B-GGUF:Q4_K_M", 2, "hf cache · same repo as qwen3.8-27b"],
			["z-lab/Qwen3.8-27B-DFlash2-GGUF:Q4_K_M", 3, "hf cache · draft for qwen3.8-27b"],
		]);
	});

	it("matches only the named tag when a preset pins one, ignoring case", () => {
		const catalog: LlamaModelInfo[] = [
			{
				id: "qwen",
				source: "preset",
				status: { value: "unloaded", args: ["llama", "serve", "--hf-repo", "Owner/Qwen-GGUF:Q4_K_M"] },
			},
			{ id: "owner/qwen-gguf:Q4_K_M", source: "cache", status: { value: "unloaded" } },
			{ id: "owner/qwen-gguf:Q8_0", source: "cache", status: { value: "unloaded" } },
			// A shared prefix is not the same repository.
			{ id: "owner/qwen-gguf-draft:Q4_K_M", source: "cache", status: { value: "unloaded" } },
		];

		expect(listed(catalog).map(([id, rank]) => [id, rank])).toEqual([
			["qwen", 0],
			["owner/qwen-gguf-draft:Q4_K_M", 1],
			["owner/qwen-gguf:Q8_0", 1],
			["owner/qwen-gguf:Q4_K_M", 2],
		]);
	});

	it("leaves models without a known source unranked and unlabelled", () => {
		// A single-model llama-server reports no source.
		expect(listed([{ id: "model.gguf", status: { value: "loaded" } }])).toEqual([["model.gguf", 0, undefined]]);
	});
});
