// The debug plugin's web contract (`@earendil-works/pi-roam/v1/web/debug`): its side entry's token and the spot its piece
// names, so another page part can open a session's Session Info at a section beside it.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The plugin's names on the page: its side entry's token. */
const debugWeb = plugin("pi.debug");

/** The sections of the Session Info pane, in the order its tabs show them. */
export const INFO_SECTIONS = ["overview", "trace", "prompt", "context", "tasks", "data"] as const;

/** One section of the Session Info pane. */
export type InfoSection = (typeof INFO_SECTIONS)[number];

/**
 * Where the Session Info pane stands: its section, and the conversation the section shows (none: the one the view is
 * bound to).
 */
export type InfoSpot = { readonly section: InfoSection; readonly conversation?: ConversationKey };

/** The Session Info pane, a side entry of `SessionParts`: one section of the session's debug view. */
export const SessionInfoPane = debugWeb.sidePart<InfoSpot>("session-info");
