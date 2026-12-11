// Waiting in tests, named (`within` and `eventually`: `src/api/v1/testing/waits.ts`; plugins' tests take `within` from
// `/v1/testing`). `collected(refs)` collects garbage until weakly held values are gone (a cache's GC test).
// `deadlines(t)` hands a case the deadlines code arms (`AbortSignal.timeout`), each passed when the case says.

import type { TestContext } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

export { eventually, within } from "../src/api/v1/testing/waits.ts";

/** Whether every value `refs` hold weakly is gone once garbage was collected (up to 20 rounds, a turn apart). */
export async function collected(refs: readonly WeakRef<object>[]): Promise<boolean> {
	setFlagsFromString("--expose-gc");
	const gc = runInNewContext("gc") as () => void;
	for (let i = 0; i < 20 && refs.some((ref) => ref.deref() !== undefined); i++) {
		await new Promise((resolve) => setImmediate(resolve));
		gc();
	}
	return refs.every((ref) => ref.deref() === undefined);
}

/** A deadline code armed (`AbortSignal.timeout(ms)`), passed by the case (`pass`): its signal aborts as a timeout's. */
export type Deadline = { readonly ms: number; readonly signal: AbortSignal; pass(): void };

/**
 * The deadlines code arms during case `t` (`AbortSignal.timeout`, mocked for the case), in order: none passes by
 * itself, so a case decides when one does and no deadline races the machine's speed.
 */
export function deadlines(t: TestContext): readonly Deadline[] {
	const armed: Deadline[] = [];
	t.mock.method(AbortSignal, "timeout", (ms: number) => {
		const controller = new AbortController();
		const pass = () => controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
		armed.push({ ms, signal: controller.signal, pass });
		return controller.signal;
	});
	return armed;
}
