// What the agents' terminal tools wait for: their wait arguments (`wait`, `match`, `ignoreCase`, `timeout`) as the
// model writes them, made a `TerminalWait` for the server. `match` is a JavaScript regular expression, checked here
// before any wait so a bad one is refused with why; a leading `(?i)` (other languages' way, which models write) reads
// as `ignoreCase`.

import { bool, described, invalid, num, oneOf, opt, str } from "@earendil-works/p4/v1";
import type { TerminalWait } from "./contract.ts";

/** A tool's wait arguments, as its parameters declare them (`WAIT_FIELDS`). */
export type WaitArgs = {
	readonly wait?: "quiet" | "exit" | "none";
	readonly match?: string;
	readonly ignoreCase?: boolean;
	readonly timeout?: number;
};

/** What a tool waits for when its call says nothing: quiet output or nothing, and its timeout in seconds. */
export type WaitDefault = { readonly until: "quiet" | "none"; readonly timeoutS: number };

/** The longest wait, in seconds. */
export const MAX_TIMEOUT_S = 120;

/** The wait parameters of open, send and read, each described for the model. */
export const WAIT_FIELDS = {
	wait: opt(
		described(
			oneOf("quiet", "exit", "none"),
			"What to wait for before answering: quiet (no new output for a moment), exit (the program ends) or none. " +
				"Ignored when `match` is given.",
		),
	),
	match: opt(
		described(
			str({ min: 1, max: 1000 }),
			"Wait until the new output matches this JavaScript regular expression (multiline), instead of `wait`.",
		),
	),
	ignoreCase: opt(described(bool(), "`match` ignores case.")),
	timeout: opt(
		described(
			num({ min: 0, max: MAX_TIMEOUT_S }),
			`Longest wait in seconds (at most ${MAX_TIMEOUT_S}). A timeout is no error: the answer has what is there.`,
		),
	),
};

/** What `args` wait for, `fallback` where they say nothing: none (`undefined`), or the server's `TerminalWait`. */
export function toolWait(args: WaitArgs, fallback: WaitDefault): TerminalWait | undefined {
	const timeoutMs = Math.round((args.timeout ?? fallback.timeoutS) * 1000);
	if (args.match !== undefined) return matchWait(args.match, args.ignoreCase === true, timeoutMs);
	const until = args.wait ?? fallback.until;
	switch (until) {
		case "none":
			return undefined;
		case "quiet":
			return { until: "quiet", timeoutMs };
		case "exit":
			return { until: "exit", timeoutMs };
	}
}

/** A leading inline flag some regex dialects take for ignoring case; JavaScript has none. */
const INLINE_IGNORE_CASE = "(?i)";

/** A match wait on `match` (a leading `(?i)` read as `ignoreCase`), refused with why when it is no JavaScript regex. */
function matchWait(match: string, ignoreCase: boolean, timeoutMs: number): TerminalWait {
	const inline = match.startsWith(INLINE_IGNORE_CASE);
	const pattern = inline ? match.slice(INLINE_IGNORE_CASE.length) : match;
	if (pattern === "") throw invalid("args", "terminals: `match` has no pattern after `(?i)`");
	try {
		// The server compiles it the same way: multiline, `i` for ignoring case.
		new RegExp(pattern, inline || ignoreCase ? "mi" : "m");
	} catch (error) {
		const why = error instanceof SyntaxError ? error.message : String(error);
		throw invalid("args", `terminals: \`match\` is no JavaScript regular expression (${why}); the call did nothing`);
	}
	return { until: "match", pattern, ignoreCase: inline || ignoreCase, timeoutMs };
}
