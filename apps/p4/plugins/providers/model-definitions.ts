// pi-ai's model definitions as a model provider kind gives them: a model's summary as pickers show it (`modelInfo`) and
// its definition as plain JSON (`modelDefinition`, what `ModelDefinitions` answers a session's worker), for the
// built-in kinds and any other kind whose models are pi-ai's.

import type { Api, JsonValue, Model } from "@earendil-works/p4/v1";
import type { ModelId, ModelInfo } from "./contract.ts";

/** `model` (pi-ai's definition) as pickers and the Settings part show it. */
export function modelInfo({ id, name, reasoning, contextWindow, cost }: Model<Api>): ModelInfo {
	return {
		// pi-ai's model id, a model of its provider's: the id is made here.
		model: id as ModelId,
		name,
		reasoning,
		contextWindow,
		cost: { input: cost.input, output: cost.output, cacheRead: cost.cacheRead, cacheWrite: cost.cacheWrite },
	};
}

/**
 * `model`, pi-ai's definition, as JSON: an own property that is `undefined` left out, at every depth. A provider may
 * give one (pi-ai's faux provider: `inputLimits: undefined`), and a member's value that is not JSON fails its delivery
 * over a link.
 */
export function modelDefinition(model: Model<Api>): JsonValue {
	return plain(model);
}

/** `value`, part of a pi-ai definition, as JSON (see `modelDefinition`). */
function plain(value: unknown): JsonValue {
	if (Array.isArray(value)) return value.map(plain);
	// A definition holds JSON's types and `undefined` only (trust boundary: pi-ai's provider data).
	if (value === null || typeof value !== "object") return value as JsonValue;
	const result: { [key: string]: JsonValue } = {};
	for (const [key, field] of Object.entries(value)) if (field !== undefined) result[key] = plain(field);
	return result;
}
