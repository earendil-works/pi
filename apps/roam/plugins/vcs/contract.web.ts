// The version control plugin's web contract (`@earendil-works/pi-roam/v1/web/vcs`): its side entry's token, so another page
// part (a file's "Show changes") opens the Changes pane beside the conversation.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The plugin's names on the page: its side entry's token. */
const vcsWeb = plugin("pi.vcs");

/**
 * The Changes pane, a side entry of `SessionParts`: the review of the repository a conversation works in (none: the
 * view's own).
 */
export const ChangesPaneToken = vcsWeb.sidePart<ConversationKey | undefined>("changes");
