// Where a value of a config file comes from (target §28): the strongest layer setting a pointer, and the last of its
// sources that set it (a later source replaces an earlier one's field). What "Set in pi.json", "Set by device policy"
// and `pi-roam config` say; base code only (its readers are the base's: the plugins' policy, sources and switches).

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
		// The layer as applied must set it: an item a later source's array replaced is set by nobody now.
		if (applied === undefined || at(applied.value, segments) === undefined) continue;
		for (let i = applied.sources.length - 1; i >= 0; i--) {
			const { source, value } = applied.sources[i]!;
			if (decides(value, segments)) return { layer, source };
		}
	}
	return undefined;
}

/** The value at the pointer `segments` in `value` (own fields, array items by index); `undefined` when none. */
function at(value: JsonValue, segments: readonly string[]): JsonValue | undefined {
	let here: JsonValue | undefined = value;
	for (const segment of segments) {
		if (here === null || typeof here !== "object") return undefined;
		if (Array.isArray(here)) here = /^(0|[1-9]\d*)$/.test(segment) ? here[Number(segment)] : undefined;
		else here = Object.hasOwn(here, segment) ? here[segment] : undefined;
		if (here === undefined) return undefined;
	}
	return here;
}

/**
 * Whether a source's `value` decides the pointer `segments` in its layer's merge: it sets it, or replaces a part on
 * the way there (an array or a scalar replaces; only objects merge).
 */
function decides(value: JsonValue, segments: readonly string[]): boolean {
	let here: JsonValue = value;
	for (const segment of segments) {
		if (here === null || typeof here !== "object" || Array.isArray(here)) return true;
		if (!Object.hasOwn(here, segment)) return false;
		here = here[segment]!;
	}
	return true;
}
