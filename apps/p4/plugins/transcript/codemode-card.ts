// Code mode's card's words (target §18, "Tool cards"): "Ran a script" ("Running a script" while it runs), with how many
// calls it made (and how many failed) as the extra, the script's first line as its description when it is a comment
// (what the script is for); its summary "Ran 2 scripts"; its input the script, in JavaScript. Its detail is
// `script-detail.tsx`'s, joined in the web facet.

import type { CardCall, ToolCard } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** Code mode's card's words and input. */
export const codemodeWords: Pick<ToolCard, "describe" | "running" | "summary" | "description" | "input"> = {
	describe: () => ({ label: { kind: "script", verb: messages.message("ranScript") } }),
	description: purpose,
	running: () => ({ kind: "script", verb: messages.message("runningScript") }),
	summary: (count) => ({ message: messages.message("ranScripts", count), count }),
	input: (call) => {
		const code = scriptOf(call);
		return code === undefined ? null : { code, language: "javascript" };
	},
};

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
