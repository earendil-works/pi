// The handoff's step in the transcript; the reset marker shows the note only once it has been committed.

import type { ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";

/** Names a handoff attempt without repeating its note or claiming it succeeded. */
export const HANDOFF_CARD: ToolCard = {
	describe: () => ({ kind: "agent", verb: messages.message("cardHandoff") }),
	running: () => ({ kind: "agent", verb: messages.message("cardHandingOff") }),
	summary: (count) => ({ message: messages.message("cardHandoffTimes", count), count }),
	input: () => null,
};
