// The summary in use of each kind (target §14, "Row facts, summaries and marks"), and the summaries lists read. A
// kind's declared summary is judged against the form recorded for the kind (`things.summary-forms`: the version and
// the schema's fingerprint its stored summaries were written in, a cached table), synchronously, when its registry
// tells it (the store's handlers) or when a fact write of the kind comes first (`setFacts`): no record or the same form
// follows; a higher version follows and is recorded by one ordinary commit, queued before any write that comes after
// the judgment; a lower version, or the same version with another shape, is refused and reported, and the one in use
// before stays (none after a restart: the kind's rows show no summary and take none until a registration that follows
// the recorded form). A kind gone, or declaring no summary, has none in use; its recorded form stays, the stored rows'
// history. A fact write's own check (`row-facts.ts`) asks that the declaration it was staged for is still in use and
// its form recorded, at the write's turn.
//
// Stored summaries are never migrated by a job: a row keeps the summary and the version it was written at, and
// `summaryOf` reads it in the shape in use, the kind's `migrate` applied once per record and declaration (a changed
// row is a new record, a new declaration another memo; both let go with them). A row is stored in the shape in use when
// its summary is next written.

import { type CachedRead, type Context, reportError } from "@earendil-works/p4/v1";
import { migrationOf } from "./row-facts.ts";
import { nextSummaryRefusal, type SummaryDeclaration, type SummaryForm, summaryForm } from "./summary.ts";

/** A kind's summary in use: its declaration and that declaration's form. */
export type InUse = { readonly declaration: SummaryDeclaration; readonly form: SummaryForm };

/**
 * A row as summaries are read from it: its kind, its stored summary (JSON, `null`: none) and that summary's version.
 */
export type Summarized = { readonly kind: string; readonly summary: unknown; readonly summaryVersion: number };

/** A summary as lists read it. */
export type Summary = Readonly<Record<string, unknown>>;

/** What the World's views read of the summaries: each kind's declaration in use, and a row's summary in its shape. */
export type SummaryReads = {
	of(kind: string): SummaryDeclaration | undefined;
	summaryOf(row: Summarized, context: Context): Summary | null;
};

/** A recorded form, as the cache holds it. */
type FormRow = { readonly kind: string; readonly version: number; readonly fingerprint: string };

/** Records `form` as kind `kind`'s (one commit of the store's). */
type RecordForm = (kind: string, form: SummaryForm, ctx: Context) => Promise<unknown>;

/** The store's summaries in use (see the file's head). */
export class Summaries implements SummaryReads {
	readonly #forms: CachedRead<FormRow, { readonly kind: string }>;
	readonly #store: RecordForm;
	readonly #inUse = new Map<string, InUse>();
	/**
	 * The form this store attempt last followed per kind (kept when the kind goes: one entry per kind judged): what a
	 * declaration is judged against before the cache's row, which may not hold it yet (its record on its way, or
	 * failed).
	 */
	readonly #followed = new Map<string, SummaryForm>();
	readonly #migrated = new WeakMap<SummaryDeclaration, WeakMap<object, Summary | null>>();

	/** Over the recorded forms `forms` (the cache), recording a followed form through `record`. */
	constructor(forms: CachedRead<FormRow, { readonly kind: string }>, record: RecordForm) {
		this.#forms = forms;
		this.#store = record;
	}

	of(kind: string): SummaryDeclaration | undefined {
		return this.#inUse.get(kind)?.declaration;
	}

	/** Kind `kind`'s summary in use with its form (`undefined`: none). */
	inUse(kind: string): InUse | undefined {
		return this.#inUse.get(kind);
	}

	/**
	 * The registries' kinds now: `declared` is the summary of every registered kind that declares one (a kind left out
	 * is gone or declares none: none in use), each judged. Answers the kinds whose summary in use changed.
	 */
	notify(declared: ReadonlyMap<string, SummaryDeclaration>, ctx: Context): readonly string[] {
		const changed: string[] = [];
		for (const kind of [...this.#inUse.keys()])
			if (!declared.has(kind) && this.#inUse.delete(kind)) changed.push(kind);
		for (const [kind, declaration] of declared) if (this.judge(kind, declaration, ctx)) changed.push(kind);
		return changed;
	}

	/**
	 * Judges kind `kind`'s summary `declaration` now (`undefined`: it declares none) against its recorded form (see the
	 * file's head); a followed form that differs from the recorded one is recorded under `ctx`. Answers whether the
	 * summary in use changed.
	 */
	judge(kind: string, declaration: SummaryDeclaration | undefined, ctx: Context): boolean {
		const used = this.#inUse.get(kind);
		if (declaration === undefined) return this.#inUse.delete(kind);
		if (used?.declaration === declaration) {
			// A registration of the declaration in use: its form recorded, if the cache doesn't hold it (a failed
			// record).
			this.#record(kind, used.form, ctx);
			return false;
		}
		const kept = used === undefined ? "it has none" : "the one before stays";
		let form: SummaryForm;
		try {
			form = summaryForm(kind, declaration);
		} catch (error) {
			reportError(`things: ${kind}'s summary is refused; ${kept}`, error, ctx);
			return false;
		}
		const before = this.#followed.get(kind) ?? this.#forms.get({ kind });
		const refused = nextSummaryRefusal(kind, before, form);
		if (refused !== undefined) {
			reportError(`things: ${kind}'s summary is refused; ${kept}`, new Error(refused), ctx);
			return false;
		}
		this.#inUse.set(kind, { declaration, form });
		this.#followed.set(kind, form);
		this.#record(kind, form, ctx);
		return true;
	}

	/**
	 * Row `row`'s summary in the shape of its kind's summary in use: as stored when written at that version, else its
	 * `migrate` from the version it was written at (memoized per record and declaration); `null` when the kind has none
	 * in use, the row has none, or its migration threw or gave a summary the declaration refuses (reported once per
	 * record). A row of a version above the one in use (the version in use never goes down within a store attempt; a
	 * refused lower one after a restart has none in use) shows none.
	 */
	summaryOf(row: Summarized, context: Context): Summary | null {
		const declared = this.#inUse.get(row.kind)?.declaration;
		if (declared === undefined || row.summaryVersion === 0 || row.summaryVersion > declared.version) return null;
		// Written at the version in use: checked against it when it was written.
		if (row.summaryVersion === declared.version) return row.summary as Summary;
		let memo = this.#migrated.get(declared);
		if (memo === undefined) {
			memo = new WeakMap();
			this.#migrated.set(declared, memo);
		}
		const known = memo.get(row);
		if (known !== undefined) return known;
		const outcome = migrationOf(declared, row.summary, row.summaryVersion);
		const summary = outcome.kind === "migrated" ? (outcome.summary as Summary) : null;
		if (outcome.kind === "none") {
			reportError(
				`things: a ${row.kind} summary of version ${row.summaryVersion} could not be read at version ${declared.version}`,
				outcome.reason,
				context,
			);
		}
		memo.set(row, summary);
		return summary;
	}

	/**
	 * Records `form` as kind `kind`'s when the cache's row differs (one ordinary commit, queued ahead of any write
	 * after the judgment); a failed record is the store's failure, reported, and the next registration records again.
	 */
	#record(kind: string, form: SummaryForm, ctx: Context): void {
		const recorded = this.#forms.get({ kind });
		if (recorded?.version === form.version && recorded.fingerprint === form.fingerprint) return;
		this.#store(kind, form, ctx).catch((error) => {
			reportError(`things: recording ${kind}'s summary form failed`, error, ctx);
		});
	}
}
