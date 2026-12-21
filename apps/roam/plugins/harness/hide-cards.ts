// The agents' hide tools' names and cards (target §18, "Tool cards"): a thing from above hidden or shown again at a
// place, things from above shown or hidden there by default. Browser-safe.

import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { argument } from "./card-args.ts";
import { messages } from "./messages.ts";

/** The `hide` tool's installed name (`pi__things__workspace__hide`). */
export const HIDE_TOOL = agentTool(Workspace.name, "hide");

/** The `show_things` tool's installed name. */
export const SHOW_THINGS_TOOL = agentTool(Workspace.name, "show-things");

/** The `hide` tool's card. */
export const HIDE_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message(argument(call, "shown") === true ? "cardShowedHere" : "cardHidHere"),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardHiding") }),
	summary: (count, place) => ({ message: messages.message("cardHidTimes", count, place), count }),
};

/** The `show_things` tool's card. */
export const SHOW_THINGS_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message(argument(call, "shown") === false ? "cardQuietPlace" : "cardShowsThings"),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardHiding") }),
	summary: (count, place) => ({ message: messages.message("cardHidTimes", count, place), count }),
};
