// Marks on the server (target §14, "Marks"): `serveMarks`, through which a plugin declares its marks (`ThingMarks`,
// one contributor object per mark, `<mark>.mark`), `MyMarks` served for a person (their own marks only), and the
// store's write of one mark (`MarkWrites.set`), checked against the declared mark: a value its schema refuses is
// refused, its fallback deletes the stored row (no row is a mark at its fallback).

import {
	allow,
	constant,
	contribute,
	deny,
	type FacetHost,
	invalid,
	type P4Principal,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { ThingMarks, ThingsStore } from "./contract.server.ts";
import { type Mark, MyMarks } from "./marks.ts";
import { messages } from "./messages.ts";
import type { Tables } from "./tables.ts";

/**
 * Declares `marks` on `host` (a plugin's server facet): each in `ThingMarks` while the plugin is installed. A mark
 * whose fallback is no value of its schema is refused (its plugin fails to load): a row with no mark would hold none of
 * the mark's own values, and setting it back would be refused.
 */
export function serveMarks(host: FacetHost<P4Principal>, marks: readonly Mark[]): void {
	for (const mark of marks) {
		const reason = checkValue(mark.schema, mark.fallback);
		if (reason !== undefined) throw new Error(`serveMarks: ${mark.name}'s fallback is no value of it: ${reason}`);
	}
	for (const mark of marks) contribute(host, `${mark.name}.mark`, (self) => self.contribute(ThingMarks, mark));
}

/** Serves `MyMarks` on `host`: a person's own marks, set through the store. */
export function serveMyMarks(host: FacetHost<P4Principal>): void {
	host.serve(
		MyMarks,
		(_params, _principal, { person }, self) => {
			const store = self.get(ThingsStore, {});
			return {
				set: ({ workspace, row, mark, value }, ctx) => store.setMark({ person, workspace, row, mark, value }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person"
						? allow({ person: principal.id })
						: deny("things: marks are a person's", messages.message("notGiven")),
				),
		},
	);
}

/** One mark's write inside the store's transactions (who may set it is the caller's check, `store.ts`). */
/** A mark set: whose, on which row, which mark, its value. */
type MarkArgs = { readonly person: string; readonly row: string; readonly mark: string; readonly value: unknown };

/** The marks' writes inside the store's transactions. */
export class MarkWrites {
	readonly #t: Tables;
	readonly #marks: () => ReadonlyMap<string, TableItem<Mark>>;

	constructor(t: Tables, marks: () => ReadonlyMap<string, TableItem<Mark>>) {
		this.#t = t;
		this.#marks = marks;
	}

	/**
	 * Person `person`'s mark `mark` on row `row` set to `value`, decided by the write's check (`refusal`): its fallback
	 * deletes the stored row.
	 */
	set(tx: Tx, { person, row, mark, value }: MarkArgs): null {
		const declared = this.#marks().get(mark)?.value;
		if (declared === undefined) return null;
		if (value === declared.fallback) tx.delete(this.#t.marks, { person, row, mark });
		else tx.put(this.#t.marks, { person, row, mark, value });
		return null;
	}

	/** Throws why mark `mark` can't be set to `value`: nobody declares it now, or its schema refuses the value. */
	refusal({ mark, value }: Pick<MarkArgs, "mark" | "value">): void {
		const declared = this.#marks().get(mark)?.value;
		if (declared === undefined) throw invalid("args", `things: no mark ${mark}`);
		const reason = checkValue(declared.schema, value);
		if (reason !== undefined) throw invalid("args", `things: mark ${mark}: ${reason}`);
	}
}
