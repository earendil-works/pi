// Whether a person has a document open in its editor, per document: a stored page slot, so a switch of tabs, a reload
// or an apply finds the editor open where they left it. The text itself is the document's live text: nothing of it is
// kept here.

import { bool } from "@earendil-works/pi-roam/v1";
import { markdownDocumentsWeb } from "./web-plugin.ts";

/** Each document's mode, by the document's id: `true` while it is open in the editor. */
export const DocumentEditing = markdownDocumentsWeb.pageSlot<boolean>("editing", {
	initial: false,
	stored: { version: 1, schema: bool() },
});
