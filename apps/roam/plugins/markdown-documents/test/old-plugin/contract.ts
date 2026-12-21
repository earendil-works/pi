// The Markdown documents plugin's version before the live text, kept as it shipped: old-store.test.ts makes its old
// documents with it. This file below is that version's, unchanged.
//
// The document kind (`pi.markdown-documents.document`, `@earendil-works/pi-roam/v1/markdown-documents`): a Markdown document
// the agents and people write (a plan, a report, notes), every version kept. People read it as text, rendered without
// raw HTML, so Read gives the Markdown itself. A person's comments on a version go to the main agent of the session the
// document lives in, as their input (`send`). Data only: every facet imports it.

import {
	arr,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { markdownDocumentsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/**
 * The largest document, in UTF-8 bytes (2 MiB): far above what a person or a model writes, and a stop for a runaway or
 * a pasted file before it fills the store and the agent's context. The store checks it on every version written
 * (`writeVersion`, `edit`, a make's first version).
 */
export const DOCUMENT_BYTES_MAX = 2 * 1024 * 1024;

/**
 * A version's Markdown, empty allowed (a new document). The schema bounds its UTF-16 code units by
 * `DOCUMENT_BYTES_MAX`, a loose bound (a code unit is at least one UTF-8 byte) that refuses an oversized argument
 * before it reaches the store, which checks the bytes.
 */
export const DocumentMarkdown = str({ max: DOCUMENT_BYTES_MAX });

/** A version's number: 1 for the first, one more for each written after it. */
export const DocumentVersion = int({ min: 1 });

/** An exact replacement in a document's newest version: `old` occurs in it exactly once. */
export const DocumentEdit = obj({
	old: str({ min: 1, max: DOCUMENT_BYTES_MAX }),
	new: str({ max: DOCUMENT_BYTES_MAX }),
});

/** An exact replacement (see `DocumentEdit`). */
export type DocumentEdit = Static<typeof DocumentEdit>;

/** How many replacements one edit takes. */
export const EDITS_MAX = 100;

/** The replacements of one edit, applied in order: 1 to `EDITS_MAX`. */
export const DocumentEdits = arr(DocumentEdit, { min: 1, max: EDITS_MAX });

/** A version as lists show it: its number and when it was written. */
export const VersionRow = obj({ version: DocumentVersion, writtenAt: EpochMs });

/** A version as lists show it (see `VersionRow`). */
export type VersionRow = Static<typeof VersionRow>;

/** A version read whole: its number, when it was written, and its Markdown. */
export const VersionRead = obj({ version: DocumentVersion, writtenAt: EpochMs, markdown: str() });

/** A version read whole (see `VersionRead`). */
export type VersionRead = Static<typeof VersionRead>;

/** The longest comment, in characters (Unicode code points, as the schema counts them). */
export const COMMENT_MAX = 4_000;

/** How many comments one send carries. */
export const COMMENTS_MAX = 50;

/**
 * The longest stretch of the document a comment quotes to the agent, in UTF-16 code units: past it the quote is cut
 * (the comment's place still names the whole stretch).
 */
export const QUOTE_MAX = 2_000;

/**
 * A person's comment on a version: the stretch of its Markdown it is about (`start` to `end`, UTF-16 code units,
 * `end` past the last) and what they say. The server reads the quoted text from the version itself, so a comment
 * can't put words in the document's mouth.
 */
export const DocumentComment = obj({
	start: int({ min: 0 }),
	end: int({ min: 1 }),
	text: str({ min: 1, max: COMMENT_MAX }),
});

/** A person's comment on a version (see `DocumentComment`). */
export type DocumentComment = Static<typeof DocumentComment>;

/**
 * What a person sends to the agent of the session the document lives in: the version they commented on, their
 * comments, and an id the page chose (a retried send with the same id is placed once).
 */
export const SendArgs = obj({
	version: DocumentVersion,
	comments: arr(DocumentComment, { min: 1, max: COMMENTS_MAX }),
	// The server places it as `<document>:<id>`, within the 200 characters an input's request id may have.
	requestId: str({ min: 1, max: 160 }),
});

/** What a person sends (see `SendArgs`). */
export type SendArgs = Static<typeof SendArgs>;

/**
 * A comment as its input carries it: its place, the text there as the version has it (cut to `QUOTE_MAX`), and what it
 * says.
 */
export type SentComment = {
	readonly start: number;
	readonly end: number;
	readonly quote: string;
	readonly text: string;
};

/**
 * A person's comments on a document (`send`), as the transcript draws them: the document, its name then, the version
 * they commented on and the comments. Placed as an input by the person who sent them (the harness keeps the author
 * beside it); the main agent reads it as their message. A changed shape is a new entry kind.
 */
export type DocumentCommentsData = {
	readonly document: DocumentId;
	readonly name: string;
	readonly version: number;
	// Mutable: an entry's data is a `JsonValue`, whose arrays are.
	readonly comments: SentComment[];
};

/** A person's comments in a session's transcript (see `DocumentCommentsData`). */
export const DocumentComments = markdownDocumentsPlugin.entry<DocumentCommentsData>("comments");

/**
 * The document kind's one view (`pi.markdown-documents.document`): the token other plugins name it by ("Opens with",
 * `Recommended`).
 */
export const DocumentView = markdownDocumentsPlugin.view("document");

/**
 * Version 1 of the document kind: `writeVersion` took `base` as optional, and there was no `saveUrl`. Its holders are
 * refused (`server.ts` accepts none): no released Pi had it.
 */
const DocumentKindV1 = markdownDocumentsPlugin.thing("document", {
	version: 1,
	make: { atLeast: editor },
	state: {
		/** The newest version (its number, when it was written); live for every reader, watched or not. */
		newest: VersionRow,
	},
	methods: {
		/** Version `version` whole (the newest when left out); refused for a version the document doesn't have. */
		readVersion: method(obj({ version: opt(DocumentVersion) }), VersionRead),
		/**
		 * Writes the next version whole; answers its number. With `base`, refused unless `base` is the newest: a writer
		 * who started from an older version would undo what was written since.
		 */
		writeVersion: method(obj({ markdown: DocumentMarkdown, base: opt(DocumentVersion) }), DocumentVersion),
		/**
		 * Writes the next version as the newest with `edits` applied in order, each `old` occurring exactly once in the
		 * text it applies to; answers its number. Refused, writing nothing, when one doesn't apply.
		 */
		edit: method(obj({ edits: DocumentEdits }), DocumentVersion),
		/** Delivers the calling person's comments to the main agent of the session the document lives in. */
		send: method(SendArgs, nul()),
	},
	ticks: {
		// Sending comes with reading: what a person may send is decided by the session's agent (`send` checks Send
		// there), so a reader who may not prompt that agent sends nothing.
		read: { label: messages.message("tickRead"), gives: ["newest", "readVersion", "send"], atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody writes a document they can't see.
		write: { label: messages.message("tickWrite"), gives: ["read", "writeVersion", "edit"], atLeast: participant },
	},
	/** The first version (empty when left out). */
	input: obj({ markdown: opt(DocumentMarkdown) }),
});

/**
 * A document: Read sees its newest version, reads any version whole and sends comments to the agent of the session it
 * lives in (`send`, by the calling person); Write includes Read and writes the next version, whole (`writeVersion`
 * from `base`, the version the writer started from: refused when another came since) or by exact replacements
 * (`edit`), and gives the address a person's page saves a whole version through (`saveUrl`: a version is up to 2 MiB,
 * past what one call carries over the page's link).
 */
export const DocumentKind = DocumentKindV1.evolve((e) =>
	e
		// A whole write that starts from no version would undo whatever was written since: every write names its base.
		.args("writeVersion", obj({ markdown: DocumentMarkdown, base: DocumentVersion }))
		.addMethod("saveUrl", obj({ base: DocumentVersion }), obj({ url: str() }))
		.changeTick("write", { gives: ["read", "writeVersion", "edit", "saveUrl"] }),
);

/** A document's id: a thing of `DocumentKind`. */
export type DocumentId = IdOf<typeof DocumentKind>;

/** A document's id's schema (see `DocumentId`). */
export const DocumentId = str<DocumentId>();
