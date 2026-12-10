// Marks on the server (target §14, "Marks"): `serveMarks`, through which a plugin declares its marks (`ThingMarks`,
// one contributor object per mark, `<mark>.mark`), `MyMarks` served for a person (their own marks only), and the
// store's write of one mark (`MarkWrites.set`), checked against the declared mark: a value its schema refuses is
// refused, its fallback deletes the stored row (no row is a mark at its fallback), a rising mark's value below the
// stored one is refused at the write's turn and one equal to it writes nothing.

import {
	allow,
	constant,
	contribute,
	deny,
	type FacetHost,
	invalid,
	type P4Principal,
	type PersonId,
	type TableItem,
	type ThingOrWorkspaceId,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import type { Caches, Reads } from "./caches.ts";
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
						? allow({ person: principal.person })
						: deny("things: marks are a person's", messages.message("notGiven")),
				),
		},
	);
}

/** A mark set: whose, on which row, which mark, its value. */
type MarkArgs = {
	readonly person: PersonId;
	readonly row: ThingOrWorkspaceId;
	readonly mark: string;
	readonly value: unknown;
};

/** The marks' writes inside the store's transactions (who may set one is the caller's check, `checks.ts`). */
export class MarkWrites {
	readonly #t: Tables;
	readonly #c: Caches;
	readonly #marks: () => ReadonlyMap<string, TableItem<Mark>>;

	constructor(t: Tables, c: Caches, marks: () => ReadonlyMap<string, TableItem<Mark>>) {
		this.#t = t;
		this.#c = c;
		this.#marks = marks;
	}

	/** Mark `mark`'s declaration now (`undefined`: nobody declares it): what a set is staged from and checked against. */
	declared(mark: string): Mark | undefined {
		return this.#marks().get(mark)?.value;
	}

	/**
	 * Person `person`'s mark `mark` on row `row` set to `value` as declaration `declared` says (staged from it, decided by
	 * the write's check, `refusal`): its fallback deletes the stored row; a rising mark's value stored already writes
	 * nothing (no change reaches the person's views).
	 */
	set(tx: Tx, { person, row, mark, value }: MarkArgs, declared: Mark | undefined): null {
		if (declared === undefined) return null;
		// The cache as adopted, without the group's earlier steps: safe only for a rising mark, whose stored value can only
		// have risen by the write's turn, where the check refuses a lower one; any other mark's equal set might undo an
		// earlier step's.
		if (declared.rises && value === (this.#c.marks.get({ person, row, mark })?.value ?? declared.fallback))
			return null;
		if (value === declared.fallback) tx.delete(this.#t.marks, { person, row, mark });
		else tx.put(this.#t.marks, { person, row, mark, value });
		return null;
	}

	/**
	 * Throws why mark `mark` can't be set to `value` as staged from `declared`, read through the write's step (`reads`):
	 * nobody declares it now, it is declared anew since (by identity: the set was staged from another declaration), its
	 * schema refuses the value, or it rises and the value is below the one stored (its fallback when none is). The fence
	 * is the declaration's meaning, not its registration's lifetime: a declaration is immutable, so the same one
	 * uninstalled and registered again meanwhile stages the same write, which stands.
	 */
	refusal(reads: Reads, { person, row, mark, value }: MarkArgs, declared: Mark | undefined): void {
		const now = this.#marks().get(mark)?.value;
		if (now === undefined) throw invalid("args", `things: no mark ${mark}`);
		if (now !== declared) throw invalid("args", `things: mark ${mark} changed while it was set`);
		const reason = checkValue(now.schema, value);
		if (reason !== undefined) throw invalid("args", `things: mark ${mark}: ${reason}`);
		if (now.rises) {
			// A rising mark's schema is a number's (`defineMark`) and the value passed it; so is what was stored.
			const stored = (reads.marks.get({ person, row, mark })?.value ?? now.fallback) as number;
			// Its own message key, so a caller tells it from a refused value without matching text.
			if ((value as number) < stored)
				throw invalid("args", `things: mark ${mark} only rises`, { message: messages.message("markBelow") });
		}
	}
}
