// The subagents plugin's contract for web facets (`@earendil-works/pi-roam/v1/web/subagents`): tokens a host places.
// The subagents' look stays this plugin's; a host decides where it goes and which message to reveal.

import type { EntryId } from "@earendil-works/pi-durable";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { namedContext, plugin } from "@earendil-works/pi-roam/v1/web";

/** The plugin's names on the page: its component tokens. */
const subagentsWeb = plugin("pi.subagents");

/**
 * The summary above the session's composer while the session has subagents not archived: one chip saying what they do;
 * its press opens their list in a popover (each subagent's state, model, fork and last activity, Archive, the archived
 * ones behind a fold). A row opens the subagent's tab through the host's `useOpenConversation`. Nothing while there
 * are none, or in a host with no opener.
 */
export const SubagentsBar = subagentsWeb.component<{ readonly session: SessionId }>("bar");

/**
 * A subagent's tab in a session's area, a side entry of `SessionParts` at its conversation (`~side/pi.subagents.pane/
 * <conversation>`): its transcript and composer beside the conversation the area shows, a tab per subagent, named by
 * the subagent's name. The summary's list, a call's chip, a report's sender line and the command menu open it (the
 * host's `OpenConversation`): the one way a subagent is viewed.
 */
export const SubagentPane = subagentsWeb.sidePart<ConversationKey>("pane");

/** The exact message a tab reveals for hosts that hand it over via a page slot, scoped to a history entry. */
export const SubagentReveal = subagentsWeb.pageSlot<{ readonly entry: EntryId; readonly screen: string } | undefined>(
	"reveal",
	{ initial: undefined },
);

/** The part of `SubagentReveal` for a session's conversation. */
export function revealKey(session: SessionId, conversation: ConversationKey): string {
	return `${session}:${conversation}`;
}

/** The exact message the host addresses in this area, or null if unaddressed. Without a provider, use the page slot. */
export const SubagentAddress = namedContext<
	{ readonly conversation: ConversationKey; readonly entry: EntryId } | null | undefined
>(subagentsWeb.id("address"), undefined);

/** What `ConversationCommands` takes: the session. */
export type ConversationCommandsProps = { readonly session: SessionId };

/**
 * The command menu's subagent command of a view showing a session (target §21, "Commands and keys"), handled in the
 * command scope the host renders it in: Open subagent… while the session has subagents, opening the pick's tab through
 * the host's `useOpenConversation`, so the host renders it inside its opener. Draws nothing.
 */
export const ConversationCommands = subagentsWeb.component<ConversationCommandsProps>("conversation-commands");
