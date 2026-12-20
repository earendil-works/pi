// The agents' Share tools' names and the cards of those that change something (target §18, "Tool cards"): a role set,
// a plugin role turned on or off, a role reset to what comes from above, a place made Private or opened. Browser-safe.
// A card's words come from the call's whole arguments (`card-args.ts`).

import { agentTool, Workspace } from "@earendil-works/p4/v1";
import type { ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { argument, withObject } from "./card-args.ts";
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
	summary: (count) => ({ message: messages.message("cardSetRoles", count), count }),
};

/** The `set_role_extra` tool's card. */
export const SET_ROLE_EXTRA_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message(argument(call, "on") === false ? "cardTookPluginRole" : "cardGavePluginRole"),
		...withObject(argument(call, "extra")),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardSettingRole") }),
	summary: (count) => ({ message: messages.message("cardSetRoles", count), count }),
};

/** The `unset_role` tool's card. */
export const UNSET_ROLE_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardUnsetRole") }),
	running: () => ({ kind: "edit", verb: messages.message("cardSettingRole") }),
	summary: (count) => ({ message: messages.message("cardSetRoles", count), count }),
};

/** The `set_private` tool's card. */
export const SET_PRIVATE_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message(argument(call, "private") === false ? "cardOpenedPlace" : "cardMadePrivate"),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardChangingPrivate") }),
	summary: (count) => ({ message: messages.message("cardChangedPrivate", count), count }),
};
