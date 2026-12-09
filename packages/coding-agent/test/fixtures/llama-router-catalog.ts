// A llama.cpp router catalog (GET /models) with every model kind, shaped like the router reports it.
import type { LlamaModelInfo } from "../../src/extensions/llama/client.ts";

// The router renders a preset's options as CLI args under their long flag names.
const args = (...options: string[]) => ["llama", "serve", "--host", "127.0.0.1", "--port", "0", ...options];

/**
 * - `qwen3.8-27b`: the NVIDIA recipe preset, loading a model by `--hf-file` plus a DFlash draft.
 * - `gemma-3-12b`: a preset naming only the repo; llama.cpp picks the quantization.
 * - `my-finetune`: a GGUF file in `--models-dir`.
 * - The rest are Hugging Face cache entries: the preset's model again, its draft, two quantizations of
 *   gemma's repo, and an unrelated download that is loaded.
 */
export const routerCatalog: LlamaModelInfo[] = [
	{
		id: "qwen3.8-27b",
		source: "preset",
		status: {
			value: "unloaded",
			args: args(
				"--hf-repo-draft",
				"z-lab/Qwen3.8-27B-DFlash2-GGUF",
				"--model-draft",
				"Qwen3.8-27B-DFlash2-Q4_K_M.gguf",
				"--alias",
				"qwen3.8-27b",
				"--hf-repo",
				"unsloth/Qwen3.8-27B-GGUF",
				"--hf-file",
				"Qwen3.8-27B-UD-Q4_K_M.gguf",
			),
		},
	},
	{
		id: "gemma-3-12b",
		source: "preset",
		status: { value: "loaded", args: args("--alias", "gemma-3-12b", "--hf-repo", "ggml-org/gemma-3-12b-it-GGUF") },
	},
	{
		id: "my-finetune",
		source: "models_dir",
		status: { value: "unloaded", args: args("--model", "my-finetune.gguf") },
	},
	{ id: "unsloth/Qwen3.8-27B-GGUF:Q4_K_M", source: "cache", status: { value: "unloaded" } },
	{ id: "z-lab/Qwen3.8-27B-DFlash2-GGUF:Q4_K_M", source: "cache", status: { value: "unloaded" } },
	{ id: "ggml-org/gemma-3-12b-it-GGUF:Q4_K_M", source: "cache", status: { value: "unloaded" } },
	{ id: "ggml-org/gemma-3-12b-it-GGUF:Q8_0", source: "cache", status: { value: "unloaded" } },
	{ id: "bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M", source: "cache", status: { value: "loaded" } },
];
