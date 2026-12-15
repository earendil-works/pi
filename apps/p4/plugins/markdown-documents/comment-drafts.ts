// A person's comments on a document not sent yet, per document: the version they are on, the request id their send goes
// with, and each comment's place in its Markdown, the words selected for it (at most `QUOTE_MAX`: what the highlight
// finds again and the panel shows a start of) with which match of them in their blocks it is, and what it says. A
// stored page slot, as an edit's draft (`draft.ts`): a switch of tabs or a reload finds them, given up last when
// storage is full (`evict: "last"`: the person's own words).
//
// The request id is made anew whenever the comments change, so a send retried with the same comments (its answer lost,
// the page loaded again) is placed once, and changed comments are a send of their own. While a send of them is out
// (`sending`, kept across a reload) they don't change: what the server may have placed is never sent again in another
// batch; a refused send leaves them to change again.

import { arr, bool, int, nullable, obj, type Static, str, uuidv7 } from "@earendil-works/p4/v1";
import { COMMENT_MAX, COMMENTS_MAX, QUOTE_MAX } from "./contract.ts";
import { markdownDocumentsWeb } from "./web-plugin.ts";

/** A comment not sent yet (see the file's head). */
const DraftComment = obj({
	start: int({ min: 0 }),
	end: int({ min: 1 }),
	selected: str({ max: QUOTE_MAX }),
	occurrence: int({ min: 0 }),
	text: str({ min: 1, max: COMMENT_MAX }),
});

/** A comment not sent yet (see `DraftComment`). */
export type DraftComment = Static<typeof DraftComment>;

/** A document's comments not sent yet: the version they are on, their send's request id and whether it is out. */
const DraftComments = obj({
	version: int({ min: 1 }),
	requestId: str({ min: 1, max: 160 }),
	sending: bool(),
	comments: arr(DraftComment, { min: 1, max: COMMENTS_MAX }),
});

/** A document's comments not sent yet (see `DraftComments`). */
export type DraftComments = Static<typeof DraftComments>;

/** Each document's comments not sent yet, by the document's id (`null`: none). */
export const CommentDrafts = markdownDocumentsWeb.pageSlot<DraftComments | null>("comment-drafts", {
	initial: null,
	stored: { version: 1, schema: nullable(DraftComments), evict: "last" },
});

/** `comments` on version `version` as drafts, with a request id of their own, not being sent; `null` for none. */
export function draftsOf(version: number, comments: readonly DraftComment[]): DraftComments | null {
	return comments.length === 0 ? null : { version, requestId: uuidv7(), sending: false, comments: [...comments] };
}
