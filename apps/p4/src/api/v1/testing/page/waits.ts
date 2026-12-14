// Testing Library's waits on page stand-ins (`waitFor`, `findBy…`, and every call of user-event's, which runs through
// the same wrapper) named as `within` names a wait (`../waits.ts`): each is kept for the case whose body begins it
// while it is pending, as its call site in the test file and that line's source (a wrapped call's next lines too), and
// its callers there (`at plugins/notes/test/notes-view.stand-ins.test.tsx:110: await waitFor(() => …)`), so a case that times out
// prints the waits it still waits for, the last where it stopped; a wait that answered or failed is forgotten. The
// call site is read only then: the wait keeps its stack as text (a string holds no frame's objects). No deadline
// (testing.md rule 3): the case's timeout is the guard. A wait that timed out goes on until the process ends (Testing
// Library has no way to stop one), which the stand-ins' `--test-force-exit` ends.

import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { configure } from "@testing-library/dom";
import { pending } from "../waits.ts";

/** Names every Testing Library wait from now on (the register calls it once). */
export function nameWaits(): void {
	configure({
		asyncWrapper: async (run) => {
			// The wait's caller is on the stack now: Testing Library calls this synchronously from `waitFor`.
			const stack = new Error().stack ?? "";
			const wait = pending(() => callSite(stack));
			try {
				return await run();
			} finally {
				wait.settle();
			}
		},
	});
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
 * formatter wrapped: `await waitFor(() =>` and its assertion), at most five, joined and cut at 200 characters (`""` when
 * the file can't be read).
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
