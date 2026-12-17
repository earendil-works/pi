// The version control plugin's web contract (`@earendil-works/p4/v1/web/vcs`): its side entry's token, so another page
// part (a file's "Show changes") opens the Changes pane beside the conversation.

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its side entry's token. */
const vcsWeb = plugin("pi.vcs");

/** The Changes pane, a side entry of `SessionParts`: the review of the repository the conversation works in. */
export const ChangesPaneToken = vcsWeb.sidePart<undefined>("changes");
