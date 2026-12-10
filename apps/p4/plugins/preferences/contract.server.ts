// The server registry through which plugins declare their preferences.

import type { Preference, TableItem } from "@earendil-works/p4/v1";
import { preferencesPlugin } from "./plugin.ts";

/** Preferences contributed by the server facets that own their meaning. */
export const Preferences = preferencesPlugin.registry<
	readonly Preference[],
	ReadonlyMap<string, TableItem<Preference>>
>("declarations", { version: 1 });
