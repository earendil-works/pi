// The agents' `rename` tool's name and its card (target §18, "Tool cards"): "Renamed to “Release plan”"
// ("Renaming" while it runs; "Renamed 2 times" in a turn's activity row), the name from the call's whole arguments (a
// settled script's cut text, no longer JSON, names none). The transcript's normal card: not standalone. Browser-safe.

import { agentTool, Workspace } from "@earendil-works/p4/v1";
import type { CardCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";

/** The `rename` tool's installed name (`pi__things__workspace__rename`), the name its calls carry. */
export const RENAME_TOOL = agentTool(Workspace.name, "rename");

/** The `rename` tool's card. */
export const RENAME_CARD: ToolCard = {
	describe: (call) => ({ label: { kind: "edit", verb: messages.message("cardRenamed"), object: quoted(call) } }),
	running: (call) => ({ kind: "edit", verb: messages.message("cardRenaming"), object: quoted(call) }),
	summary: (count) => ({ message: messages.message("cardRenamedTimes", count), count }),
};

/** The call's new name in quotes, if its arguments show it. */
function quoted(call: CardCall): string | undefined {
	const name = nameOf(call);
	return name === undefined ? undefined : `“${name}”`;
}

/** The name a call's whole arguments give (a model's: a trust boundary); a cut text gives none. */
function nameOf(call: CardCall): string | undefined {
	if (call.args.kind === "cut") return undefined;
	const { name } = call.args.value;
	return typeof name === "string" ? name : undefined;
}
