// A kind's summary (target §14, "Row facts, summaries and marks"): a small typed value per row of the kind (a session's
// last answer, its running subagents, its title), declared by the kind, published by its plugin after the commit of the
// change it reflects (`row-facts.ts`), and shown to anyone who sees the row, so it holds nothing a tick guards. It is a
// small projection for lists, held in memory for every row of its kind: the kind keeps it small (no bound is enforced;
// the store checks strict JSON and the schema). Lists may filter and sort by its declared `fields` only (numbers and
// texts at its top level). A kind's next version may declare a new summary at a higher `version` with a pure `migrate`
// from the one before; stored summaries are read through it (`summaries.ts`), never migrated by a job, and a row is
// stored in the new shape when its summary is next written.

import { type KindName, type Schema, type Static, schemaFingerprint } from "@earendil-works/p4/v1";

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

/**
 * A summary's field as a Selection's condition names it (`unread(ReadAt, SessionSummary.field("answeredAt"))`): made
 * only by a defined summary's `field`, so an undeclared field is refused in the types and at definition.
 */
export type SummaryFieldRef = { readonly kind: "summary"; readonly field: string };

/** A declared summary (see `defineSummary`): its declaration, and `field` naming one of its declared fields. */
export type DefinedSummary<S extends Schema = Schema, F extends string = string> = SummaryDeclaration<S> & {
	/** Its declared field `name`, for a Selection's condition; an undeclared one throws (JavaScript callers). */
	field(name: F): SummaryFieldRef;
};

/**
 * Declares a summary (see `SummaryDeclaration`): its fields are typed by its schema; checked here is what types can't
 * state: a version that is a safe integer of 1 or more, a `migrate` from version 2 on, and an object schema
 * (`Schema` admits others).
 */
export function defineSummary<const S extends Schema, const F extends SummaryField<Static<S>>>(
	declaration: SummaryDeclaration<S> & { readonly fields: readonly F[] },
): DefinedSummary<S, F> {
	const { version, schema, migrate, fields } = declaration;
	// A safe integer: the version is stored in an integer column, and compared exactly.
	if (!Number.isSafeInteger(version) || version < 1) {
		throw new Error(`a summary's version is a safe integer of 1 or more, not ${version}`);
	}
	if (version > 1 && migrate === undefined) throw new Error(`a summary of version ${version} migrates the one before`);
	// A Chord schema is a JSON Schema: an object's is of type `object`.
	if ((schema as { readonly type?: unknown }).type !== "object") throw new Error("a summary's schema is an object");
	return {
		...declaration,
		field: (name) => {
			// Declaration policy: a JavaScript caller may name any text.
			if (!fields.includes(name)) throw new Error(`the summary declares no field ${name}`);
			return { kind: "summary", field: name };
		},
	};
}

/** A summary's form, as the store records it per kind: its version and its schema's fingerprint. */
export type SummaryForm = { readonly version: number; readonly fingerprint: string };

/**
 * `declared`'s form (kind `kind`'s summary): the fingerprint of its schema's normal form, the same for a schema built
 * anew with the same shape (a reloaded plugin's).
 */
export function summaryForm(kind: KindName, declared: SummaryDeclaration): SummaryForm {
	return { version: declared.version, fingerprint: schemaFingerprint(declared.schema, `${kind}'s summary`) };
}

/**
 * Why kind `kind`'s summary of form `next` can't follow the one of form `before` (`undefined`: it can): its version
 * goes down, or its shape changed (another fingerprint) at the same version. A higher version follows: its `migrate`
 * reads the stored summaries in its shape.
 */
export function nextSummaryRefusal(
	kind: KindName,
	before: SummaryForm | undefined,
	next: SummaryForm,
): string | undefined {
	if (before === undefined) return undefined;
	if (next.version < before.version)
		return `${kind}: its summary's version goes down (${before.version} to ${next.version})`;
	if (next.version === before.version && next.fingerprint !== before.fingerprint) {
		return `${kind}: a new summary shape needs a higher version than ${before.version}`;
	}
	return undefined;
}

/** Throws unless a kind's next summary `next` follows `before` (`nextSummaryRefusal`): a thing kind's `evolve`. */
export function checkNextSummary(
	kind: KindName,
	before: SummaryDeclaration | undefined,
	next: SummaryDeclaration,
): void {
	if (before === undefined || next === before) return;
	const refused = nextSummaryRefusal(kind, summaryForm(kind, before), summaryForm(kind, next));
	if (refused !== undefined) throw new Error(refused);
}
