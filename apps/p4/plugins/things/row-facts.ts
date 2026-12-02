// A row's facts as the store writes them (target §14, "Row facts, summaries and marks"): `setFacts`, a kind's plugin
// publishing when a thing or workspace of its kind was last active, what it asks of its viewers and its summary,
// checked against the kind's summary in use (`summaries.ts`; the types serve the author, the check the boundary) and
// written at its version. The write's step check asks, at its turn, that this declaration is still the one in use and
// its form recorded (a registration between the call and the commit refuses it). Facts are a projection a kind
// publishes after its own commit, never in it (two objects, two transactions): idempotent, so a kind publishes again the
// facts of the rows it reconciles at its start, and a crash between the two leaves the old facts only until then.

import { ChordError, invalid, type RowOf, type Static, type TableDefinition, type Tx } from "@earendil-works/p4/v1";
import { checkValue, isJsonValue } from "@earendil-works/p4/v1/server";
import type { Caches } from "./caches.ts";
import type { RowFactsArgs } from "./contract.server.ts";
import type { Summaries } from "./summaries.ts";
import { SUMMARY_MAX_BYTES, type SummaryDeclaration } from "./summary.ts";
import type { Tables, Things } from "./tables.ts";

/** Where a kind's rows are (`undefined`: nobody registers it): a thing kind's in `things`, a workspace kind's in `workspaces`. */
export type FactsKinds = (name: string) => "thing" | "workspace" | undefined;

/** A row's facts as a write sets them (the table's own columns: a rename breaks this): those left out stay. */
type FactsUpdate = Partial<
	Pick<RowOf<ColumnsOf<typeof Things>>, "touchedAt" | "attention" | "summary" | "summaryVersion">
>;

/** A table definition's columns. */
type ColumnsOf<D> = D extends TableDefinition<infer C, readonly string[]> ? C : never;

/** The facts' writes inside the store's transactions. */
export class RowFacts {
	readonly #t: Tables;
	readonly #c: Caches;
	readonly #kinds: FactsKinds;
	readonly #summaries: Summaries;

	constructor(t: Tables, c: Caches, kinds: FactsKinds, summaries: Summaries) {
		this.#t = t;
		this.#c = c;
		this.#kinds = kinds;
		this.#summaries = summaries;
	}

	/**
	 * Sets the facts of row `row` of kind `kind` (`Things.setFacts`): refused, with nothing written, for a kind nobody
	 * registers, a row that is not one of it, and a summary its kind has none in use of or that its declaration in use
	 * refuses (its schema, its size in UTF-8 bytes); refused at its turn when that declaration is no longer in use
	 * (`invalid`) or its form not recorded yet (`unavailable`: a failed record; the next registration records it). An
	 * attention that is none of `ATTENTION` is the wire's to refuse.
	 */
	async set(tx: Tx, { row, kind, touchedAt, attention, summary }: Static<typeof RowFactsArgs>): Promise<null> {
		const of = this.#kinds(kind);
		if (of === undefined) throw invalid("args", `things: no kind ${kind}`);
		const line =
			of === "thing"
				? await tx.get(this.#t.things, { thing: row })
				: await tx.get(this.#t.workspaces, { workspace: row });
		if (line?.kind !== kind) throw invalid("args", `things: ${row} is no ${kind}`);
		const facts: FactsUpdate = {};
		if (touchedAt !== undefined) facts.touchedAt = touchedAt;
		if (attention !== undefined) facts.attention = attention;
		if (summary !== undefined) {
			const used = this.#summaries.inUse(kind);
			if (used === undefined) throw invalid("args", `things: ${kind} has no summary in use`);
			const refused = refusal(used.declaration, summary);
			if (refused !== undefined) throw invalid("args", `things: a ${kind} summary: ${refused}`);
			facts.summary = summary;
			facts.summaryVersion = used.declaration.version;
			tx.check((read) => {
				if (this.#summaries.inUse(kind) !== used) {
					throw invalid("args", `things: ${kind}'s summary in use changed before this summary was written`);
				}
				const recorded = read(this.#c.forms).get({ kind });
				if (recorded?.version !== used.form.version || recorded.fingerprint !== used.form.fingerprint) {
					throw new ChordError({ code: "unavailable", message: `things: ${kind}'s summary form isn't recorded` });
				}
			});
		}
		if (of === "thing") tx.update(this.#t.things, { thing: row }, facts);
		else tx.update(this.#t.workspaces, { workspace: row }, facts);
		return null;
	}
}

/** One stored summary migrated: the summary, or why it has none now (its `migrate` threw, or its result is refused). */
export type Migration =
	| { readonly kind: "migrated"; readonly summary: unknown }
	| { readonly kind: "none"; readonly reason: unknown };

/**
 * `old`, of version `from`, migrated by `declared.migrate` (`summaries.ts` reads stored summaries so): a per-row failure
 * (the kind's code throwing for this row, a result its declaration refuses or that is no storable JSON, its check
 * throwing) is this row's alone.
 */
export function migrationOf(declared: SummaryDeclaration, old: unknown, from: number): Migration {
	try {
		const next = declared.migrate!(old, from);
		const refused = refusal(declared, next);
		return refused === undefined ? { kind: "migrated", summary: next } : { kind: "none", reason: refused };
	} catch (error) {
		return { kind: "none", reason: error };
	}
}

/**
 * Why `summary` is no summary of `declared` (`undefined`: it is): it is no strict JSON (a `bigint`, a non-finite
 * number, a class instance, an accessor), its schema refuses it, or its JSON is longer than `SUMMARY_MAX_BYTES` in
 * UTF-8. The one check of every summary written, set or migrated.
 */
export function refusal(declared: SummaryDeclaration, summary: unknown): string | undefined {
	// Strict JSON first: its walk reads only data properties, so no accessor of a value refused here ever runs.
	if (!isJsonValue(summary)) return "not strict JSON (finite numbers, plain objects and arrays, no cycles)";
	const reason = checkValue(declared.schema, summary);
	if (reason !== undefined) return reason;
	const bytes = Buffer.byteLength(JSON.stringify(summary), "utf8");
	return bytes > SUMMARY_MAX_BYTES ? `${bytes} bytes of JSON, more than ${SUMMARY_MAX_BYTES}` : undefined;
}
