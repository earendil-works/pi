// A person's edit of a document not saved yet, per document: the version it started from and its Markdown. A stored
// page slot, so a switch of tabs, a reload or an apply finds it, kept per person and device and given up last when
// storage is full (`evict: "last"`: the person's own words).

import { int, nullable, obj, type Static, str } from "@earendil-works/p4/v1";
import { markdownDocumentsWeb } from "./web-plugin.ts";

/** An edit not saved yet: the version it started from (`base`, what the save passes) and its Markdown. */
const DraftValue = obj({ base: int({ min: 1 }), markdown: str() });

/** An edit not saved yet (see `DraftValue`). */
export type Draft = Static<typeof DraftValue>;

/** Each document's edit not saved yet, by the document's id (`null`: not editing). */
export const DocumentDraft = markdownDocumentsWeb.pageSlot<Draft | null>("draft", {
	initial: null,
	stored: { version: 1, schema: nullable(DraftValue), evict: "last" },
});
