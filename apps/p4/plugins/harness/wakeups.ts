// When the session needs its process (Durable §5.6): Durable tells the harness (`onWake`) whether some task can run or
// runs and the earliest sleep's deadline; the harness, not Durable, then wakes due sleeps while the worker lives (a
// timer that resumes Durable at the deadline), and publishes each change of the deadline as its own publication
// (`Deadline`), which the reporter hands to the server and acknowledges by that publication: a worker that stops when
// idle hands its next deadline on first, so no sleep is stranded.

import type { Writable } from "@earendil-works/p4/v1";
import type { Deadline, Wake } from "@earendil-works/p4/v1/worker";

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

	/** Durable's `onWake`: publishes it (a changed deadline as a new revision) and arms the deadline's timer. */
	woken = (wake: Wake): void => {
		this.#active.set(wake.active);
		const { revision, at } = this.#deadline.value;
		if (wake.at === at) return;
		this.#deadline.set({ revision: revision + 1, at: wake.at });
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
		const { at } = this.#deadline.value;
		if (!this.#resumed || at === undefined) return;
		this.#timer = setTimeout(
			() => {
				if (Date.now() < at) this.#arm();
				else this.#resume();
			},
			Math.min(LONGEST_MS, Math.max(0, at - Date.now())),
		);
		// An idle worker may stop with a deadline the server acknowledged: its waker starts the next worker then.
		this.#timer.unref();
	}
}
