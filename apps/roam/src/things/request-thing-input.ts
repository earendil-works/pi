// The worker's Make request token; the store decides and records the target's category.

import { map, obj, opt, type Schema, str } from "@earendil-works/chord";
import { KindName } from "../api/v1/shared/ids.ts";
import { thingsPlugin } from "./plugin.ts";
import { RequestValue } from "./request-contract.ts";
import { NAME_MAX } from "./workspace.ts";

/** The one short name shared by the worker token and the stored form. */
export const THING_REQUEST_SHORT = "thing";

export const MakeName = str({ min: 1, max: NAME_MAX });
const NameOnly = { name: opt(MakeName) };

/** The server checks the suggested fields against the requested kind when the worker raises the request. */
const Prefill = obj({ ...NameOnly, input: opt(map(RequestValue)) });

/** An interface has no Make input until the responder chooses an implementation. */
export function makePrefillSchema(input?: Schema) {
	return input === undefined ? obj(NameOnly) : obj({ ...NameOnly, input: opt(partialMakeInput(input)) });
}

/** A suggestion may omit whole fields. A supplied field still follows its full schema, including any alternatives. */
export function partialMakeInput({ required: _required, ...fields }: Schema): Schema {
	return fields;
}

/** Use with `raiseAsAgents` to ask for a thing by kind or interface name. */
export const ThingRequest = {
	name: thingsPlugin.id(THING_REQUEST_SHORT),
	input: obj({ kind: KindName, prefill: opt(Prefill) }),
	prefill: Prefill,
} as const;
