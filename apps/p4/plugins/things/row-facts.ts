// A row's facts as the store writes them (target §14, "Row facts, summaries and marks"): `setFacts`, a kind's plugin
// setting when a thing or workspace of its kind was last active, what it asks of its viewers and its summary, checked
// against the kind's declared summary in the store (the types serve the author, the check the boundary), at the
// summary's version; and the summaries' migration: when a kind registers a summary of a higher version, the stored
// summaries below it are migrated by its pure `migrate` in batches, one commit each, until none is left. A
// summary `migrate` turns into something its schema refuses becomes none (reported): a list shows no stale shape.

import {
	and,
	type Context,
	eq,
	gt,
	invalid,
	lt,
	query,
	reportError,
	type Static,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import type { RowFactsArgs } from "./contract.server.ts";
import { SUMMARY_MAX_BYTES, type SummaryDeclaration } from "./summary.ts";
import { type Changes, type Tables, Things, Workspaces } from "./tables.ts";

/** Where a kind's rows are: a thing kind's in `things`, a workspace kind's in `workspaces`; and its summary. */
export type FactsKind =
	| { readonly of: "thing"; readonly summary: SummaryDeclaration | undefined }
	| { readonly of: "workspace"; readonly summary: SummaryDeclaration | undefined };

/** The kinds as the facts' writes see them now: one by name (`undefined`: nobody registers it), and every one. */
export type FactsKinds = {
	kind(name: string): FactsKind | undefined;
	all(): Iterable<readonly [string, FactsKind]>;
};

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
	 * Sets the facts of row `row` of kind `kind` (`Things.setFacts`): refused for a kind nobody registers, a row that
	 * is not one of it, an attention that is none of `ATTENTION` (the wire's), and a summary its kind declares none of,
	 * its schema refuses, or longer than `SUMMARY_MAX_BYTES`.
	 */
	async set(tx: Tx, { row, kind, touchedAt, attention, summary }: Static<typeof RowFactsArgs>): Promise<null> {
		const of = this.#kinds.kind(kind);
		if (of === undefined) throw invalid("args", `things: no kind ${kind}`);
		const line =
			of.of === "thing"
				? await tx.get(this.#t.things, { thing: row })
				: await tx.get(this.#t.workspaces, { workspace: row });
		if (line?.kind !== kind) throw invalid("args", `things: ${row} is no ${kind}`);
		const facts: { touchedAt?: number; attention?: string; summary?: unknown; summaryVersion?: number } = {};
		if (touchedAt !== undefined) facts.touchedAt = touchedAt;
		if (attention !== undefined) facts.attention = attention;
		if (summary !== undefined) {
			facts.summary = checkedSummary(kind, of.summary, summary);
			facts.summaryVersion = of.summary!.version;
		}
		if (of.of === "thing") tx.update(this.#t.things, { thing: row }, facts);
		else tx.update(this.#t.workspaces, { workspace: row }, facts);
		return null;
	}

	/**
	 * Migrates every stored summary below its kind's version now, `MIGRATION_BATCH` a commit (each through `write`, so
	 * the World follows it), kind after kind, until none is left; a registration meanwhile is read at the next batch.
	 */
	async migrate(
		write: (fn: (tx: Tx, changes: Changes) => Promise<number>, ctx: Context) => Promise<number>,
		ctx: Context,
	): Promise<void> {
		for (const [kind, of] of this.#kinds.all()) {
			if (of.summary === undefined || of.summary.version === 1) continue;
			for (;;) {
				const moved = await write((tx) => this.#batch(tx, kind, ctx), ctx);
				if (moved === 0) break;
			}
		}
	}

	/** One batch of kind `kind`'s summaries below its version now, migrated; answers how many. */
	async #batch(tx: Tx, kind: string, ctx: Context): Promise<number> {
		const of = this.#kinds.kind(kind);
		const declared = of?.summary;
		if (of === undefined || declared === undefined) return 0;
		const version = declared.version;
		const migrated = (old: unknown, from: number) => {
			const next = declared.migrate!(old, from);
			const reason = checkValue(declared.schema, next);
			if (reason === undefined) return { summary: next, summaryVersion: version };
			reportError(
				`things: a ${kind} summary migrated from version ${from} is no summary of version ${version}`,
				reason,
				ctx,
			);
			return { summary: null, summaryVersion: 0 };
		};
		let moved = 0;
		if (of.of === "thing") {
			const below = query(Things).where((r) =>
				and(eq(r.kind, kind), gt(r.summaryVersion, 0), lt(r.summaryVersion, version)),
			);
			for (const row of (await tx.page(this.#t.things, below, MIGRATION_BATCH)).items) {
				tx.update(this.#t.things, { thing: row.thing }, migrated(row.summary, row.summaryVersion));
				moved++;
			}
		} else {
			const below = query(Workspaces).where((r) =>
				and(eq(r.kind, kind), gt(r.summaryVersion, 0), lt(r.summaryVersion, version)),
			);
			for (const row of (await tx.page(this.#t.workspaces, below, MIGRATION_BATCH)).items) {
				tx.update(this.#t.workspaces, { workspace: row.workspace }, migrated(row.summary, row.summaryVersion));
				moved++;
			}
		}
		return moved;
	}
}

/** `summary` as kind `kind` declares it (`declared`), checked: the trust boundary of every summary written. */
function checkedSummary(kind: string, declared: SummaryDeclaration | undefined, summary: unknown): unknown {
	if (declared === undefined) throw invalid("args", `things: ${kind} declares no summary`);
	const reason = checkValue(declared.schema, summary);
	if (reason !== undefined) throw invalid("args", `things: a ${kind} summary: ${reason}`);
	if (JSON.stringify(summary).length > SUMMARY_MAX_BYTES) {
		throw invalid("args", `things: a ${kind} summary is longer than ${SUMMARY_MAX_BYTES} bytes`);
	}
	return summary;
}
