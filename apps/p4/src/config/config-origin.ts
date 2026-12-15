// Where a value of a config file comes from (target §28): the strongest layer setting a pointer, and the last of its
// sources that set it (a later source replaces an earlier one's field). What "Set in pi.json", "Set by device policy"
// and `p4 config` say; base code only (its readers are the base's: the plugins' policy, sources and switches).

import type { JsonValue } from "@earendil-works/chord/json";
import { CONFIG_LAYERS, type ConfigLayer, type ConfigSource } from "../api/v1/shared/config-layer.ts";
import type { ConfigState, LayerRead } from "./config-file.ts";
import { segmentsOf } from "./display.ts";

/**
 * The strongest layer in `order` whose value (read, or held while unreadable) sets `pointer`, and its last source
 * setting it; `undefined` when none does. Nothing produces the organization's layer yet.
 */
export function configOrigin<T, A>(
	state: ConfigState<T, A>,
	pointer: string,
	order: readonly ConfigLayer[] = CONFIG_LAYERS,
): { readonly layer: ConfigLayer; readonly source: ConfigSource } | undefined {
	const segments = segmentsOf(pointer);
	for (const layer of order) {
		if (layer === "organization") continue;
		// Both layers' values are JSON; the pointer is read whatever their types.
		const read = state.layers[layer] as LayerRead<JsonValue>;
		const applied = read.kind === "read" ? read : read.kind === "unreadable" ? read.held : undefined;
		if (applied === undefined) continue;
		for (const { source, value } of [...applied.sources].reverse()) {
			if (sets(value, segments)) return { layer, source };
		}
	}
	return undefined;
}

/** Whether `value` has a value at the pointer `segments`. */
function sets(value: JsonValue, segments: readonly string[]): boolean {
	let at: JsonValue | undefined = value;
	for (const segment of segments) {
		if (at === null || typeof at !== "object") return false;
		at = Array.isArray(at) ? at[Number(segment)] : at[segment];
		if (at === undefined) return false;
	}
	return true;
}
