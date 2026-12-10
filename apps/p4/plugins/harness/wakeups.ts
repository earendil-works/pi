// When the session needs its process (Durable §5.6): Durable tells the harness (`onWake`) whether some task can run or
// runs and the earliest sleep's deadline; the harness, not Durable, then wakes due sleeps while the worker lives (a
// timer that resumes Durable at the deadline), and publishes each change of the deadline (`Deadline`): the worker stays
// up while one is armed (`WorkerBusy`), and the reporter hands it to the server for its start pass.

import { epochOf, type Writable } from "@earendil-works/p4/v1";
import type { Wake } from "@earendil-works/p4/v1/worker";
import type { Deadline } from "./contract.worker.ts";

/** setTimeout's longest delay; a later deadline is armed again when this one fires. */
const LONGEST_MS = 2 ** 31 - 1;

/** The session's wakeups: Durable's last `wake()`, and the timer for its deadline once work resumed. */
export class Wakeups {
	readonly #active: Writable<boolean>;
	readonly #deadline: Writable<Deadline>;
	readonly #resume: () => void;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#resumed = false;

	/** Wakeups publishing to `active` and `deadline`, calling `resume` (Durable's) when a deadline comes. */
	constructor(active: Writable<boolean>, deadline: Writable<Deadline>, resume: () => void) {
		this.#active = active;
		this.#deadline = deadline;
		this.#resume = resume;
	}

	/** Durable's `onWake`: publishes it (a changed deadline as a new publication) and arms the deadline's timer. */
	woken = (wake: Wake): void => {
		this.#active.set(wake.active);
		// Durable's deadline, milliseconds since the epoch.
		const wakeAt = wake.at === undefined ? undefined : epochOf(wake.at);
		if (wakeAt === this.#deadline.value.wakeAt) return;
		this.#deadline.set({ wakeAt });
		this.#arm();
	};

	/** Work resumed (the harness's first `resume`): deadlines are armed from now on. */
	resumed(): void {
		this.#resumed = true;
		this.#resume();
		this.#arm();
	}

	/** Disarms the timer (the harness closes). */
	close(): void {
		this.#resumed = false;
		clearTimeout(this.#timer);
	}

	/**
	 * Arms the timer for the current deadline. At it, Durable resumes (making the sleep runnable) and reports its next
	 * deadline through `onWake`; a timer that fired before the deadline (a delay longer than setTimeout takes) arms again.
	 */
	#arm(): void {
		clearTimeout(this.#timer);
		const { wakeAt: at } = this.#deadline.value;
		if (!this.#resumed || at === undefined) return;
		this.#timer = setTimeout(
			() => {
				if (Date.now() < at) this.#arm();
				else this.#resume();
			},
			Math.min(LONGEST_MS, Math.max(0, at - Date.now())),
		);
		// The worker stays up for an armed sleep through `WorkerBusy`, not through this timer.
		this.#timer.unref();
	}
}
