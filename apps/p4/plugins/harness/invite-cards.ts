// The agents' invite tools' names and the cards of those that change something (target §18, "Tool cards"): a link
// made, a link revoked. Browser-safe. The link itself is in the call's answer, which the agent passes on: a settled
// script's call keeps only its arguments, so the card names what was done, not the address.

import { agentTool, Workspace } from "@earendil-works/p4/v1";
import type { ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { argument, quotedObject } from "./card-args.ts";
import { messages } from "./messages.ts";

/** The `invite` tool's installed name (`pi__things__workspace__invite`). */
export const INVITE_TOOL = agentTool(Workspace.name, "invite");

/** The `preview_invite` tool's installed name. */
export const PREVIEW_INVITE_TOOL = agentTool(Workspace.name, "preview-invite");

/** The `revoke_invite` tool's installed name. */
export const REVOKE_INVITE_TOOL = agentTool(Workspace.name, "revoke-invite");

/** The `invite` tool's card: "Made an invite link", its name when it has one. */
export const INVITE_CARD: ToolCard = {
	describe: (call) => ({
		kind: "edit",
		verb: messages.message("cardMadeInvite"),
		...quotedObject(argument(call, "note")),
	}),
	running: () => ({ kind: "edit", verb: messages.message("cardMakingInvite") }),
	summary: (count) => ({ message: messages.message("cardMadeInvites", count), count }),
};

/** The `revoke_invite` tool's card. */
export const REVOKE_INVITE_CARD: ToolCard = {
	describe: () => ({ kind: "edit", verb: messages.message("cardRevokedInvite") }),
	running: () => ({ kind: "edit", verb: messages.message("cardRevokingInvite") }),
	summary: (count) => ({ message: messages.message("cardRevokedInvites", count), count }),
};
