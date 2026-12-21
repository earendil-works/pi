// The models of a catalog that Pi Roam uses (`usableModels`), and how a login's own catalog is stored
// (`AccountCatalog`). One check for every trust boundary a catalog crosses: pi.dev's answer and the saved file, a
// login's catalog from its provider (OpenRouter's per-key list, a Radius gateway's) before it is stored. How many
// models were left out is logged, never which: the rest of the catalog stays usable.

import { arr, checkValue, num, obj, opt, type Static, str, unknown } from "@earendil-works/pi-roam/v1";
import type { AnyModel, ModelType } from "@earendil-works/pi-roam/v1/server";
import { ModelInfo } from "./contract.ts";

/** The model types this pi-ai reads: pi.dev answers the typed catalog for them, the chat-only one without. */
export const CATALOG_MODEL_TYPES: readonly ModelType[] = ["chat", "image", "classifier"];

/**
 * A login's model catalog as Pi Roam stores it (a `json(...)` cell's shape): its models (pi-ai's definitions, checked
 * with `usableModels` before they are stored), when it was last checked (Pi Roam's clock as it saves a check, never
 * pi-ai's time; 0: never, so due at once), the `Last-Modified` of the pi.dev catalog it was built from (OpenRouter's,
 * which follows pi.dev's), and where it came from (Radius: its gateway's origin). Pi Roam's own shape, not pi-ai's
 * `ModelsStoreEntry`: an adapter copies each field by name, so a field pi-ai adds or changes is a type error there or
 * left out on purpose. Declared here and re-exported by the contract file: the plugin's own store imports it, and the
 * contract file imports the store through `piAiFlow`.
 */
export const AccountCatalog = obj({
	models: arr(unknown()),
	checkedAt: num(),
	catalogAt: opt(num()),
	source: opt(str()),
});

/** A login's model catalog as stored (see `AccountCatalog`). */
export type AccountCatalog = Static<typeof AccountCatalog>;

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

/** `entry` as a model when Pi Roam can use it (see the file's head). */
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
