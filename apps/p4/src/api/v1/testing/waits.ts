// Waits in tests, named (`/v1/testing`'s `within`; `eventually` for p4's own tests, `test/until.ts`). `within(what, ctx)`
// is a context naming a wait: `until(member, done, within("the rename", ctx))` (`until` of `/v1`: after a call on the
// same reference the value is there already). `eventually(probe, done)` polls what no watchable shows (a process's exit,
// a file). No wait has a deadline of its own: a deadline races the machine's speed; the case's timeout is the hang
// guard, and a case that times out prints the waits it began, the last one where it stopped.

import { afterEach, type TestContext } from "node:test";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";

/** The waits the running case began, in order, each with what ends it once the case timed out. */
const begun: { readonly what: () => string; readonly end: AbortController }[] = [];

// Under the test runner (`node --test` runs each file with NODE_TEST_CONTEXT set; a bench importing this file is not
// one): after each case the waits it began are forgotten; a case that timed out prints them, and those still under way end.
if (process.env.NODE_TEST_CONTEXT !== undefined) {
	afterEach((context) => {
		// A hook after each case: its context is the case's, its signal aborted when the case timed out.
		const test = context as TestContext;
		const waits = begun.splice(0);
		if (!test.signal.aborted || waits.length === 0) return;
		for (const { what, end } of waits) end.abort(new Error(`${what()}: the case ended`));
		console.error(
			`${test.name}: the waits it began, the last where it stopped:\n${waits.map(({ what }) => `  ${what()}`).join("\n")}`,
		);
	});
}

/** `context` naming a wait on it (`until` of `/v1`): no deadline; a case that timed out prints it among the waits it began. */
export function within(what: string, context: Context): Context {
	const end = new AbortController();
	begun.push({ what: () => what, end });
	return withAbortSignal(end.signal, context);
}

/**
 * The first result of `probe` that does not throw and passes `done`, tried every 10 ms. For effects in other processes
 * (a worker's exit), which no watchable shows here. No deadline: a case that timed out prints its last result or error among
 * the waits it began.
 */
export async function eventually<T>(probe: () => T | Promise<T>, done: (value: T) => boolean = () => true): Promise<T> {
	let last: unknown = new Error("nothing passed yet");
	const end = new AbortController();
	begun.push({ what: () => `eventually: ${last instanceof Error ? last.message : String(last)}`, end });
	while (!end.signal.aborted) {
		try {
			const value = await probe();
			if (done(value)) return value;
			last = new Error(`${JSON.stringify(value)} did not pass`);
		} catch (error) {
			last = error;
		}
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw last;
}
