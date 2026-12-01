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
// none) since it was last judged, so a removal followed by a return is never read as a direct replacement; a kind
// never judged that goes is forgotten at once. One judgment runs at a time, of every kind whose latest declaration
// isn't judged yet, each kind in a transaction of its own (one kind's failure, a storage error, holds no other back);
// a notification meanwhile only marks it to run again (nothing kept per notification). A pass in which a kind's
// judgment failed is run again after the store's backoff (1 s doubling to 60 s); a write of that kind's summary waits
// for its next judgment and is refused (`unavailable`) when that one fails too, never checked against a summary no
// longer declared. Each pass that puts a summary in use tells the store (`judged`: the migration runs).

import { ChordError, type Context, reportError, sleep, type Tx } from "@earendil-works/p4/v1";
import { FIRST_DELAY, LONGEST } from "./jobs.ts";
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
	/** Why the last judgment of `latest` failed (`undefined`: none failed). */
	failed: unknown;
	/** The writes waiting for its next judgment (`ready`): told once it was tried, or the judging stopped. */
	readonly waiting: (() => void)[];
};

/** The store's summaries in use, by kind (see the file's head). */
export class SummariesInUse {
	readonly #t: Tables;
	readonly #transact: Transact;
	readonly #judged: () => void;
	readonly #entries = new Map<string, Entry>();
	/** The judgment running (`undefined`: none), whether a notification came since it began, the kind in its transaction. */
	#running: Promise<void> | undefined;
	#again = false;
	#judging: string | undefined;
	/** What the judgments run under: the store's live context. */
	#context: Context | undefined;

	/** Over tables `t`, judging in transactions `transact`; `judged` is told after each pass that put one in use. */
	constructor(t: Tables, transact: Transact, judged: () => void) {
		this.#t = t;
		this.#transact = transact;
		this.#judged = judged;
	}

	/** Kind `kind`'s summary in use (`undefined`: none). */
	of(kind: string): SummaryDeclaration | undefined {
		return this.#entries.get(kind)?.inUse;
	}

	/** How many kinds it keeps a state for (the registered ones that declare a summary, and those not judged away). */
	get kinds(): number {
		return this.#entries.size;
	}

	/** Once no judgment is due nor retried. */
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
			// Never judged and not in a transaction now: nothing to keep.
			if (entry.judged === undefined && entry.inUse === undefined && this.#judging !== kind) {
				this.#entries.delete(kind);
				continue;
			}
			entry.latest = undefined;
			entry.removed = true;
		}
		for (const [kind, summary] of now) this.#see(kind, summary);
		this.#run(ctx);
	}

	/**
	 * Once kind `kind`'s summary `summary` (its declaration now) is judged: at once when it was, else after the judgment
	 * that takes it (a write of the kind's plugin can come before the store's registry handler). Rejects with the
	 * failure when its judgment failed.
	 */
	async ready(kind: string, summary: SummaryDeclaration, ctx: Context): Promise<void> {
		if (this.#isJudged(kind, summary)) return;
		const entry = this.#see(kind, summary);
		const tried = new Promise<void>((resolve) => entry.waiting.push(resolve));
		this.#run(ctx);
		await tried;
		if (this.#isJudged(kind, summary)) return;
		// Retryable: the next pass may judge it (a storage failure gone, the registry settled).
		throw new ChordError(
			{
				code: "unavailable",
				message: `things: ${kind}'s summary isn't judged: ${String(entry.failed ?? "changed")}`,
			},
			{ cause: entry.failed },
		);
	}

	/** Whether kind `kind`'s latest declaration is `summary`, judged since it last went. */
	#isJudged(kind: string, summary: SummaryDeclaration): boolean {
		const entry = this.#entries.get(kind);
		return entry !== undefined && entry.judged === summary && entry.latest === summary && !entry.removed;
	}

	/** Kind `kind` declares `summary` now: its entry. */
	#see(kind: string, summary: SummaryDeclaration): Entry {
		let entry = this.#entries.get(kind);
		if (entry === undefined) {
			entry = {
				latest: summary,
				judged: undefined,
				removed: false,
				inUse: undefined,
				failed: undefined,
				waiting: [],
			};
			this.#entries.set(kind, entry);
		} else entry.latest = summary;
		return entry;
	}

	/** Runs a judgment now, or once more after the one running. */
	#run(ctx: Context): void {
		this.#context = ctx;
		if (this.#running !== undefined) {
			this.#again = true;
			return;
		}
		this.#running = this.#loop();
	}

	/**
	 * Judges until a pass with no failure saw no notification come; it ends in the turn of that look (no notification
	 * can fall between the look and the end). A pass with a failure runs again after the backoff. A store attempt
	 * ending meanwhile ends it quietly; the writes still waiting are told then.
	 */
	async #loop(): Promise<void> {
		let delay = FIRST_DELAY;
		try {
			for (;;) {
				this.#again = false;
				const context = this.#context!;
				if (context.abortSignal?.aborted === true) return;
				const { failed, followed } = await this.#judge(context);
				if (followed) this.#judged();
				if (failed) {
					await sleep(delay, context);
					delay = Math.min(delay * 2, LONGEST);
					continue;
				}
				delay = FIRST_DELAY;
				if (!this.#again) return;
			}
		} catch (error) {
			// Only an ending attempt throws out of a pass (a sleep or a transaction aborted).
			if (this.#context?.abortSignal?.aborted !== true) throw error;
		} finally {
			this.#running = undefined;
			for (const entry of this.#entries.values()) tell(entry);
		}
	}

	/**
	 * One judgment: a kind gone or declaring none since it was last judged has none in use first (one gone for good is
	 * forgotten); then each kind whose latest declaration isn't judged yet, at its turn, in a transaction of its own
	 * against its recorded form: followed (recorded, in use once committed), refused (reported), or failed (reported, to
	 * be judged again at the next run).
	 */
	async #judge(ctx: Context): Promise<{ readonly failed: boolean; readonly followed: boolean }> {
		let failed = false;
		let followed = false;
		for (const [kind, entry] of this.#entries) {
			if (entry.removed) {
				entry.removed = false;
				entry.judged = undefined;
				entry.inUse = undefined;
			}
			if (entry.latest === undefined) {
				tell(entry);
				this.#entries.delete(kind);
			}
		}
		for (const kind of [...this.#entries.keys()]) {
			const entry = this.#entries.get(kind);
			const summary = entry?.latest;
			if (entry === undefined || summary === undefined || entry.judged === summary) continue;
			this.#judging = kind;
			let judged: Judged;
			try {
				judged = await this.#judgeOne(kind, summary, ctx);
			} catch (error) {
				if (ctx.abortSignal?.aborted === true) throw error;
				entry.failed = error;
				failed = true;
				reportError(`things: judging ${kind}'s summary failed; tried again`, error, ctx);
				continue;
			} finally {
				this.#judging = undefined;
				tell(entry);
			}
			// The entry stays while its transaction runs (see `notify`): a notification meanwhile only marked it.
			entry.judged = summary;
			entry.failed = undefined;
			if (judged.outcome === "followed") {
				entry.inUse = summary;
				followed = true;
				continue;
			}
			const kept = entry.inUse === undefined ? "it has none" : "the one before stays";
			reportError(`things: ${kind}'s summary is refused; ${kept}`, judged.error, ctx);
		}
		return { failed, followed };
	}

	/** Kind `kind`'s summary `summary` against its recorded form, in a transaction of its own (a followed one recorded). */
	async #judgeOne(kind: string, summary: SummaryDeclaration, ctx: Context): Promise<Judged> {
		let form: SummaryForm;
		try {
			form = summaryForm(kind, summary);
		} catch (error) {
			return { outcome: "refused", error };
		}
		return this.#transact(async (tx) => {
			const recorded = await tx.get(this.#t.summaryForms, { kind });
			const refusal = nextSummaryRefusal(kind, recorded, form);
			if (refusal !== undefined) return { outcome: "refused", error: new Error(refusal) };
			if (recorded?.version !== form.version || recorded.fingerprint !== form.fingerprint) {
				tx.put(this.#t.summaryForms, { kind, ...form });
			}
			return { outcome: "followed" };
		}, ctx);
	}
}

/** One kind's summary judged: followed, or refused and why. */
type Judged = { readonly outcome: "followed" } | { readonly outcome: "refused"; readonly error: unknown };

/** Tells the writes waiting on `entry` that its judgment was tried. */
function tell(entry: Entry): void {
	for (const resolve of entry.waiting.splice(0)) resolve();
}
