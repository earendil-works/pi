// The agents' `remove` tool's name, its call's details and its card (target §18, "Tool cards"): "Removed a thing" or
// "Removed a place" (by its arguments, whole or by how a settled script's cut text starts; "Removing…" while it runs;
// "Removed 2" in a turn's activity row). The name, read before the remove, is in the call's details, which a script's
// settled call doesn't keep. The transcript's normal card: not standalone. Browser-safe.

import { agentTool, Workspace } from "@earendil-works/p4/v1";
import type { CardCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";

/** The `remove` tool's installed name (`pi__things__workspace__remove`), the name its calls carry. */
export const REMOVE_TOOL = agentTool(Workspace.name, "remove");

/** A `remove` call's details: the name of what it removed, read before, and whether it was a thing or a workspace. */
export type RemovedDetails = { readonly name: string; readonly removed: "thing" | "workspace" };

/** The `remove` tool's card. */
export const REMOVE_CARD: ToolCard = {
	describe: (call) => ({
		label: { kind: "edit", verb: messages.message(placeOf(call) ? "cardRemovedPlace" : "cardRemovedThing") },
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardRemoving") }),
	summary: (count) => ({ message: messages.message("cardRemovedTimes", count), count }),
};

/**
 * Whether a call removes a workspace (`workspace` alone): from its whole arguments, else by how the cut text (no longer
 * JSON, `CardArgs`) starts: with `thing` when there is one.
 */
function placeOf(call: CardCall): boolean {
	if (call.args.kind === "object") return call.args.value.thing === undefined;
	return !call.args.text.startsWith('{"thing"');
}
