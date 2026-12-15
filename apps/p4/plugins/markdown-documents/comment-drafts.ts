// A person's comments on a document not sent yet, per document: the version they are on and each comment's place in its
// Markdown, the words selected for it and what it says. A stored page slot, as an edit's draft (`draft.ts`): a switch
// of tabs or a reload finds them, given up last when storage is full (`evict: "last"`: the person's own words).

import { arr, int, nullable, obj, type Static, str } from "@earendil-works/p4/v1";
import { COMMENT_MAX, COMMENTS_MAX } from "./contract.ts";
import { markdownDocumentsWeb } from "./web-plugin.ts";

/** A comment not sent yet: its place in the version's Markdown, the words selected for it, and what it says. */
const DraftComment = obj({
	start: int({ min: 0 }),
	end: int({ min: 1 }),
	selected: str(),
	text: str({ min: 1, max: COMMENT_MAX }),
});

/** A comment not sent yet (see `DraftComment`). */
export type DraftComment = Static<typeof DraftComment>;

/** A document's comments not sent yet: the version they are on, at most what one send carries. */
const DraftComments = obj({ version: int({ min: 1 }), comments: arr(DraftComment, { min: 1, max: COMMENTS_MAX }) });

/** A document's comments not sent yet (see `DraftComments`). */
export type DraftComments = Static<typeof DraftComments>;

/** Each document's comments not sent yet, by the document's id (`null`: none). */
export const CommentDrafts = markdownDocumentsWeb.pageSlot<DraftComments | null>("comments", {
	initial: null,
	stored: { version: 1, schema: nullable(DraftComments), evict: "last" },
});
