// The agents' Share tools' names and the cards of those that change something (target §18, "Tool cards"): a role set,
// a plugin role turned on or off, a role reset to what comes from above, a place made Private or opened. Browser-safe.
// A card's words come from the call's whole arguments (`card-args.ts`).

import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { argument, textArgument } from "./card-args.ts";
import { messages } from "./messages.ts";

/** The `set_role` tool's installed name (`pi__things__workspace__set_role`). */
export const SET_ROLE_TOOL = agentTool(Workspace.name, "set-role");

/** The `set_role_extra` tool's installed name. */
export const SET_ROLE_EXTRA_TOOL = agentTool(Workspace.name, "set-role-extra");

/** The `unset_role` tool's installed name. */
export const UNSET_ROLE_TOOL = agentTool(Workspace.name, "unset-role");

/** The `set_private` tool's installed name. */
export const SET_PRIVATE_TOOL = agentTool(Workspace.name, "set-private");

/** The `preview_private` tool's installed name. */
export const PREVIEW_PRIVATE_TOOL = agentTool(Workspace.name, "preview-private");

/** The `set_role` tool's card: "Set a role", "Removed a role here" for `none` (an Admin role from above still passes). */
export const SET_ROLE_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message(argument(call, "role") === "none" ? "cardRemovedRole" : "cardSetRole"),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardSettingRole") }),
	summary: (count, place) => ({ message: messages.message("cardSetRoles", count, place), count }),
};

/** The `set_role_extra` tool's card: "Gave the plugin role <role>", "Gave a plugin role" when the arguments name none. */
export const SET_ROLE_EXTRA_CARD: ToolCard = {
	describe: (call) => {
		const role = textArgument(call, "extra");
		const off = argument(call, "on") === false;
		if (role === undefined)
			return { kind: "edit", verb: messages.message(off ? "cardTookAPluginRole" : "cardGaveAPluginRole") };
		return {
			kind: "edit",
			verb: messages.message(off ? "cardTookPluginRole" : "cardGavePluginRole", role),
			object: role,
		};
	},
	running: () => ({ kind: "edit", verb: messages.message("cardSettingRole") }),
	summary: (count, place) => ({ message: messages.message("cardSetRoles", count, place), count }),
};

/** The `unset_role` tool's card. */
export const UNSET_ROLE_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardUnsetRole") }),
	running: () => ({ kind: "edit", verb: messages.message("cardSettingRole") }),
	summary: (count, place) => ({ message: messages.message("cardSetRoles", count, place), count }),
};

/** The `set_private` tool's card. */
export const SET_PRIVATE_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message(argument(call, "private") === false ? "cardOpenedPlace" : "cardMadePrivate"),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardChangingPrivate") }),
	summary: (count, place) => ({ message: messages.message("cardChangedPrivate", count, place), count }),
};
