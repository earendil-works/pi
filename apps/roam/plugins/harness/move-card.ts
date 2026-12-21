// The agents' `move` tool's name, its call's details and its card (target §18, "Tool cards"). Browser-safe.
// The name, read before the move, is in the call's details: a script's settled call doesn't keep it.

import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import type { CardCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** The `move` tool's installed name (`pi__things__workspace__move`), the name its calls carry. */
export const MOVE_TOOL = agentTool(Workspace.name, "move");

/** A `move` call's details: the name of what it moved, read before, and whether it was a thing or a workspace. */
export type MovedDetails = { readonly name: string; readonly moved: "thing" | "workspace" };

/** The `move` tool's card. */
export const MOVE_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message(thingOf(call) ? "cardMovedThing" : "cardMovedPlace"),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardMoving") }),
	summary: (count, place) => ({ message: messages.message("cardMovedTimes", count, place), count }),
};

/**
 * Whether a call moves a thing (`thing` given): from its whole arguments, else whether the cut text (no longer JSON,
 * `CardArgs`) names `thing` among its keys. A model writes the keys in any order (`{ "to": …, "thing": … }`), so the
 * cut text is searched for the key, not read by how it starts.
 */
function thingOf(call: CardCall): boolean {
	if (call.args.kind === "object") return call.args.value.thing !== undefined;
	return call.args.text.includes('"thing":');
}
