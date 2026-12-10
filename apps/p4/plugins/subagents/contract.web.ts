// The subagents plugin's contract for web facets (target §9 "Subagents", §18; `/v1/web` re-exports it): the tokens a
// host that shows a session's conversations places (the session's own view, the coding app's frame), so the subagents'
// look is this plugin's and a host only decides where it goes. Tokens only: the components behind them are the plugin's
// web facet's (`web.tsx`).

import type { ConversationKey, SessionId } from "@earendil-works/p4/v1";
import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component tokens. */
const subagentsWeb = plugin("pi.subagents");

/**
 * The bar above the main conversation's composer while the session has subagents not archived: the running ones by
 * name and how many there are; a press opens their list (a popover on a desktop, a sheet on a phone: Main, each
 * subagent's state, model, folder, fork and last activity, Stop and Archive, the archived ones behind a fold). A row
 * opens its transcript through the host's `useOpenConversation`. Nothing while there are none.
 */
export const SubagentsBar = subagentsWeb.component<{ readonly session: SessionId }>("bar");

/**
 * The header above a subagent's transcript shown in place of the main one: back to the main conversation, the
 * session's and the subagent's names (not editable here), where it works (`SessionLocation` for its conversation),
 * Files at its location (in a session's area, `useSessionSide`), and Stop and Archive.
 */
export const SubagentHeader = subagentsWeb.component<{
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}>("header");
