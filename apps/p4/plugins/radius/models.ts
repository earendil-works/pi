// The models pi-ai ships for Radius on the server (`RadiusModels`), one object for every Radius model provider: loaded
// once, before the object goes live, their summaries as `info` shows them and each one's definition (pi-ai's `Model`,
// plain JSON) for `ModelDefinitions`. The models of Radius's own gateway: another gateway serves the same API.

import {
	type Api,
	arr,
	type FacetHost,
	type JsonValue,
	type Model,
	method,
	nul,
	obj,
	type P4Principal,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { ModelId, ModelInfo } from "@earendil-works/p4/v1/providers";
import { loadProvider } from "@earendil-works/p4/v1/server";
import { RADIUS_PROVIDER } from "./contract.ts";
import { radiusPlugin } from "./plugin.ts";

/**
 * The models pi-ai ships for Radius, one object for every Radius model provider: their summaries, and one model's
 * definition (pi-ai's `Model`, plain JSON; `null`: Radius has no such model). Server code of this plugin only.
 */
export const RadiusModels = radiusPlugin.local("models", {
	version: 1,
	params: {},
	members: {
		infos: arr(ModelInfo),
		definition: method(obj({ model: ModelId }), union([unknown(), nul()])),
	},
});

/** One shipped model: its id, its summary, its definition as plain JSON. */
type Shipped = { readonly model: ModelId; readonly info: ModelInfo; readonly definition: JsonValue };

/** Serves `RadiusModels` on `host`. */
export function serveModels(host: FacetHost<P4Principal>): void {
	host.serve(RadiusModels, (_params, object) => {
		const shipped = object.writable<readonly Shipped[]>([]);
		// Loaded before the object goes live: no holder reads the provider without its models.
		object.open(
			async () => {
				const provider = await loadProvider(RADIUS_PROVIDER);
				if (provider === undefined) throw new Error("radius: pi-ai has no Radius provider");
				shipped.set((provider.getModels() as readonly Model<Api>[]).map(shippedOf));
			},
			() => {},
		);
		return {
			infos: object.derive([shipped], ([models]) => models.map(({ info }) => info)),
			definition: async ({ model }) => shipped.value.find((one) => one.model === model)?.definition ?? null,
		};
	});
}

/** `model` (pi-ai's definition) as kept: its summary and its plain definition. */
function shippedOf(model: Model<Api>): Shipped {
	const { id, name, reasoning, contextWindow, cost } = model;
	// pi-ai's model id, a model of its provider's: the id is made here.
	const made = id as ModelId;
	return {
		model: made,
		info: {
			model: made,
			name,
			reasoning,
			contextWindow,
			cost: { input: cost.input, output: cost.output, cacheRead: cost.cacheRead, cacheWrite: cost.cacheWrite },
		},
		definition: plain(model),
	};
}

/**
 * `value`, a pi-ai definition, as JSON: an own property that is `undefined` left out, at every depth (a member's value
 * that is not JSON fails its delivery over a link).
 */
function plain(value: unknown): JsonValue {
	if (Array.isArray(value)) return value.map(plain);
	// A definition holds JSON's types and `undefined` only (trust boundary: pi-ai's provider data).
	if (value === null || typeof value !== "object") return value as JsonValue;
	const result: { [key: string]: JsonValue } = {};
	for (const [key, field] of Object.entries(value)) if (field !== undefined) result[key] = plain(field);
	return result;
}
