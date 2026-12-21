// What a page stand-in reports (its `errors`: the hosts', React's, every `console.error`, the warnings not allowed) and
// what the waits of the cases using the page read of it: a case that times out prints the errors so far, and a
// Testing Library wait of the case fails at once once React reported one (`crashes`: uncaught, or caught by an error
// boundary, a view that crashed: nothing the wait could find gets drawn then), naming it (`waits.ts`); unless the page
// expects them (`expectErrors`). A host's error or a `console.error` (a failed hold the page says why about) fails none.

import { inspect } from "node:util";
import { begin, currentCase } from "../waits.ts";

/**
 * A page's reported errors, in order (`list`, the page's `errors`); among them React's (`crashes`), each told to whoever
 * listens as it comes, unless the page expects them (`expected`: none kept there, none told).
 */
export class PageErrors {
	readonly list: unknown[] = [];
	readonly crashes: unknown[] = [];
	readonly #expected: boolean;
	readonly #listeners = new Set<(error: unknown) => void>();

	constructor(expected: boolean) {
		this.#expected = expected;
	}

	/** Records `error` (React's when `crash`) and tells the listeners of a crash. */
	report(error: unknown, crash = false): void {
		this.list.push(error);
		if (!crash || this.#expected) return;
		this.crashes.push(error);
		for (const listener of [...this.#listeners]) listener(error);
	}

	/** Calls `listener` with each crash reported from now on, until the answered stop. */
	listen(listener: (error: unknown) => void): () => void {
		this.#listeners.add(listener);
		return () => void this.#listeners.delete(listener);
	}
}

/** The pages each running case used (keyed by `currentCase`): what its waits fail on. */
const pagesOf = new WeakMap<object, Set<PageErrors>>();

/** The errors of the pages the running case used; none outside a case's body. */
export function casePages(): readonly PageErrors[] {
	const now = currentCase();
	return now === undefined ? [] : [...(pagesOf.get(now) ?? [])];
}

/**
 * Notes `errors` for the case running when it is called (once per case): a case that times out prints them, read then
 * (`errorsSoFar`), and its Testing Library waits fail once React reported one. Made apart from the page, so the case keeps the
 * errors alone, never the page (a closure keeps its scope).
 */
export function errorsReporter(errors: PageErrors): () => void {
	const noted = new WeakSet<object>();
	return () => {
		const now = currentCase();
		if (now === undefined || noted.has(now)) return;
		noted.add(now);
		begin(errorsSoFar(errors.list));
		const pages = pagesOf.get(now) ?? new Set<PageErrors>();
		pagesOf.set(now, pages.add(errors));
	};
}

/** What a case that timed out prints of the page's `errors`: how many, each its first line. */
function errorsSoFar(errors: readonly unknown[]): () => string {
	return () => {
		if (errors.length === 0) return "pageStandIns: the page reported no error";
		const lines = errors.map((error) => `    ${firstLine(error)}`);
		return `pageStandIns: the page reported ${errors.length === 1 ? "an error" : `${errors.length} errors`}:\n${lines.join("\n")}`;
	};
}

/**
 * One reported error's first line, at most 200 characters: an error's name and message, a text as it is, anything else
 * (a `console.error`'s arguments, a DOM node among them) inspected one level deep, never serialized whole (a React
 * node's fiber is circular and large).
 */
export function firstLine(error: unknown): string {
	const text =
		error instanceof Error
			? `${error.name}: ${error.message}`
			: typeof error === "string"
				? error
				: inspect(error, {
						depth: 0,
						breakLength: Number.POSITIVE_INFINITY,
						customInspect: false,
						maxStringLength: 200,
					});
	return (text.split("\n")[0] ?? "").slice(0, 200);
}
