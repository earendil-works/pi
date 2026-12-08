// The files plugin's web contract (`/v1/web`, target §18): what it offers other plugins' pages, as tokens the base
// bundle carries; their implementations come with its web facet (`Components`). `FileLink`: a path a tool card (or any
// part of a session view) names, opening it in the Files pane beside the conversation.

import type { SessionId } from "@earendil-works/p4/v1";
import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its side entry's part and its component tokens. */
const filesWeb = plugin("p4.files");

/** The Files pane's part in `SessionParts`: the address names it (`~side/p4.files.pane/…`). */
export const FILES_PANE = filesWeb.id("pane");

/**
 * Path `path` of session `session` (full, or relative to the session's location), as a link that opens it in the Files
 * pane; the path as plain text where there is no pane to open (a session's own view) or it can't be placed.
 */
export const FileLink = filesWeb.component<{ readonly session: SessionId; readonly path: string }>("file-link");
