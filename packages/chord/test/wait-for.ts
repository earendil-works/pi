// A wait for an assertion to pass, with no deadline of its own (vitest's `vi.waitFor` gives up after 1 s by default,
// which races a loaded machine's speed): the case's timeout is the hang guard, and a case that fails names the wait
// with the assertion's last error (`pending.ts`).

import { setTimeout as sleep } from "node:timers/promises";
import { pendingWait } from "./pending.ts";

/**
 * Runs `check` every 20 ms until it returns without throwing; its value. Its pause is node:timers' own, which a case's
 * fake timers (`vi.useFakeTimers`, on the global functions) leave running.
 */
export async function waitFor<T>(check: () => T | Promise<T>): Promise<T> {
	let last: unknown = "not run yet";
	const done = pendingWait(() => `waitFor: ${last instanceof Error ? last.message : String(last)}`);
	try {
		for (;;) {
			try {
				return await check();
			} catch (error) {
				last = error;
			}
			await sleep(20);
		}
	} finally {
		done();
	}
}
