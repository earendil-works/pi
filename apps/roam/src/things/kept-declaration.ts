// What a keeper declares per kept thing (target §4, "Kept things"): the winning entry of its config file, for policy to
// judge (`keepThingsFrom`'s declarations). A schema, so a keeper may store it and contribute it as JSON.

import {
	int,
	type JsonValue,
	KindName,
	obj,
	PluginName,
	type Schema,
	type Static,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ConfigLayer } from "../api/v1/shared/config-layer.ts";
import { KeptFile } from "./contract.ts";

/**
 * A kind's prepared value as declarations carry it: JSON by the kind's own schema, checked where it is read. Chord has
 * no JSON-value schema, so this is `unknown()` read as JSON: the one cast, for that reason.
 */
const Prepared = unknown() as Schema<JsonValue>;

/**
 * What a keeper declares per thing: who keeps it, the winning entry's kind, file key, layer and prepared value, and the
 * file and generation of the state it was prepared from. The generation is provenance, never a fence: a declaration
 * stays in force across unrelated edits while its entry still wins, so a reader uses the current state for writes.
 */
export const KeptDeclaration = obj({
	keeper: PluginName,
	kind: KindName,
	key: str({ min: 1, max: 200 }),
	layer: ConfigLayer,
	prepared: Prepared,
	file: KeptFile,
	generation: int({ min: 1 }),
});

/** What a keeper declares per thing (see `KeptDeclaration`). */
export type KeptDeclaration = Static<typeof KeptDeclaration>;
