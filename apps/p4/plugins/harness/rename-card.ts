// The agents' `rename` tool's name and its card (target §18, "Tool cards"). Browser-safe.
// The name comes from the call's whole arguments: a settled script's cut text names none.

import { agentTool, Workspace } from "@earendil-works/p4/v1";
import type { ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { argument, quotedObject } from "./card-args.ts";
import { messages } from "./messages.ts";

/** The `rename` tool's installed name (`pi__things__workspace__rename`), the name its calls carry. */
export const RENAME_TOOL = agentTool(Workspace.name, "rename");

/** The `rename` tool's card. */
export const RENAME_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message("cardRenamed"),
		...quotedObject(argument(call, "name")),
	}),
	running: (call) => ({
		kind: "edit",
		verb: messages.message("cardRenaming"),
		...quotedObject(argument(call, "name")),
	}),
	summary: (count) => ({ message: messages.message("cardRenamedTimes", count), count }),
};
