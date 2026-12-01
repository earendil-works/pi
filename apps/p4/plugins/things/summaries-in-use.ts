// The summary in use of each kind (target §14, "Row facts, summaries and marks"): a kind's declared summary once the
// store has judged it against the form it recorded for the kind (`SummaryForms`: the version and the schema's
// fingerprint the kind's stored summaries were written in), at every registration and across restarts. The same
// shape built anew (a reloaded plugin's) follows; a higher version follows and is recorded, and the migration
// (`row-facts.ts`) moves the stored summaries to it; a lower version, or the same version with another shape, is
// refused and reported: the one in use before stays, none after a restart (the kind's rows then show no summary and
// take none, until a registration that follows the recorded form). A kind gone, or declaring no summary, has none in
// use from its next judgment on (nothing of its plugin's code kept); its recorded form stays, the stored rows' history.
//
// Each registry notification is taken at once, per kind: its latest declaration, and whether it was gone (or declared
// none) since it was last judged, so a removal followed by a return is never read as a direct replacement. One
// judgment runs at a time, of every kind whose latest declaration isn't judged yet; a notification meanwhile only marks
// it to run again (nothing kept per notification).

import { type Context, reportError, type Tx } from "@earendil-works/p4/v1";
import { nextSummaryRefusal, type SummaryDeclaration, type SummaryForm, summaryForm } from "./summary.ts";
import type { Tables } from "./tables.ts";

/** Runs `fn` in one transaction of the store's under `ctx`. */
type Transact = <R>(fn: (tx: Tx) => Promise<R>, ctx: Context) => Promise<R>;

/** One kind's summary state: its latest declaration, the one judged last, whether it went since, the one in use. */
type Entry = {
	/** Its declaration now (`undefined`: the kind is gone, or declares none). */
	latest: SummaryDeclaration | undefined;
	/** The declaration judged last, followed or refused. */
	judged: SummaryDeclaration | undefined;
	/** Gone or declaring none since it was last judged: the next judgment starts from none in use. */
	removed: boolean;
	inUse: SummaryDeclaration | undefined;
};

/** The store's summaries in use, by kind (see the file's head). */
export class SummariesInUse {
	readonly #t: Tables;
	readonly #transact: Transact;
	readonly #entries = new Map<string, Entry>();
	/** The judgment running (`undefined`: none), and whether a notification came since it began. */
	#running: Promise<void> | undefined;
	#again = false;
	/** What the judgments run under: the store's live context. */
	#context: Context | undefined;

	constructor(t: Tables, transact: Transact) {
		this.#t = t;
		this.#transact = transact;
	}

	/** Kind `kind`'s summary in use (`undefined`: none). */
	of(kind: string): SummaryDeclaration | undefined {
		return this.#entries.get(kind)?.inUse;
	}

	/** Once no judgment is due: what the summaries' migration waits for. */
	async settled(): Promise<void> {
		while (this.#running !== undefined) await this.#running;
	}

	/**
	 * A registry notification: `declared` is every kind's summary now (each kind that declares one), taken at once; a
	 * kind left out is gone or declares none. A judgment runs (or runs again) under `ctx`.
	 */
	notify(declared: Iterable<readonly [string, SummaryDeclaration]>, ctx: Context): void {
		const now = new Map(declared);
		for (const [kind, entry] of this.#entries) {
			if (now.has(kind) || entry.latest === undefined) continue;
			entry.latest = undefined;
			entry.removed = true;
		}
		for (const [kind, summary] of now) this.#see(kind, summary);
		this.#run(ctx);
	}

	/**
	 * Once kind `kind`'s summary `summary` (its declaration now) is judged: at once when it was, else after the judgment
	 * that takes it (a write of the kind's plugin can come before the store's registry handler).
	 */
	async ready(kind: string, summary: SummaryDeclaration, ctx: Context): Promise<void> {
		const entry = this.#entries.get(kind);
		if (entry !== undefined && entry.judged === summary && entry.latest === summary && !entry.removed) return;
		this.#see(kind, summary);
		this.#run(ctx);
		await this.settled();
	}

	/** Kind `kind` declares `summary` now. */
	#see(kind: string, summary: SummaryDeclaration): void {
		const entry = this.#entries.get(kind);
		if (entry === undefined)
			this.#entries.set(kind, { latest: summary, judged: undefined, removed: false, inUse: undefined });
		else entry.latest = summary;
	}

	/** Runs a judgment now, or once more after the one running; a store attempt ending meanwhile ends it quietly. */
	#run(ctx: Context): void {
		this.#context = ctx;
		if (this.#running !== undefined) {
			this.#again = true;
			return;
		}
		this.#running = (async () => {
			do {
				this.#again = false;
				const context = this.#context!;
				try {
					await this.#judge(context);
				} catch (error) {
					if (context.abortSignal?.aborted !== true)
						reportError("things: judging the kinds' summaries failed", error, context);
					return;
				}
			} while (this.#again);
		})().finally(() => {
			this.#running = undefined;
		});
	}

	/**
	 * One judgment: a kind gone or declaring none since it was last judged has none in use first (one gone for good is
	 * forgotten); each latest declaration not judged yet is judged in one transaction against its kind's recorded form,
	 * a followed one recorded and in use once the transaction committed, a refused one reported.
	 */
	async #judge(ctx: Context): Promise<void> {
		const asked: [string, SummaryDeclaration][] = [];
		for (const [kind, entry] of this.#entries) {
			if (entry.removed) {
				entry.removed = false;
				entry.judged = undefined;
				entry.inUse = undefined;
			}
			if (entry.latest === undefined) this.#entries.delete(kind);
			else if (entry.judged !== entry.latest) asked.push([kind, entry.latest]);
		}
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
			// Entries go only at a judgment's start: a notification during the transaction marked its entry for the next.
			const entry = this.#entries.get(one.kind)!;
			entry.judged = one.summary;
			if (one.outcome === "followed") {
				entry.inUse = one.summary;
				continue;
			}
			const kept = entry.inUse === undefined ? "it has none" : "the one before stays";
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
