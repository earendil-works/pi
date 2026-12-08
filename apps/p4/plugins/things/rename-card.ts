// The agents' `rename` tool's name and its card (ERNDL-1314; target §18, "Tool cards"): "Renamed to “Release plan”"
// ("Renaming" while it runs; "Renamed 2 times" in a turn's activity row), the name from the call's arguments, whole or
// in a settled script's cut text. The transcript's normal card: not standalone. Browser-safe.

import { agentTool, type JsonObject } from "@earendil-works/p4/v1";
import type { CardCall, ToolCard } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import { Workspace } from "./workspace.ts";

/** The `rename` tool's installed name (`p4__things__workspace__rename`), the name its calls carry. */
export const RENAME_TOOL = agentTool(Workspace.name, "rename");

/** The `rename` tool's card. */
export const RENAME_CARD: ToolCard = {
	describe: (call) => ({ label: { kind: "edit", verb: page.message("cardRenamed"), object: quoted(call) } }),
	running: (call) => ({ kind: "edit", verb: page.message("cardRenaming"), object: quoted(call) }),
	summary: (count) => ({ message: page.message("cardRenamedTimes", count), count }),
};

/** The call's new name in quotes, if its arguments show it. */
function quoted(call: CardCall): string | undefined {
	const name = nameOf(call);
	return name === undefined ? undefined : `“${name}”`;
}

/** The name a call's arguments give (a model's: a trust boundary), whole or in a settled script's cut text. */
function nameOf(call: CardCall): string | undefined {
	let args: JsonObject;
	if (call.args.kind === "object") args = call.args.value;
	else {
		try {
			args = JSON.parse(call.args.text) as JsonObject;
		} catch {
			// Cut short: no name to show.
			return undefined;
		}
	}
	return typeof args.name === "string" ? args.name : undefined;
}
