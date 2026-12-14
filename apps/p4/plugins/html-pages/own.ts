// The HTML pages plugin's own names, which its facets share: not its public API (its contract files), so no other
// plugin imports them. The page route's address, and the bridge's messages between a framed page and the view showing
// it.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { PageErrorKind, PageId } from "./contract.ts";
import { htmlPagesPlugin } from "./plugin.ts";

/** The page route's path: below it, the page's workspace, its id and the version's number. */
export const FRAME_PATH = htmlPagesPlugin.route("frame");

/**
 * The page route's address of version `version` of `page` from `workspace`: the target is in the path, so a sign-in
 * for the address (`HtmlPagesKind.frame`'s URL) is one for that version only.
 */
export function framePath(workspace: WorkspaceId, page: PageId, version: number): string {
	return `${FRAME_PATH}/${encodeURIComponent(workspace)}/${encodeURIComponent(page)}/${version}`;
}

/** The `channel` field of every message a framed page posts to the view showing it. */
export const BRIDGE_CHANNEL = "pi.html-pages";

/**
 * What a framed page posts (`frame.ts`'s script): an error it hit (`source`: its console's errors, an uncaught error
 * or rejection, a CSP violation), or its content's height (for a card sized to its page). Untrusted: the view checks
 * each field.
 */
export type BridgeMessage =
	| {
			readonly channel: typeof BRIDGE_CHANNEL;
			readonly kind: "error";
			readonly source: PageErrorKind;
			readonly text: string;
	  }
	| { readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "size"; readonly height: number };
