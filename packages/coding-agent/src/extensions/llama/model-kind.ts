// Kinds of llama.cpp router models (preset, models directory, Hugging Face cache) and the order and labels Pi lists them with.
import type { LlamaModelInfo } from "./client.ts";

/**
 * Where a router model comes from. A cache entry from a repository a preset loads is a second
 * entry for the preset's files: the same model without the preset's settings, or its draft model.
 */
export type LlamaModelKind =
	| { type: "preset" }
	| { type: "models-dir" }
	| { type: "cache" }
	| { type: "preset-repo"; preset: string }
	| { type: "preset-draft"; preset: string }
	// A server that reports no known source, such as a single-model llama-server.
	| { type: "unknown" };

/** A catalog entry with its kind. */
export interface LlamaCatalogEntry {
	model: LlamaModelInfo;
	kind: LlamaModelKind;
}

/** Each catalog entry with its kind, in catalog order. */
export function classifyLlamaModels(catalog: readonly LlamaModelInfo[]): LlamaCatalogEntry[] {
	const repos = presetRepos(catalog, "--hf-repo");
	const drafts = presetRepos(catalog, "--hf-repo-draft");
	return catalog.map((model) => ({ model, kind: kindOf(model, repos, drafts) }));
}

interface PresetRepo {
	preset: string;
	/** Lowercase `owner/name` or `owner/name:tag`, as the preset names it. */
	repo: string;
}

// The router renders each preset option under its long flag name (`--hf-repo`, `--hf-repo-draft`).
function presetRepos(catalog: readonly LlamaModelInfo[], flag: string): PresetRepo[] {
	const repos: PresetRepo[] = [];
	for (const model of catalog) {
		if (model.source !== "preset") continue;
		const args = model.status.args ?? [];
		for (let index = 0; index < args.length - 1; index++) {
			if (args[index] === flag) repos.push({ preset: model.id, repo: args[index + 1].toLowerCase() });
		}
	}
	return repos;
}

function kindOf(model: LlamaModelInfo, repos: PresetRepo[], drafts: PresetRepo[]): LlamaModelKind {
	switch (model.source) {
		case "preset":
			return { type: "preset" };
		case "models_dir":
			return { type: "models-dir" };
		case "cache": {
			const repo = repos.find((entry) => cacheEntryOf(model.id, entry.repo));
			if (repo) return { type: "preset-repo", preset: repo.preset };
			const draft = drafts.find((entry) => cacheEntryOf(model.id, entry.repo));
			return draft ? { type: "preset-draft", preset: draft.preset } : { type: "cache" };
		}
		default:
			return { type: "unknown" };
	}
}

// Cache IDs are `owner/name:tag`. A preset naming no tag lets llama.cpp pick the quantization,
// so every cached tag of that repository counts: Pi cannot tell which one the router picked.
function cacheEntryOf(id: string, repo: string): boolean {
	const lower = id.toLowerCase();
	return repo.includes(":") ? lower === repo : lower.startsWith(`${repo}:`);
}

/** `Model.rank`: presets and own model files first, then cache entries, then the preset's second entries. */
export function llamaModelRank(kind: LlamaModelKind): number {
	switch (kind.type) {
		case "preset":
		case "models-dir":
		case "unknown":
			return 0;
		case "cache":
			return 1;
		case "preset-repo":
			return 2;
		case "preset-draft":
			return 3;
	}
}

/** `Model.label`: the kind in a few words, naming the preset for its second entries. */
export function llamaModelLabel(kind: LlamaModelKind): string | undefined {
	switch (kind.type) {
		case "preset":
			return "preset";
		case "models-dir":
			return "models-dir";
		case "cache":
			return "hf cache";
		case "preset-repo":
			return `hf cache · same repo as ${kind.preset}`;
		case "preset-draft":
			return `hf cache · draft for ${kind.preset}`;
		case "unknown":
			return undefined;
	}
}

/** Order of `/model` and `/llama`: loaded models first, then by rank, then by ID. */
export function compareLlamaEntries(left: LlamaCatalogEntry, right: LlamaCatalogEntry): number {
	return (
		Number(llamaModelIsLoaded(right.model)) - Number(llamaModelIsLoaded(left.model)) ||
		llamaModelRank(left.kind) - llamaModelRank(right.kind) ||
		left.model.id.localeCompare(right.model.id)
	);
}

/** Loaded or sleeping (llama.cpp's idle state, which the next request wakes from). */
export function llamaModelIsLoaded(model: LlamaModelInfo): boolean {
	return model.status.value === "loaded" || model.status.value === "sleeping";
}
