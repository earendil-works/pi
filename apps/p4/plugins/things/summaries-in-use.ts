// The summary in use of each kind (target §14, "Row facts, summaries and marks"): a kind's declared summary once the
// store has judged it against the form it recorded for the kind (`SummaryForms`: the version and the schema's
// fingerprint the kind's stored summaries were written in), at every registration and across restarts. The same
// shape built anew (a reloaded plugin's) follows; a higher version follows and is recorded, and the migration
// (`row-facts.ts`) moves the stored summaries to it; a lower version, or the same version with another shape, is
// refused and reported: the one in use before stays, none after a restart (the kind's rows then show no summary and
// take none, until a registration that follows the recorded form). A kind gone, or declaring no summary, has none in
// use from its next judgment on (nothing of its plugin's code kept); its recorded form stays, the stored rows' history.

import { type Context, reportError, type Tx } from "@earendil-works/p4/v1";
import { nextSummaryRefusal, type SummaryDeclaration, type SummaryForm, summaryForm } from "./summary.ts";
import type { Tables } from "./tables.ts";

/** Runs `fn` in one transaction of the store's under `ctx`. */
type Transact = <R>(fn: (tx: Tx) => Promise<R>, ctx: Context) => Promise<R>;

/** The store's summaries in use, by kind: judged one registration change after another. */
export class SummariesInUse {
	readonly #t: Tables;
	readonly #transact: Transact;
	readonly #inUse = new Map<string, SummaryDeclaration>();
	/** The declaration judged last per kind, followed or refused: each is judged once. */
	readonly #judged = new Map<string, SummaryDeclaration>();
	#judging: Promise<void> = Promise.resolve();

	constructor(t: Tables, transact: Transact) {
		this.#t = t;
		this.#transact = transact;
	}

	/** Kind `kind`'s summary in use (`undefined`: none). */
	of(kind: string): SummaryDeclaration | undefined {
		return this.#inUse.get(kind);
	}

	/** Once the judgments asked so far are done: what the summaries' migration waits for. */
	settled(): Promise<void> {
		return this.#judging;
	}

	/**
	 * Once kind `kind`'s summary `summary` (its declaration now) is judged: at once when it was, else judged alone,
	 * after the judgments asked before (a write of the kind's plugin can come before the store's registry handler).
	 */
	async ready(kind: string, summary: SummaryDeclaration, ctx: Context): Promise<void> {
		if (this.#judged.get(kind) !== summary) await this.#queue(() => this.#judgeNow([[kind, summary]], ctx), ctx);
	}

	/**
	 * Judges every kind's summary now (`declared`: each kind that declares one, by kind, read when its turn comes),
	 * after the judgments asked before: a kind no longer in it has none in use; each declaration not judged yet is judged
	 * in one transaction against its kind's recorded form, a followed one recorded and in use once the transaction
	 * committed, a refused one reported.
	 */
	judge(declared: () => Iterable<readonly [string, SummaryDeclaration]>, ctx: Context): Promise<void> {
		return this.#queue(() => {
			const now = new Map(declared());
			for (const kind of [...this.#judged.keys()]) {
				if (now.has(kind)) continue;
				this.#judged.delete(kind);
				this.#inUse.delete(kind);
			}
			return this.#judgeNow(now, ctx);
		}, ctx);
	}

	/** Runs `judgment` after the ones asked before; a store attempt ending meanwhile ends it quietly. */
	#queue(judgment: () => Promise<void>, ctx: Context): Promise<void> {
		this.#judging = this.#judging.then(() =>
			judgment().catch((error) => {
				if (ctx.abortSignal?.aborted !== true)
					reportError("things: judging the kinds' summaries failed", error, ctx);
			}),
		);
		return this.#judging;
	}

	async #judgeNow(declared: Iterable<readonly [string, SummaryDeclaration]>, ctx: Context): Promise<void> {
		const asked = [...declared].filter(([kind, summary]) => this.#judged.get(kind) !== summary);
		if (asked.length === 0) return;
		const judged = await this.#transact(async (tx) => {
			const judged: Judged[] = [];
			for (const [kind, summary] of asked) {
				let form: SummaryForm;
				try {
					form = summaryForm(kind, summary);
				} catch (error) {
					judged.push({ outcome: "refused", kind, summary, error });
					continue;
				}
				const recorded = await tx.get(this.#t.summaryForms, { kind });
				const refusal = nextSummaryRefusal(kind, recorded, form);
				if (refusal !== undefined) {
					judged.push({ outcome: "refused", kind, summary, error: new Error(refusal) });
					continue;
				}
				if (recorded?.version !== form.version || recorded.fingerprint !== form.fingerprint) {
					tx.put(this.#t.summaryForms, { kind, ...form });
				}
				judged.push({ outcome: "followed", kind, summary });
			}
			return judged;
		}, ctx);
		for (const one of judged) {
			this.#judged.set(one.kind, one.summary);
			if (one.outcome === "followed") {
				this.#inUse.set(one.kind, one.summary);
				continue;
			}
			const kept = this.#inUse.has(one.kind) ? "the one before stays" : "it has none";
			reportError(`things: ${one.kind}'s summary is refused; ${kept}`, one.error, ctx);
		}
	}
}

/** One kind's summary judged: followed, or refused and why. */
type Judged =
	| { readonly outcome: "followed"; readonly kind: string; readonly summary: SummaryDeclaration }
	| {
			readonly outcome: "refused";
			readonly kind: string;
			readonly summary: SummaryDeclaration;
			readonly error: unknown;
	  };
