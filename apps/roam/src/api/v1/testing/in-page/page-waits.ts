// Testing Library's waits in a component test's page (`waitFor`, which `findBy…` use): without a deadline of their own,
// the case's limit is the guard; each named where it was begun, with what it found last for a case that hangs; failing at
// once when a view crashed.

import { configure } from "@testing-library/dom";
import { crashed, saidBy, waited } from "./page-tests.ts";

/** Longest a timer waits (2^31 - 1 ms). */
const LONGEST = 2_147_483_647;

/** Sets Testing Library's waits up so, from now on. */
export function setWaitsUp(): void {
	configure({
		asyncUtilTimeout: LONGEST,
		asyncWrapper: <T>(run: () => Promise<T>) => {
			let wait: Started<T> | undefined;
			const last = async (): Promise<string> => {
				wait?.end();
				return (await wait?.result.then(() => "what it waited for came as the case ended", saidBy)) ?? "";
			};
			return waited(
				"a wait",
				() => {
					wait = started(run);
					return Promise.race([wait.result, crashed]).finally(() => wait?.end());
				},
				last,
			);
		},
	});
}

type Started<T> = { readonly result: Promise<T>; end(): void };

/**
 * `run` started, and how to end it: a wait starts its deadline's timer first, synchronously, and rejects with what it
 * found last when that fires; Testing Library has no other way to stop one. Anything else it wraps ends by itself.
 */
function started<T>(run: () => Promise<T>): Started<T> {
	const { setTimeout: start } = window;
	let deadline: (() => void) | undefined;
	Object.assign(window, {
		setTimeout: (callback: () => void, delay?: number, ...args: unknown[]) => {
			if (delay === LONGEST) {
				deadline = callback;
				// The wait's own next: it checks at once, which runs the test's code.
				Object.assign(window, { setTimeout: start });
			}
			return start(callback, delay, ...args);
		},
	});
	let result: Promise<T>;
	try {
		result = run();
	} finally {
		Object.assign(window, { setTimeout: start });
	}
	let settled = false;
	const done = () => {
		settled = true;
	};
	result.then(done, done);
	return {
		result,
		end: () => {
			if (!settled) deadline?.();
		},
	};
}
