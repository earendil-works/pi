// A row's facts as the store writes them (target §14, "Row facts, summaries and marks"): `setFacts`, a kind's plugin
// publishing when a thing or workspace of its kind was last active, what it asks of its viewers and its summary,
// checked against the kind's declared summary in the store (the types serve the author, the check the boundary), at
// the summary's version. Facts are a projection a kind publishes after its own commit, never in it (two objects, two
// transactions): idempotent, so a kind publishes again the facts of the rows it reconciles at its start, and a crash
// between the two leaves the old facts only until then.
//
// The summaries' migration: when a kind registers a summary of a higher version, the stored summaries below it are
// migrated by its `migrate` in batches, one commit each, in the order of index `by_summary` (no batch reads past its
// own rows), until none is left. A summary `migrate` turns into one its declaration refuses (its schema, its size), or
// a `migrate` that throws for it, leaves that row with no summary, reported: the other rows go on, and no list shows
// a stale shape.

import {
	and,
	type Context,
	eq,
	gt,
	invalid,
	lt,
	query,
	type RowOf,
	reportError,
	type Static,
	type TableDefinition,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue, isJsonValue } from "@earendil-works/p4/v1/server";
import type { RowFactsArgs } from "./contract.server.ts";
import { SUMMARY_MAX_BYTES, type SummaryDeclaration } from "./summary.ts";
import { type Changes, type Tables, Things, Workspaces } from "./tables.ts";

/** Where a kind's rows are: a thing kind's in `things`, a workspace kind's in `workspaces`; and its summary. */
export type FactsKind = {
	readonly of: "thing" | "workspace";
	readonly summary: SummaryDeclaration | undefined;
};

/** The kinds as the facts' writes see them now: one by name (`undefined`: nobody registers it), and every name. */
export type FactsKinds = {
	kind(name: string): FactsKind | undefined;
	names(): readonly string[];
};

/** A row's facts as a write sets them (the table's own columns: a rename breaks this): those left out stay. */
type FactsUpdate = Partial<
	Pick<RowOf<ColumnsOf<typeof Things>>, "touchedAt" | "attention" | "summary" | "summaryVersion">
>;

/** A table definition's columns. */
type ColumnsOf<D> = D extends TableDefinition<infer C, readonly string[]> ? C : never;

/** How many summaries one migration commit takes: a bound on one commit's length, not on how many are migrated. */
const MIGRATION_BATCH = 500;

/** The facts' writes inside the store's transactions, and the summaries' migration. */
export class RowFacts {
	readonly #t: Tables;
	readonly #kinds: FactsKinds;

	constructor(t: Tables, kinds: FactsKinds) {
		this.#t = t;
		this.#kinds = kinds;
	}

	/**
	 * Sets the facts of row `row` of kind `kind` (`Things.setFacts`): refused, with nothing written, for a kind nobody
	 * registers, a row that is not one of it, and a summary its kind declares none of or its declaration refuses (its
	 * schema, its size in UTF-8 bytes). An attention that is none of `ATTENTION` is the wire's to refuse.
	 */
	async set(tx: Tx, { row, kind, touchedAt, attention, summary }: Static<typeof RowFactsArgs>): Promise<null> {
		const of = this.#kinds.kind(kind);
		if (of === undefined) throw invalid("args", `things: no kind ${kind}`);
		const line =
			of.of === "thing"
				? await tx.get(this.#t.things, { thing: row })
				: await tx.get(this.#t.workspaces, { workspace: row });
		if (line?.kind !== kind) throw invalid("args", `things: ${row} is no ${kind}`);
		const facts: FactsUpdate = {};
		if (touchedAt !== undefined) facts.touchedAt = touchedAt;
		if (attention !== undefined) facts.attention = attention;
		if (summary !== undefined) {
			const declared = of.summary;
			if (declared === undefined) throw invalid("args", `things: ${kind} declares no summary`);
			const refused = refusal(declared, summary);
			if (refused !== undefined) throw invalid("args", `things: a ${kind} summary: ${refused}`);
			facts.summary = summary;
			facts.summaryVersion = declared.version;
		}
		if (of.of === "thing") tx.update(this.#t.things, { thing: row }, facts);
		else tx.update(this.#t.workspaces, { workspace: row }, facts);
		return null;
	}

	/**
	 * Migrates every stored summary below its kind's version now, `MIGRATION_BATCH` a commit (each through `write`, so
	 * the World follows it), kind after kind by name, until none is left; each batch reads its kind's summary now (a
	 * registration meanwhile is read at the next batch, and no gone plugin's declaration is held across batches). A
	 * store attempt ending meanwhile ends it quietly (the next attempt migrates what is left).
	 */
	async migrate(
		write: (fn: (tx: Tx, changes: Changes) => Promise<number>, ctx: Context) => Promise<number>,
		ctx: Context,
	): Promise<void> {
		for (const kind of this.#kinds.names()) {
			for (;;) {
				if (ctx.abortSignal?.aborted === true) return;
				const version = this.#kinds.kind(kind)?.summary?.version;
				if (version === undefined || version === 1) break;
				const moved = await write((tx) => this.#batch(tx, kind, ctx), ctx);
				if (moved === 0) break;
			}
		}
	}

	/**
	 * One batch of kind `kind`'s summaries below its version now, migrated, in the index's order (version, then key):
	 * answers how many.
	 */
	async #batch(tx: Tx, kind: string, ctx: Context): Promise<number> {
		const of = this.#kinds.kind(kind);
		const declared = of?.summary;
		if (of === undefined || declared === undefined) return 0;
		const version = declared.version;
		const migrated = (row: string, old: unknown, from: number) => {
			const outcome = migrationOf(declared, old, from);
			if (outcome.kind === "migrated") return { summary: outcome.summary, summaryVersion: version };
			reportError(
				`things: ${kind} ${row}'s summary of version ${from} could not be migrated to version ${version}`,
				outcome.reason,
				ctx,
			);
			return { summary: null, summaryVersion: 0 };
		};
		let moved = 0;
		if (of.of === "thing") {
			const below = query(Things)
				.where((r) => and(eq(r.kind, kind), gt(r.summaryVersion, 0), lt(r.summaryVersion, version)))
				.orderBy((r) => r.summaryVersion, "asc");
			for (const row of (await tx.page(this.#t.things, below, MIGRATION_BATCH)).items) {
				tx.update(this.#t.things, { thing: row.thing }, migrated(row.thing, row.summary, row.summaryVersion));
				moved++;
			}
		} else {
			const below = query(Workspaces)
				.where((r) => and(eq(r.kind, kind), gt(r.summaryVersion, 0), lt(r.summaryVersion, version)))
				.orderBy((r) => r.summaryVersion, "asc");
			for (const row of (await tx.page(this.#t.workspaces, below, MIGRATION_BATCH)).items) {
				const update = migrated(row.workspace, row.summary, row.summaryVersion);
				tx.update(this.#t.workspaces, { workspace: row.workspace }, update);
				moved++;
			}
		}
		return moved;
	}
}

/** One stored summary migrated: the summary, or why it has none now (its `migrate` threw, or its result is refused). */
type Migration =
	| { readonly kind: "migrated"; readonly summary: unknown }
	| { readonly kind: "none"; readonly reason: unknown };

/**
 * `old`, of version `from`, migrated by `declared.migrate`: a per-row failure (the kind's code throwing for this row, a
 * result its declaration refuses or that is no storable JSON, its check throwing) is this row's, never the batch's.
 */
function migrationOf(declared: SummaryDeclaration, old: unknown, from: number): Migration {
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
