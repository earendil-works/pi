// The agents' `rename` tool's name and its card (target §18, "Tool cards"). Browser-safe.
// The name comes from the call's whole arguments: a settled script's cut text names none.

import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { textArgument } from "./card-args.ts";
import { messages } from "./messages.ts";

/** The `rename` tool's installed name (`pi__things__workspace__rename`), the name its calls carry. */
export const RENAME_TOOL = agentTool(Workspace.name, "rename");

/** The `rename` tool's card: "Renamed to “Release plan”", "Renamed" when the arguments name none. */
export const RENAME_CARD: ToolCard = {
	describe: (call) => {
		const name = textArgument(call, "name");
		return name === undefined
			? { kind: "edit", verb: messages.message("cardRenamedNameless") }
			: { kind: "edit", verb: messages.message("cardRenamed", name), object: name };
	},
	running: (call) => {
		const name = textArgument(call, "name");
		return name === undefined
			? { kind: "edit", verb: messages.message("cardRenamingNameless") }
			: { kind: "edit", verb: messages.message("cardRenaming", name), object: name };
	},
	summary: (count, place) => ({ message: messages.message("cardRenamedTimes", count, place), count }),
};
