// The transcript's text reveal (Max's Text reveal spec, Elanor's `TextReveal`): text arriving while the reader watches
// is written in letter by letter; text there before shows at once. One `Reveals` per shown conversation keeps each
// text's handle by its key, so a row drawn again (scrolled back, the streaming answer committed) goes on where its
// reveal was. The turn is not over for the reader until its last letter shows (the list holds its end).

import { TextReveal, type TextRevealFrom, type TextRevealHandle } from "@earendil-works/elanor-react";
import type { LiveSlices } from "./live-store.ts";
import { answerKey, type Row, stepId, thoughtId } from "./rows.ts";

/** How long after it came an entry row drawn for the first time still arrives (`entering`). */
const ENTERING_MS = 1000;

/** A text's reveal: its handle, and where it starts when no Root showed it yet. */
export type Reveal = { readonly handle: TextRevealHandle; readonly from: TextRevealFrom };

/** The reveals of one shown conversation's texts (see the file's head). */
export class Reveals {
	/** A handle whose text shows whole: what a row without a reveal of its own reads. */
	readonly whole: TextRevealHandle = TextReveal.createHandle({ revealed: true });
	/** The texts there as the transcript opened (`openedTexts`). */
	readonly #there: ReadonlySet<string>;
	readonly #reveals = new Map<string, Reveal>();
	/** The texts being written on screen, by key. */
	readonly #writing = new Set<string>();
	readonly #listeners = new Set<() => void>();
	/** The last committed row `arrived` saw. */
	#last: string | undefined;
	/** Entry rows added at the end while the transcript showed, by key: when they came. */
	readonly #entered = new Map<string, number>();

	/** The reveals of a conversation whose texts `there` were there as it opened. */
	constructor(there: ReadonlySet<string>) {
		this.#there = there;
	}

	/**
	 * Text `key`'s reveal, made at its first ask: from its start, or, for a text there as the transcript opened, from
	 * what shows when its first Root mounts.
	 */
	of(key: string): Reveal {
		let reveal = this.#reveals.get(key);
		if (reveal === undefined) {
			reveal = { handle: TextReveal.createHandle(), from: this.#there.has(key) ? "now" : "start" };
			this.#reveals.set(key, reveal);
		}
		return reveal;
	}

	/** Text `key`'s reveal if it has one: a committed answer is written in only when it came while the transcript showed. */
	kept(key: string): Reveal | undefined {
		return this.#reveals.get(key);
	}

	/**
	 * The committed rows as the transcript has them now: an answer added at their end since the last call is written in,
	 * also one that came whole (a short answer in one update). Rows loaded above add nothing; when the last row seen is
	 * gone, nothing is taken as new.
	 */
	arrived(rows: readonly Row[]): void {
		const last = this.#last;
		this.#last = rows.at(-1)?.key;
		if (last === undefined || last === this.#last) return;
		let from = rows.length - 1;
		while (from >= 0 && rows[from]!.key !== last) from--;
		if (from < 0) return;
		for (const row of rows.slice(from + 1)) {
			if (row.kind === "answer") this.of(row.key);
			else if (row.kind === "entry") this.#entered.set(row.key, performance.now());
		}
	}

	/** Whether entry row `key` came at the end just now, so it arrives in view rather than appears (`useEntryMotion`). */
	entering(key: string): boolean {
		const at = this.#entered.get(key);
		if (at === undefined) return false;
		// Drawn later (scrolled to, drawn again) it is just there.
		if (performance.now() - at > ENTERING_MS) this.#entered.delete(key);
		return performance.now() - at <= ENTERING_MS;
	}

	/** Text `key` on screen is being written, or no longer (`writing`). */
	writing(key: string, writing: boolean): void {
		if (this.#writing.has(key) === writing) return;
		if (writing) this.#writing.add(key);
		else this.#writing.delete(key);
		for (const listener of this.#listeners) listener();
	}

	/** Follows whether a text on screen is being written. */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** Whether a text on screen is still being written. */
	readonly anyWriting = (): boolean => this.#writing.size > 0;
}

/**
 * The texts there as the transcript opens on committed `rows` and the streaming `answer`: the answer's words and
 * thought, and the thoughts of the last run (the one the agent may still work on).
 */
export function openedTexts(rows: readonly Row[], answer: LiveSlices["answer"]): ReadonlySet<string> {
	const there = new Set<string>();
	if (answer !== undefined) {
		there.add(answerKey(answer));
		there.add(thoughtId(answer.timestamp));
	}
	const last = rows.at(-1);
	if (last?.kind === "activity") for (const step of last.steps) if (step.kind === "thought") there.add(stepId(step));
	return there;
}
