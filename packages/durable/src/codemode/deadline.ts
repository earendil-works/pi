/**
 * The deadline of a parked script (`timeout_ms`): a task the code mode call owns that sleeps until the script's
 * original absolute deadline, so a script waiting on parked nested calls still ends at its deadline.
 *
 * Problem: a park is a sleep or a wait, not both. A script that waits on a call a person must approve parks with a
 * wait on that call's task; without a timer beside it, a script with `timeout_ms: 60000` would wait a day for the
 * answer and only then notice that its deadline passed.
 *
 * Solution: the first park of a timed script creates this task under the key `deadline` and adds it to the wait's
 * `on` (policy `any`). It ends at the deadline, which wakes the call, and the call ends with its timeout before it
 * starts a VM. Every commit that writes the call's outcome disarms it with a private signal, so a finished call never
 * waits for the timer (the task is owned work: its owner holds `completing` until it ends). An abort reaches it by the
 * owner's cascade. Created once with the start data's deadline, so parking again never extends a timeout.
 */
import { nul } from "@earendil-works/pi-schema";
import { defineSignal } from "../signals.ts";
import { defineTask } from "../tasks.ts";
import type { TaskId, Tx } from "../types.ts";

/** The key a code mode call creates its deadline task under, beside its nested calls' `c<id>` keys. */
export const DEADLINE_KEY = "deadline";

/** Ends the deadline task before its time: the call has its outcome. Private to code mode. */
const Disarm = defineSignal({ name: "pi.codemode.deadline-disarm", version: 1, schema: nul() });

type DeadlineCheckpoint = { phase: "arm" } | { phase: "end" };

/** `fired`: the deadline came; otherwise the call disarmed it. */
type DeadlineResult = { fired: boolean };

/** The deadline task: sleeps until `until` or the disarm signal, whichever comes first, then completes. */
export const CodemodeDeadlineTask = defineTask<{ until: number }, DeadlineCheckpoint, DeadlineResult>({
	name: "pi.codemode.deadline",
	version: 1,
	initial: () => ({ phase: "arm" }),
	phases: {
		// An early disarm, delivered before this sleep, wakes it at once.
		arm: (task, runtime, context) =>
			runtime.commit(
				() => ({
					status: "sleeping",
					until: task.input.until,
					signals: [Disarm.key("disarm")],
					checkpoint: { phase: "end" },
				}),
				context,
			),
		end: (task, runtime, context) =>
			runtime.commit(
				() => ({
					status: "terminal",
					outcome: { status: "completed", result: { fired: task.state.wake?.reason !== "signal" } },
				}),
				context,
			),
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/**
 * Disarm `task` in the caller's commit; before the commit's first table write. Idempotent: a second disarm, or one
 * for a task that ended, changes nothing.
 */
export async function disarmDeadline(tx: Tx, task: TaskId): Promise<void> {
	await tx.signal(task, Disarm, "disarm", null);
}
