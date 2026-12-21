// Waits in tests, named (`/v1/testing`'s `within`; `eventually` for Pi Roam's own tests).
// No wait has a deadline of its own: a deadline races the machine's speed. The case's timeout is the hang guard, and a
// case that times out prints the waits it began, the last one where it stopped.

import { afterEach, beforeEach, type TestContext } from "node:test";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import { CaseWaits, isTestFile } from "./case-waits.ts";

/**
 * A wait a case began: what names it, and what ends it once the case timed out; `withCase`, one that ends at any end of
 * its case (Testing Library's on page stand-ins: one still under way would poll the next case's page).
 */
type Begun = { readonly what: () => string; readonly end: AbortController; readonly withCase?: boolean };

/**
 * The waits each running case began, in order: `within`'s and `eventually`'s alike, settled or not; Testing Library's
 * on page stand-ins only while pending (`testing/page/waits.ts`: one that answered or failed leaves).
 */
const begun = new CaseWaits<Begun>();

// A case that timed out prints the waits its body began (its own, `case-waits.ts`), and those still under way end; at any
// other end only the waits that end with their case (`pending`'s) do.
// A case's signal aborts when it ended: a timeout's before the case's afterEach hooks, any other end after them, so the
// print happens at the abort when this file's afterEach, which forgets the case's waits, has not run yet. It runs after a
// suite's own afterEach, and one that fails skips it: a case that passed and whose teardown failed prints its waits too.
if (isTestFile()) {
	beforeEach((context) => {
		// A hook before each case: its context is the case's.
		const test = context as TestContext;
		begun.start(test);
		test.signal.addEventListener(
			"abort",
			() => {
				const waits = begun.end(test);
				if (waits.length === 0) return;
				for (const { what, end } of waits) end.abort(new Error(`${what()}: the case ended`));
				console.error(
					`${test.name}: the waits it began, the last where it stopped:\n${waits.map(({ what }) => `  ${what()}`).join("\n")}`,
				);
			},
			{ once: true },
		);
	});
	afterEach((context) => {
		for (const { what, end, withCase } of begun.end(context as TestContext))
			if (withCase === true) end.abort(new Error(`${what()}: the case ended`));
	});
}

/** `context` naming a wait on it (`until` of `/v1`): no deadline; a case that timed out prints it among the waits it began. */
export function within(what: string, context: Context): Context {
	return withAbortSignal(
		begin(() => what),
		context,
	);
}

/**
 * Keeps a wait the running case begins, named by `what` (read when printed): a case that timed out prints it among the
 * waits it began, and the answered signal aborts then. Outside a case's body the wait is not kept.
 */
export function begin(what: () => string): AbortSignal {
	const end = new AbortController();
	begun.current()?.add({ what, end });
	return end.signal;
}

/**
 * Keeps a wait the running case begins, as `begin` does, until `settle` forgets it (a wait that answered, kept no
 * longer: a case that times out prints only what it still waits for). Its signal aborts at any end of the case, and at
 * once for a wait begun by a case that ended already (its body going on after its timeout): none goes on into the next
 * case.
 */
export function pending(what: () => string): { readonly signal: AbortSignal; settle(): void } {
	const end = new AbortController();
	if (begun.ended()) end.abort(new Error(`${what()}: begun after its case ended`));
	const waits = begun.current();
	const wait = { what, end, withCase: true };
	waits?.add(wait);
	return { signal: end.signal, settle: () => void waits?.delete(wait) };
}

/** The current case's key (its waits), to note something once per case; `undefined` outside a case's body. */
export function currentCase(): object | undefined {
	return begun.current();
}

/**
 * The first result of `probe` that does not throw and passes `done`, tried every 10 ms. For effects in other processes
 * (a worker's exit), which no watchable shows here. No deadline: a case that timed out prints its last result or error among
 * the waits it began.
 */
export async function eventually<T>(probe: () => T | Promise<T>, done: (value: T) => boolean = () => true): Promise<T> {
	let last: unknown = new Error("nothing passed yet");
	const end = new AbortController();
	begun.current()?.add({ what: () => `eventually: ${last instanceof Error ? last.message : String(last)}`, end });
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
