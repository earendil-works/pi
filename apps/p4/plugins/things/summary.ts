// A kind's summary (target §14, "Row facts, summaries and marks"): a small typed value per row of the kind (a session's
// last answer, its running subagents, its title), declared by the kind, written by its plugin in the commit of the
// change it reflects, and shown to anyone who sees the row, so it holds nothing a tick guards. Lists may filter and sort
// by its declared `fields` only (numbers and texts at its top level). A kind's next version may declare a new summary
// at a higher `version` with a pure `migrate` from the one before; when it registers, the store migrates the stored
// summaries of the kind in batches (`summaries.ts`), and until a row is migrated it shows no summary.

import type { Schema, Static } from "@earendil-works/p4/v1";

/** The keys of object type `T` whose values are numbers or texts (optional or not): what a list may sort by. */
export type SummaryField<T> = {
	[K in keyof T & string]-?: NonNullable<T[K]> extends number | string ? K : never;
}[keyof T & string];

/** A kind's summary as it declares it (see the file's head). */
export type SummaryDeclaration<S extends Schema = Schema> = {
	/** Its version: 1 at first; a new shape is a higher one, with `migrate` from the one before. */
	readonly version: number;
	/** Its schema: an object (`obj(...)`). */
	readonly schema: S;
	/** The fields lists may filter and sort by. */
	readonly fields: readonly SummaryField<Static<S>>[];
	/** The stored summary of version `from` (every version below this one) in this version's shape. */
	readonly migrate?: (old: unknown, from: number) => Static<S>;
};

/** A summary's JSON is at most this long: every row's summary is in memory and shown to everyone who sees the row. */
export const SUMMARY_MAX_BYTES = 512;

/**
 * Declares a summary (see `SummaryDeclaration`); declaration policy the types state but JavaScript callers can skip is
 * checked here: an object schema, a positive integer version, fields that are its numbers or texts, and a `migrate`
 * from version 2 on.
 */
export function defineSummary<const S extends Schema>(declaration: SummaryDeclaration<S>): SummaryDeclaration<S> {
	const { version, schema, fields, migrate } = declaration;
	if (!Number.isInteger(version) || version < 1) throw new Error(`a summary's version is 1 or more, not ${version}`);
	if (version > 1 && migrate === undefined) throw new Error(`a summary of version ${version} migrates the one before`);
	const properties = propertiesOf(schema);
	for (const field of fields) {
		const type = typeOf(properties[field]);
		if (type !== "number" && type !== "integer" && type !== "string") {
			throw new Error(`a summary's field "${field}" is no number or text of its schema`);
		}
	}
	return declaration;
}

/** Whether a kind's next summary `next` follows `before` (its own version kept, or a higher one with `migrate`). */
export function checkNextSummary(kind: string, before: SummaryDeclaration | undefined, next: SummaryDeclaration): void {
	if (before === undefined || next === before) return;
	if (next.version < before.version) throw new Error(`${kind}: its summary's version goes down (${next.version})`);
	if (next.version === before.version && next.schema !== before.schema) {
		throw new Error(`${kind}: a new summary shape needs a higher version`);
	}
}

/** The properties of an object schema, by name (a trust boundary: a declaration's schema). */
function propertiesOf(schema: Schema): Readonly<Record<string, unknown>> {
	const shape = schema as { readonly type?: unknown; readonly properties?: Readonly<Record<string, unknown>> };
	if (shape.type !== "object" || shape.properties === undefined) throw new Error("a summary's schema is an object");
	return shape.properties;
}

/** The JSON type of a property schema (`undefined`: none such). */
function typeOf(property: unknown): unknown {
	return (property as { readonly type?: unknown } | undefined)?.type;
}
