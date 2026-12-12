// Code mode's card's words (target §18, "Tool cards"): "Ran a script" ("Running a script" while it runs); its
// description why it failed (the error's first line) for a failed script, else its first line when that is a comment
// (what the script is for); its summary "Ran 2 scripts"; its input the script, in JavaScript. Its detail is
// `script-detail.tsx`'s, joined in the web facet, which shows the script's output (`scriptOutput`: the result's text
// without the header code mode writes for the model, "Script completed", the wall time, "Output:").

import { shownOutput } from "./cards.ts";
import type { CardCall, StepCode, ToolCall, ToolCard } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** Code mode's card's words, description and input. */
export const codemodeWords: Pick<ToolCard, "describe" | "running" | "summary" | "description" | "input"> = {
	describe: () => ({ label: { kind: "script", verb: messages.message("ranScript") } }),
	description: (call) => (call.status === "error" ? scriptError(call) : undefined) ?? purpose(call),
	running: () => ({ kind: "script", verb: messages.message("runningScript") }),
	summary: (count) => ({ message: messages.message("ranScripts", count), count }),
	input: (call) => {
		const code = scriptOf(call);
		return code === undefined ? null : { code, language: "javascript" };
	},
};

/**
 * A script's output: what it gave back (`shownOutput`: a failed script without output, such as one a restart cut, by
 * its error's words) without code mode's header; none when nothing is left.
 */
export function scriptOutput(call: ToolCall): StepCode | null {
	const text = shownOutput(call).replace(HEADER, "").trimEnd();
	return text === "" ? null : { code: text };
}

/**
 * The header Durable's code mode puts first in a script's result, for the model (`formatResult`): how it ended and its
 * wall time, which the step's status and the run's line already say. The header is a text of its own, so it goes with
 * the one newline `toolCallOf` joins the next text with (and no more: the script's own leading blank lines stay); alone,
 * its end trimmed (`shownOutput`), it goes whole.
 */
const HEADER = /^Script (?:completed|failed)\nWall time [\d.]+ seconds\nOutput:(?:\n\n?|$)/;

/** Where code mode's account of a failure starts in a failed script's result (`formatResult`), after its output. */
const SCRIPT_ERROR = "\nScript error:\n";

/** Why a script failed: the first line of code mode's error ("Error: boom", "Script timed out: …"), if it has one. */
function scriptError(call: ToolCall): string | undefined {
	const at = call.output.lastIndexOf(SCRIPT_ERROR);
	if (at === -1) return undefined;
	return call.output
		.slice(at + SCRIPT_ERROR.length)
		.split("\n")
		.find((line) => line.trim() !== "")
		?.trim();
}

/** The script a call runs: its `code` argument (the model's: a trust boundary), if it is text. */
function scriptOf(call: CardCall): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const { code } = call.args.value;
	return typeof code === "string" ? code : undefined;
}

/** What a script is for: its first line when that is a comment (`// …`). */
function purpose(call: CardCall): string | undefined {
	const first = scriptOf(call)
		?.split("\n")
		.find((line) => line.trim() !== "")
		?.trim();
	return first?.startsWith("//") ? first.replace(/^\/\/\s*/, "") : undefined;
}
