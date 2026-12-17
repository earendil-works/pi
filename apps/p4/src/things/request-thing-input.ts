// The worker's Make request token; the store decides and records the target's category.

import { obj } from "@earendil-works/chord";
import { KindName } from "../api/v1/shared/ids.ts";
import { thingsPlugin } from "./plugin.ts";

/** The one short name shared by the worker token and the stored form. */
export const THING_REQUEST_SHORT = "thing";

/** Use with `raiseAsAgents` to ask for a thing by kind or interface name. */
export const ThingRequest = {
	name: thingsPlugin.id(THING_REQUEST_SHORT),
	input: obj({ kind: KindName }),
} as const;
