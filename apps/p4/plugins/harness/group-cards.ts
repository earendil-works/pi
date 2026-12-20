// The agents' group tools' names and the cards of those that change something (target §18, "Tool cards"): a group
// made, renamed or deleted, a member added or taken out. Browser-safe. Names come from the call's whole arguments.

import { agentTool, Workspace } from "@earendil-works/p4/v1";
import type { ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { argument, quotedObject } from "./card-args.ts";
import { messages } from "./messages.ts";

/** The `make_group` tool's installed name (`pi__things__workspace__make_group`). */
export const MAKE_GROUP_TOOL = agentTool(Workspace.name, "make-group");

/** The `rename_group` tool's installed name. */
export const RENAME_GROUP_TOOL = agentTool(Workspace.name, "rename-group");

/** The `remove_group` tool's installed name. */
export const REMOVE_GROUP_TOOL = agentTool(Workspace.name, "remove-group");

/** The `add_member` tool's installed name. */
export const ADD_MEMBER_TOOL = agentTool(Workspace.name, "add-member");

/** The `remove_member` tool's installed name. */
export const REMOVE_MEMBER_TOOL = agentTool(Workspace.name, "remove-member");

/** The `make_group` tool's card: "Made a group" and its name. */
export const MAKE_GROUP_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message("cardMadeGroup"),
		...quotedObject(argument(call, "name")),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardMakingGroup") }),
	summary: (count) => ({ message: messages.message("cardChangedGroups", count), count }),
};

/** The `rename_group` tool's card: "Renamed a group to" and its new name. */
export const RENAME_GROUP_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message("cardRenamedGroup"),
		...quotedObject(argument(call, "name")),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardChangingGroup") }),
	summary: (count) => ({ message: messages.message("cardChangedGroups", count), count }),
};

/** The `remove_group` tool's card. */
export const REMOVE_GROUP_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardRemovedGroup") }),
	running: () => ({ kind: "edit", verb: messages.message("cardChangingGroup") }),
	summary: (count) => ({ message: messages.message("cardChangedGroups", count), count }),
};

/** The `add_member` tool's card. */
export const ADD_MEMBER_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardAddedMember") }),
	running: () => ({ kind: "edit", verb: messages.message("cardChangingGroup") }),
	summary: (count) => ({ message: messages.message("cardChangedGroups", count), count }),
};

/** The `remove_member` tool's card. */
export const REMOVE_MEMBER_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardRemovedMember") }),
	running: () => ({ kind: "edit", verb: messages.message("cardChangingGroup") }),
	summary: (count) => ({ message: messages.message("cardChangedGroups", count), count }),
};
