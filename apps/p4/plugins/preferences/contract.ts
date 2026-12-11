// The preferences plugin's contract (`@earendil-works/p4/v1/preferences`): a plugin's personal preference, declared,
// and the signed-in person's object for one key.

import {
	checkValue,
	int,
	type JsonValue,
	method,
	obj,
	PersonId,
	type Preference,
	Server,
	str,
	unknown,
	VIEW_ID_PATTERN,
} from "@earendil-works/p4/v1";
import { preferencesPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** Reads a preference's wire value only at its declared version and schema. */
export function readPreferenceValue<T extends JsonValue>(
	preference: Preference<T>,
	current: { readonly version: number; readonly value: unknown },
): T {
	if (current.version !== preference.version || checkValue(preference.schema, current.value) !== undefined)
		return preference.default;
	// The preference's schema just checked the wire value.
	return current.value as T;
}

/** A preference key, with the same kebab-case parts and wire bound as a view or app name. */
export const PreferenceKey = str({ pattern: VIEW_ID_PATTERN });

/** The signed-in person's effective value for `key`; version zero means no declaration is registered. */
export const MyPreferences = preferencesPlugin.remote("mine", {
	version: 1,
	params: { key: PreferenceKey },
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { current: obj({ version: int(), value: unknown() }) },
	methods: { set: method(obj({ version: int(), value: unknown() })) },
});
