// Marks (target §14, "Row facts, summaries and marks"): a person's own facts about a row (pinned, read up to), an open
// set each plugin declares (`defineMark("coding.pinned", bool(), false)`: namespaced by the plugin, typed by its
// schema, with the value a row has when nothing is stored). The things store keeps every set mark in one table
// (`things.marks`): no row is a mark at its fallback. Marks are private: only their person sets them (`MyMarks`) and
// only that person's lists read them. A plugin's marks stay stored when it is uninstalled; no list can name a mark
// nobody declares now. A mark has no versions: a new shape is a new name.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import { method, obj, remote, type Schema, Server, type Static, str, unknown } from "@earendil-works/p4/v1";

/** A mark's fallback: a flag, a number or a text (what a row has when no value is stored). */
export type MarkValue = boolean | number | string;

/** A declared mark: its name (`<plugin>.<mark>`), its schema and its fallback. */
export type Mark<T extends MarkValue = MarkValue> = {
	readonly name: string;
	readonly schema: Schema<T>;
	readonly fallback: T;
};

/** A mark's name: a plugin's name, a dot, the mark's (lowercase words joined by `-`). */
const MARK_NAME = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

/**
 * Declares mark `name` of `schema` (a flag, a number or a text: marks are what a person notes about a row, never
 * content), `fallback` when nothing is stored. Checked here what types can't state: the name's shape (that the fallback
 * is a value of the schema is checked where the mark is registered, `serveMarks`: shared code has no validator).
 */
export function defineMark<S extends Schema<MarkValue>>(name: string, schema: S, fallback: Static<S>): Mark<Static<S>> {
	if (!MARK_NAME.test(name)) throw new Error(`defineMark: "${name}" is no <plugin>.<mark>`);
	// `S` is a schema of `MarkValue`s; its static type is what the mark holds.
	return { name, schema: schema as Schema<Static<S>>, fallback };
}

/**
 * The caller's own marks (a person's; nobody else's object): `set` stores `value` of mark `mark` on row `row` (a
 * thing's or a workspace's id) as the person sees it in `workspace` (a workspace's own row: itself), checked against
 * the mark's schema; its fallback deletes the stored one. Refused for a mark nobody declares, a value its schema
 * refuses, and a row the person isn't let in on there (the same refusal for a row that doesn't exist: no existence
 * oracle).
 */
export const MyMarks = remote("things.my-marks", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: str() }),
	methods: {
		set: method(
			obj({ workspace: str({ max: 100 }), row: str({ max: 100 }), mark: str({ max: 200 }), value: unknown() }),
		),
	},
});
