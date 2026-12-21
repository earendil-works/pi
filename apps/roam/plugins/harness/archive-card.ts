// The agents' `archive` and `restore` tools' names, their calls' details and their cards (target §18, "Tool cards").
// Browser-safe. The name, read before the write, is in the call's details: a script's settled call doesn't keep it.

import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** The `archive` tool's installed name (`pi__things__workspace__archive`), the name its calls carry. */
export const ARCHIVE_TOOL = agentTool(Workspace.name, "archive");

/** The `restore` tool's installed name (`pi__things__workspace__restore`), the name its calls carry. */
export const RESTORE_TOOL = agentTool(Workspace.name, "restore");

/** An `archive` or `restore` call's details: the name of the workspace it archived or restored, read before. */
export type ArchivedDetails = { readonly name: string };

/** The `archive` tool's card. */
export const ARCHIVE_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardArchivedPlace") }),
	running: () => ({ kind: "edit", verb: messages.message("cardArchiving") }),
	summary: (count, place) => ({ message: messages.message("cardArchivedTimes", count, place), count }),
};

/** The `restore` tool's card. */
export const RESTORE_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardRestoredPlace") }),
	running: () => ({ kind: "edit", verb: messages.message("cardRestoring") }),
	summary: (count, place) => ({ message: messages.message("cardRestoredTimes", count, place), count }),
};
