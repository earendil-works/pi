// Testing Library's waits on page stand-ins, named as `within` names a wait, so a case that times out prints the waits
// it still waits for, the last where it stopped. A wait keeps its stack as text (holding no frame's objects); its call
// site is read only then. No deadline (testing.md rule 3): the case's timeout is the guard. A wait fails at once once
// React reported an error on a page its case uses (`page-errors.ts`: a view that crashed draws nothing the wait could
// find, so it would only wait out the case's timeout), unless the page expects errors. And it ends with its case, however the case ended: Testing Library has no way to stop a
// wait, so its own deadline's timer, which it starts first and synchronously, is fired then (`started`); a wait left
// polling the shared document would answer the next case's page and run the ended case's body on there.

import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { configure } from "@testing-library/dom";
import { pending } from "../waits.ts";
import { casePages, firstLine, type PageErrors } from "./page-errors.ts";

/** Longest a timer waits (2^31 - 1 ms): no wait of Testing Library's ends by its own deadline before its case does. */
const LONGEST = 2_147_483_647;

/** Names every Testing Library wait from now on and gives it no deadline of its own (the register calls it once). */
export function nameWaits(): void {
	configure({
		asyncUtilTimeout: LONGEST,
		asyncWrapper: (run) => {
			// The wait's caller is on the stack now: Testing Library calls this synchronously from `waitFor`.
			const stack = new Error().stack ?? "";
			const where = () => callSite(stack);
			const wait = pending(where);
			return waited(run, wait.signal, casePages(), where).finally(() => wait.settle());
		},
	});
}

/**
 * What Testing Library's `run` answers, or a failure as soon as `ended` aborts (the case ended) or React reported an
 * error on one of `pages` (before the wait too), Testing Library's own wait ended then (`started`).
 */
function waited<T>(
	run: () => Promise<T>,
	ended: AbortSignal,
	pages: readonly PageErrors[],
	where: () => string,
): Promise<T> {
	const before = ended.aborted ? ended.reason : pageFailure(pages, where);
	if (before !== undefined) return Promise.reject(before);
	return new Promise<T>((resolve, reject) => {
		const wait = started(run);
		const stops: (() => void)[] = [];
		const stop = () => {
			for (const each of stops.splice(0)) each();
		};
		const fail = (error: unknown) => {
			stop();
			wait.end();
			reject(error);
		};
		wait.result.then(
			(value) => {
				stop();
				resolve(value);
			},
			(error: unknown) => {
				stop();
				reject(error);
			},
		);
		const onEnded = () => fail(ended.reason);
		ended.addEventListener("abort", onEnded, { once: true });
		stops.push(() => ended.removeEventListener("abort", onEnded));
		for (const page of pages) stops.push(page.listen(() => fail(pageFailure(pages, where))));
		// An error reported while the wait started (its first check ran the test's callback).
		const now = pageFailure(pages, where);
		if (now !== undefined) fail(now);
	});
}

/** The failure of a wait (`where`) whose case's `pages` crashed: React's first error, by its first line; else none. */
function pageFailure(pages: readonly PageErrors[], where: () => string): Error | undefined {
	const errors = pages.flatMap(({ crashes }) => crashes);
	const [first] = errors;
	if (first === undefined) return undefined;
	const more = errors.length === 1 ? "" : ` (and ${errors.length - 1} more)`;
	return new Error(
		`pageStandIns: a view crashed (React reported an error), so the wait fails at once: ${firstLine(first)}${more}\n  ${where()}`,
		{ cause: first },
	);
}

/**
 * `run` started, and how to end it: a Testing Library wait (`waitFor`, which `findBy…` use) starts its deadline's timer
 * first and its polling interval after it, synchronously, and ends when the timer fires; so the first timer set while it
 * starts is fired now, when an interval was set too. Anything else (user-event's calls) ends by itself: no end.
 */
function started<T>(run: () => Promise<T>): { readonly result: Promise<T>; end(): void } {
	const timers = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval };
	let deadline: { readonly handle: ReturnType<typeof setTimeout>; readonly fire: () => void } | undefined;
	let polls = false;
	globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
		const handle = timers.setTimeout(callback, delay, ...args);
		deadline ??= { handle, fire: () => callback(...args) };
		return handle;
	}) as unknown as typeof setTimeout;
	globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => {
		polls = true;
		return timers.setInterval(...args);
	}) as unknown as typeof setInterval;
	let result: Promise<T>;
	try {
		result = run();
	} finally {
		Object.assign(globalThis, timers);
	}
	let settled = false;
	const done = () => {
		settled = true;
	};
	result.then(done, done);
	return {
		result,
		end: () => {
			if (settled || !polls || deadline === undefined) return;
			settled = true;
			clearTimeout(deadline.handle);
			// Testing Library's timeout: it stops its interval and its observer and rejects, which `waited` answered already.
			deadline.fire();
		},
	};
}

/**
 * The frames of `stack` in the test's own files (none of a package's, nor the stand-ins'), the innermost first, at most
 * three: `at <file>:<line>: <source>`, each caller after it (a helper of the file, then its case's line).
 */
function callSite(stack: string): string {
	const own: string[] = [];
	for (const line of stack.split("\n").slice(1)) {
		// A file's frame (`at f (file:///…:12:5)`, `at file:///…:12:5`, or an absolute path); Node's own (`node:…`) not.
		const frame = /(?:\(|at )((?:file:\/\/)?\/[^()]+?):(\d+):\d+\)?$/.exec(line.trim());
		if (frame === null) continue;
		const path = frame[1]!.startsWith("file:") ? fileURLToPath(frame[1]!) : frame[1]!;
		if (path.includes("/node_modules/") || path.includes("/src/api/v1/testing/")) continue;
		const number = Number(frame[2]);
		own.push(`${relative(process.cwd(), path)}:${number}: ${sourceLine(path, number)}`);
		if (own.length === 3) break;
	}
	return own.length === 0 ? "a wait (its caller not found on the stack)" : `at ${own.join("\n    from ")}`;
}

/**
 * The source at line `number` of `path`: that line, and the lines after it while its brackets stay open (a call the
 * formatter wrapped: `await waitFor(() =>` and its assertion), at most five, joined and cut at 200 characters (`""`
 * when the file can't be read).
 */
function sourceLine(path: string, number: number): string {
	let lines: string[];
	try {
		lines = readFileSync(path, "utf8").split("\n");
	} catch {
		// A frame's file that no longer reads (a test's own temporary module): the place alone.
		return "";
	}
	const taken: string[] = [];
	let open = 0;
	for (const line of lines.slice(number - 1, number + 4)) {
		taken.push(line.trim());
		for (const char of line)
			open +=
				char === "(" || char === "[" || char === "{" ? 1 : char === ")" || char === "]" || char === "}" ? -1 : 0;
		if (open <= 0) break;
	}
	return taken.join(" ").slice(0, 200);
}
