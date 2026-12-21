// A World clock a test moves by hand (`expiries.ts`'s `WorldClock`): `now` is what the test set, and `advance` moves it
// forward and fires every timer due by then, in the order they are due (one armed while firing included).

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { WorldClock } from "../../src/things/expiries.ts";

/** One armed timer: when it is due, and what it calls. */
type Timer = { readonly at: number; readonly callback: () => void };

/** A clock a test moves (see the file's head). */
export class FakeClock implements WorldClock {
	#now: number;
	readonly #timers = new Set<Timer>();

	constructor(now: number) {
		this.#now = now;
	}

	readonly now = (): EpochMs => ids.epochMs(this.#now);

	readonly setTimer = (callback: () => void, delayMs: number): (() => void) => {
		const timer: Timer = { at: this.#now + delayMs, callback };
		this.#timers.add(timer);
		return () => this.#timers.delete(timer);
	};

	/** How many timers are armed. */
	get armed(): number {
		return this.#timers.size;
	}

	/** Moves now `ms` forward, firing every timer due by then, earliest first. */
	advance(ms: number): void {
		const until = this.#now + ms;
		for (;;) {
			let next: Timer | undefined;
			for (const timer of this.#timers)
				if (timer.at <= until && (next === undefined || timer.at < next.at)) next = timer;
			if (next === undefined) break;
			this.#timers.delete(next);
			this.#now = Math.max(this.#now, next.at);
			next.callback();
		}
		this.#now = until;
	}
}
