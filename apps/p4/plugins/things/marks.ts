// Marks (target §14, "Row facts, summaries and marks"): a person's own facts about a row (pinned, read up to), an open
// set each plugin declares (`plugin(...).mark("pinned", bool(), false)`: named by the plugin's package, typed by its
// schema, with the value a row has when nothing is stored). The things store keeps every set mark in one table
// (`@earendil-works/p4-things.marks`): no row is a mark at its fallback. Marks are private: only their person sets them
// (`MyMarks`) and only that person's lists read them. A plugin's marks stay stored when it is uninstalled; no list can
// name a mark nobody declares now. A mark has no versions: a new shape is a new name. A number mark may be declared
// rising (`rises`: a read-at), so a set below the stored value is refused and a stale device can't move it back.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	method,
	obj,
	PersonId,
	type Schema,
	Server,
	type Static,
	str,
	type ThingOrWorkspaceId,
	unknown,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** A mark's fallback: a flag, a number or a text (what a row has when no value is stored). */
export type MarkValue = boolean | number | string;

/**
 * A declared mark: its name (`<package>.<mark>`), its schema, its fallback, and whether it only rises (`rises`: a
 * number mark whose set below the stored value is refused).
 */
export type Mark<T extends MarkValue = MarkValue> = {
	readonly name: string;
	readonly schema: Schema<T>;
	readonly fallback: T;
	readonly rises: boolean;
};

/** The longest mark name (see `MarkName`). */
const MARK_NAME_MAX = 256;

/**
 * A mark's name on the wire (`<package>.<mark>`): the one bound its declaration, a Selection's spec and `MyMarks.set`
 * share, a view id's (an npm package name is at most 214 characters, so any package with a short mark name fits).
 */
export const MarkName = str({ max: MARK_NAME_MAX });

/** How a mark is declared beyond its schema: `rises` for a number mark that only rises (a read-at). */
export type MarkOptions = { readonly rises?: true };

/**
 * Declares mark `name` (`<package>.<mark>`, made by `plugin(...).mark`) of `schema` (a flag, a number or a text:
 * marks are what a person notes about a row, never content), `fallback` when nothing is stored; `options.rises` for a
 * number mark that only rises. Checked here what types can't state: that a rising mark's schema is a number's (`int()`
 * or `num()`: the declaration's policy; that the fallback is a value of the schema is checked where the mark is
 * registered, `serveMarks`: shared code has no validator).
 */
export function defineMark<S extends Schema<MarkValue>>(
	name: string,
	schema: S,
	fallback: Static<S>,
	options: MarkOptions = {},
): Mark<Static<S>> {
	// Declaration policy: a name past the wire's bound is refused here, never minted unusable.
	if (name.length > MARK_NAME_MAX) throw new Error(`defineMark: ${name} is longer than a mark's name may be`);
	const rises = options.rises === true;
	// A schema is plain JSON Schema: its `type` says whether it holds numbers.
	if (rises && schema.type !== "integer" && schema.type !== "number")
		throw new Error(`defineMark: ${name} rises, but its schema is no number's`);
	// `S` is a schema of `MarkValue`s; its static type is what the mark holds.
	return { name, schema: schema as Schema<Static<S>>, fallback, rises };
}

/**
 * The caller's own marks (a person's; nobody else's object): `set` stores `value` of mark `mark` on row `row` (a
 * thing's or a workspace's id) as the person sees it in `workspace` (a workspace's own row: itself), checked against
 * the mark's schema; its fallback deletes the stored one. Refused for a mark nobody declares, a value its schema
 * refuses, and a row the person isn't let in on there (the same refusal for a row that doesn't exist: no existence
 * oracle), and for a rising mark a value below the one stored (`invalid` with the message key `markBelow`; one equal
 * to it writes nothing).
 */
export const MyMarks = thingsPlugin.remote("my-marks", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: {
		set: method(
			obj({
				workspace: str<WorkspaceId>({ max: 100 }),
				row: str<ThingOrWorkspaceId>({ max: 100 }),
				mark: MarkName,
				value: unknown(),
			}),
		),
	},
});
