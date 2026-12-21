// The indexed preference rows. Keys belong to a person; unregistered declarations never cause deletion.

import {
	and,
	checkValue,
	eq,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { Preferences } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { preferencesPlugin } from "./plugin.ts";

const Key = { person: PersonId, key: str() };

const Value = { version: int(), value: unknown() };

/** The server's internal preference writes and single-row reads. */
export const PreferenceStore = preferencesPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		values: queries(obj(Value), { one: obj(Key) }),
		set: method(obj({ ...Key, ...Value })),
	},
});

const Values = preferencesPlugin.table("values", {
	version: 1,
	columns: { ...Key, version: int(), value: json(unknown(), { version: 1 }) },
	key: ["person", "key"],
});

/** Serves the preference store; validation and writes are part of the same transaction. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PreferenceStore, (_params, self) => {
		const values = self.table(Values);
		const declarations = self.registry(Preferences);
		return {
			values: self.queries(
				values,
				{ reads: ["version", "value"], map: ({ version, value }) => ({ version, value }) },
				{
					// Both parts of the primary key.
					one: ({ person, key }: { person: PersonId; key: string }) =>
						query(Values).where((row) => and(eq(row.person, person), eq(row.key, key))),
				},
			),
			set: (next, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(values, { person: next.person, key: next.key });
					if (old !== undefined && old.version > next.version)
						throw invalid("args", "preferences: stored value is from a newer version", {
							message: messages.message("saveFailed"),
						});
					const declaration = declarations.value.get(next.key)?.value;
					tx.check(() => {
						if (
							declaration === undefined ||
							declaration.version !== next.version ||
							declaration !== declarations.value.get(next.key)?.value
						)
							throw invalid("args", "preferences: key is unregistered or its version changed", {
								message: messages.message("saveFailed"),
							});
						if (checkValue(declaration.schema, next.value) !== undefined)
							throw invalid("args", "preferences: value does not match its declaration", {
								message: messages.message("saveFailed"),
							});
					});
					tx.put(values, next);
					return null;
				}, ctx),
		};
	});
}
