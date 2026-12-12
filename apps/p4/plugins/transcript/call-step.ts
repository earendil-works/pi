// What a call's step on the steps view's timeline shows (target §18, "Tool cards"), for a call of the run and a
// script's call alike: its input (its card's, else its arguments as JSON; arguments kept only cut as their text), its
// output (its card's, else what it gave back: a failure without output by its error's words), and how it stands on the
// timeline. Its opened parts are `call-parts.tsx`'s.

import { shownOutput } from "./cards.ts";
import type { CallStatus, StepCode, ToolCall, ToolCard } from "./contract.web.ts";
import type { TimelineStatus } from "./stand-ins/timeline.tsx";

/**
 * A call's input: the cut text of arguments only kept cut (a settled script's long call: no card can read them), else
 * its card's, else its arguments as JSON (none without any).
 */
export function stepInput(card: ToolCard | undefined, tool: ToolCall): StepCode | null {
	if (tool.args.kind === "cut") return { code: tool.args.text };
	if (card?.input !== undefined) return card.input(tool);
	return Object.keys(tool.args.value).length === 0
		? null
		: { code: JSON.stringify(tool.args.value, null, 2), language: "json" };
}

/** A call's output: its card's, else what it gave back (`shownOutput`; none while it has nothing). */
export function stepOutput(card: ToolCard | undefined, tool: ToolCall): StepCode | null {
	if (card?.output !== undefined) return card.output(tool);
	const text = shownOutput(tool);
	return text === "" ? null : { code: text };
}

/** A call's status as the timeline shows it: under way, failed, or done (a cancelled call too: a stop isn't a failure). */
export function timelineStatus(status: CallStatus): TimelineStatus {
	switch (status) {
		case "pending":
		case "running":
		case "parked":
			return "running";
		case "error":
		case "interrupted":
			return "failed";
		case "done":
		case "cancelled":
			return "done";
	}
}
