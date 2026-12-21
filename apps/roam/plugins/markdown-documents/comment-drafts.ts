// A person's comments on a document not sent yet, per document: the request id their send goes with, and each
// comment's anchor in the live text (it moves with the edits around it and inside it; `null` once the owner's text has
// every character of it deleted, for good: a deleted id never comes back, and a deletion kept only as an anchor would
// turn into a lost one after a fold, found again on other words), the words selected for it (at most `QUOTE_MAX`: what
// the highlight paints, the panel shows a start of, and what finds the comment again when its anchor can't be: a page
// loaded after the text's ids were folded), and what it says. A stored page slot: a switch of tabs or a reload finds
// them, given up last when storage is full (`evict: "last"`: the person's own words).
//
// The request id is made anew whenever the comments change, so a send retried with the same comments (its answer lost,
// the page loaded again) is placed once, and changed comments are a send of their own. While a send of them is out
// (`sending`, kept across a reload) they don't change: what the server may have placed is never sent again in another
// batch; a refused send leaves them to change again. An anchor named anew (`TextSession.rangeOf` across a fold) is the
// same comment: it keeps the request id, and so does one seen deleted.
//
// Version 2: version 1's comments were on one version of the document, by offsets; its records start empty.

import { arr, bool, nullable, obj, type Static, str, TextAnchor, uuidv7 } from "@earendil-works/pi-roam/v1";
import { COMMENT_MAX, COMMENTS_MAX, QUOTE_MAX } from "./contract.ts";
import { markdownDocumentsWeb } from "./web-plugin.ts";

/** A comment not sent yet (see the file's head). */
const DraftComment = obj({
	anchor: nullable(TextAnchor),
	selected: str({ max: QUOTE_MAX }),
	text: str({ min: 1, max: COMMENT_MAX }),
});

/** A comment not sent yet (see `DraftComment`). */
export type DraftComment = Static<typeof DraftComment>;

/** A document's comments not sent yet: their send's request id and whether it is out. */
const DraftComments = obj({
	requestId: str({ min: 1, max: 160 }),
	sending: bool(),
	comments: arr(DraftComment, { min: 1, max: COMMENTS_MAX }),
});

/** A document's comments not sent yet (see `DraftComments`). */
export type DraftComments = Static<typeof DraftComments>;

/** Each document's comments not sent yet, by the document's id (`null`: none). */
export const CommentDrafts = markdownDocumentsWeb.pageSlot<DraftComments | null>("comment-drafts", {
	initial: null,
	stored: { version: 2, schema: nullable(DraftComments), evict: "last" },
});

/** `comments` as drafts, with a request id of their own, not being sent; `null` for none. */
export function draftsOf(comments: readonly DraftComment[]): DraftComments | null {
	return comments.length === 0 ? null : { requestId: uuidv7(), sending: false, comments: [...comments] };
}
