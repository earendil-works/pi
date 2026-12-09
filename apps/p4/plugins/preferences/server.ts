// Serves the preference registry and the signed-in person's effective value and writes.

import { allow, checkValue, constant, defineFacet, deny } from "@earendil-works/p4/v1";
import { isJsonValue } from "@earendil-works/p4/v1/server";
import { collectedByKey } from "../things/collect.ts";
import { Preferences } from "./contract.server.ts";
import { MyPreferences, type Preference, PreferenceKey } from "./contract.ts";
import { PreferenceStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	host.serve(Preferences, {
		compose: (entries, { report }) => {
			const valid = entries.map((entry) => ({
				...entry,
				value: entry.value.filter((declaration) => {
					const { name, version, schema } = declaration;
					// A declaration is plugin policy: its default and migration must match its version.
					try {
						if (
							checkValue(PreferenceKey, name) === undefined &&
							Number.isSafeInteger(version) &&
							version >= 1 &&
							version > 1 === (declaration.migrate !== undefined) &&
							checkValue(schema, declaration.default) === undefined
						)
							return true;
					} catch {
						// A malformed schema must not disable unrelated declarations.
					}
					report({ message: "invalid preference declaration", plugins: [entry.plugin] });
					return false;
				}),
			}));
			return collectedByKey(valid, ({ name }) => name, report);
		},
	});
	serveStore(host);
	host.serve(
		MyPreferences,
		({ key }, _principal, { person }, self) => {
			const store = self.get(PreferenceStore, {});
			const declarations = self.registry(Preferences);
			const row = self.liveQuery(store.values.one, { person, key }, { first: 1 });
			return {
				current: self.derive([declarations, row], ([declared, { rows }]) => {
					const preference = declared.get(key)?.value;
					return preference === undefined ? UNREGISTERED : effective(preference, rows[0]);
				}),
				set: ({ version, value }, ctx) => store.set({ person, key, version, value }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
});

const NOT_PERSON = deny("preferences: only a person has preferences");

const UNREGISTERED = { version: 0, value: null } as const;

/** Resolves a stored row under the current declaration, without rewriting older rows on read. */
function effective(preference: Preference, row: { readonly version: number; readonly value: unknown } | undefined) {
	let value = preference.default;
	if (row !== undefined && row.version <= preference.version) {
		try {
			const candidate =
				row.version === preference.version ? row.value : preference.migrate?.(row.value, row.version);
			if (isJsonValue(candidate) && checkValue(preference.schema, candidate) === undefined) value = candidate;
		} catch {
			// A plugin's migration can reject its old persisted value. Keep it and show the usable default.
		}
	}
	return { version: preference.version, value };
}
