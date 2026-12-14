// The models of a pi.dev catalog that p4 uses (`usableModels`): one check for both trust boundaries, pi.dev's answer
// (`pi-dev-catalog.ts`) and the saved file (`catalog-cache.ts`). A model is used when it has an id, is of a type this
// pi-ai reads, and, as a chat model, has the summary p4 reads up front (`ModelInfo`: its name, whether it reasons, its
// context window, its cost); a later model of an id already seen is left out, so no id is listed twice. How many were
// left out is logged, never which: the rest of the catalog stays usable.

import { checkValue } from "@earendil-works/p4/v1";
import type { AnyModel, ModelType } from "@earendil-works/p4/v1/server";
import { ModelInfo } from "./contract.ts";

/** The model types this pi-ai reads: pi.dev answers the typed catalog for them, the chat-only one without. */
export const CATALOG_MODEL_TYPES: readonly ModelType[] = ["chat", "image", "classifier"];

/** `entries`' usable models, in their order (see the file's head); `source` names them in the log. */
export function usableModels(entries: readonly unknown[], source: string): AnyModel[] {
	const models: AnyModel[] = [];
	const seen = new Set<string>();
	for (const entry of entries) {
		const model = usableModel(entry);
		if (model === undefined || seen.has(model.id)) continue;
		seen.add(model.id);
		models.push(model);
	}
	const dropped = entries.length - models.length;
	if (dropped > 0) console.info(`providers: ${source}: ${dropped} of its models left out (malformed or repeated)`);
	return models;
}

/** `entry` as a model when p4 can use it (see the file's head). */
function usableModel(entry: unknown): AnyModel | undefined {
	if (typeof entry !== "object" || entry === null) return undefined;
	// A JSON object (parsed from pi.dev's answer or the file): its fields are checked below.
	const fields = entry as Readonly<Record<string, unknown>>;
	if (typeof fields.id !== "string") return undefined;
	const { type } = fields;
	const read =
		type === undefined || type === "chat"
			? checkValue(ModelInfo, summaryOf(fields)) === undefined
			: typeof type === "string" && CATALOG_MODEL_TYPES.includes(type as ModelType);
	// Its summary checked: the rest of pi-ai's definition is the worker's to read.
	return read ? (entry as AnyModel) : undefined;
}

/** What `ModelInfo` holds of a chat model, picked from its fields (the check refuses fields it doesn't name). */
function summaryOf(fields: Readonly<Record<string, unknown>>): unknown {
	const { id, name, reasoning, contextWindow, cost } = fields;
	// A JSON object, as the model's.
	const rates = typeof cost === "object" && cost !== null ? (cost as Readonly<Record<string, unknown>>) : undefined;
	return {
		model: id,
		name,
		reasoning,
		contextWindow,
		cost:
			rates === undefined
				? cost
				: { input: rates.input, output: rates.output, cacheRead: rates.cacheRead, cacheWrite: rates.cacheWrite },
	};
}
