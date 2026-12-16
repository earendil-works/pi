// The subagents plugin's contract for web facets (`@earendil-works/p4/v1/web/subagents`): tokens a host places.
// Tokens only, so the subagents' look stays this plugin's and a host only decides where it goes.

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component tokens. */
const subagentsWeb = plugin("pi.subagents");

/**
 * The bar above the composer of the conversation shown (`conversation`, the main one's or a subagent's) while the
 * session has subagents not archived: "Main", then a pill per subagent (working first, its status mark and name), the
 * shown conversation's pill selected; a press opens it. "+N" for those that don't fit opens their list in a popover
 * (Main, each subagent's state, model, fork and last activity, Archive, the archived ones behind a fold). A pill or a
 * row opens its transcript through the host's `useOpenConversation`. Nothing while there are none.
 */
export const SubagentsBar = subagentsWeb.component<{
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}>("bar");

/**
 * A subagent's tab in a session's area, a side entry of `SessionParts` at its conversation (`~side/pi.subagents.pane/
 * <conversation>`): its transcript and composer beside the conversation the area shows, a tab per subagent, named by
 * the subagent's name. The summary's list, a call's chip and a report's sender line open it (`OpenConversation`'s
 * `"beside"`); its full view is the session view bound to it (`~c/`).
 */
export const SubagentPane = subagentsWeb.sidePart<ConversationKey>("pane");

/**
 * The title of a session view bound to a subagent's conversation, a breadcrumb: back to the main conversation (the
 * host's `useOpenConversation`), then the session's name (which goes back too) and the subagent's (not editable here).
 * The host places it where its header names what it shows.
 */
export const SubagentTitle = subagentsWeb.component<{
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}>("title");

/** What `ConversationCommands` takes: the session, and the conversation its host shows. */
export type ConversationCommandsProps = {
	readonly session: SessionId;
	/** The conversation shown: a subagent's, or the main one (`undefined` while the host doesn't know it yet). */
	readonly conversation: ConversationKey | undefined;
};

/**
 * The command menu's conversation commands of a view showing a session's conversations (target §21, "Commands and
 * keys"), handled in the command scope the host renders it in: Switch conversation… while the session has subagents,
 * Back to main conversation and Archive subagent while a subagent's is shown. They go through the host's
 * `useOpenConversation`, so the host renders it inside its opener. Draws nothing.
 */
export const ConversationCommands = subagentsWeb.component<ConversationCommandsProps>("conversation-commands");
