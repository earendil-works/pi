// The subagent tools' cards (target §18 "Tool cards"), one per tool, for a script's nested calls. Spawn calls are
// grouped in their run's line (`run-line.tsx`); the other actions (send, answer, update, stop, archive) name their
// subagent in the run's line alone: a script archiving twelve put twelve rows under its line.

import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { wordsOf } from "./card-words.ts";
import { messages } from "./messages.ts";

/** The card of the subagent tools: their run's line names the subagent, and the steps view shows each call's step. */
export const subagentCard: ToolCard = {
	describe: (call) => {
		const { verb, name } = wordsOf(call);
		return { kind: "agent", verb, object: name };
	},
	running: (call) => {
		const { running, name } = wordsOf(call);
		return { kind: "agent", verb: running, object: name };
	},
	summary: (count, place) => ({ message: messages.message("calls", count, place), count }),
};
