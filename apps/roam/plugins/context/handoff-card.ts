// The handoff step names the attempt; the transcript marker confirms the context changed.

import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** Names a handoff attempt without showing the model's note. */
export const HANDOFF_CARD: ToolCard = {
	describe: () => ({ kind: "agent", verb: messages.message("cardHandoff") }),
	running: () => ({ kind: "agent", verb: messages.message("cardHandingOff") }),
	summary: (count, place) => ({ message: messages.message("cardHandoffTimes", count, place), count }),
	input: () => null,
};
