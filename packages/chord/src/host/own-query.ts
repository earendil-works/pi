// The owner's own live queries (`self.query`, slice 11): the window over its own table that an attempt declares. An
// object without followed members loads each in its activation's load phase and keeps it running for the attempt's
// life; one with followed members (ERNDL-1242, design §11 "Followed members and demand") loads it at its reader step
// only when something follows it then, and from then on it reads only while something does, as a named reader does.

import type { Context } from "../context/index.ts";
import type { Demand } from "../state/internal.ts";
import type { LiveQuery } from "../store/live-query.ts";
import type { LiveTarget } from "../store/shared-read.ts";

/** One own live query of an attempt: its source and what it reads. */
export class OwnLiveQuery implements Demand {
	readonly live: LiveQuery;
	readonly #target: LiveTarget;
	/** Its attempt's context once armed: the reads it resumes run under it. */
	#context: Context | undefined;
	/** Whether its read is open (loaded, or resumed since its last pause). */
	#reading = false;

	constructor(live: LiveQuery, target: LiveTarget) {
		this.live = live;
		this.#target = target;
	}

	/** Its first run, before its object goes live: a failure throws and fails the activation, which reports it. */
	async load(context: Context): Promise<void> {
		this.#reading = true;
		await this.live.load(this.#target, context);
	}

	/** From now on (under its attempt's `context`) it reads only while something follows it, starting now if something does. */
	arm(context: Context): void {
		this.#context = context;
		this.live.arm(this);
	}

	/** Something follows it: it reads its window again (one run, one frame; a failure is its member's). */
	resume(): void {
		if (this.#reading) return;
		this.#reading = true;
		void this.live.read(this.#target, this.#context!);
	}

	/** Nothing follows it any more: its read leaves the store's index and its rows go. */
	pause(): void {
		if (!this.#reading) return;
		this.#reading = false;
		this.live.pause();
	}

	/** Its attempt ended: no commit runs its read again, its reads throw `error`. */
	detach(error: Error): void {
		this.live.detach(error);
	}
}
