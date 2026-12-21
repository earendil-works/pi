// The document kind (`pi.markdown-documents.document`, `@earendil-works/pi-roam/v1/markdown-documents`): a Markdown document
// the agents and people write (a plan, a report, notes): one live text several people and agents edit at once, each
// edit kept as it is made, no versions. People read it as text, rendered without raw HTML, so Read gives the Markdown
// itself. A person's comments, anchored to the live text, go to the main agent of the session the document lives in,
// as their input (`send`). Data only: every facet imports it.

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
	TextAnchor,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { markdownDocumentsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/**
 * The largest document, in UTF-8 bytes (2 MiB): far above what a person or a model writes, and a stop for a runaway or
 * a pasted file before it fills the store and the agent's context. Checked on every server edit (`writeText`, `edit`,
 * a make's first text) before anything is written; a person's typing is bounded in UTF-16 code units by the same number
 * (`server.ts`).
 */
export const DOCUMENT_BYTES_MAX = 2 * 1024 * 1024;

/**
 * A document's Markdown, empty allowed (a new document). The schema bounds its UTF-16 code units by
 * `DOCUMENT_BYTES_MAX`, a loose bound (a code unit is at least one UTF-8 byte) that refuses an oversized argument
 * before it reaches the text, whose check counts the bytes.
 */
export const DocumentMarkdown = str({ max: DOCUMENT_BYTES_MAX });

/** An exact replacement in a document's text now: `old` occurs in it exactly once. */
export const DocumentEdit = obj({
	old: str({ min: 1, max: DOCUMENT_BYTES_MAX }),
	new: str({ max: DOCUMENT_BYTES_MAX }),
});

/** How many replacements one edit takes. */
export const EDITS_MAX = 100;

/** The replacements of one edit, applied in order: 1 to `EDITS_MAX`. */
export const DocumentEdits = arr(DocumentEdit, { min: 1, max: EDITS_MAX });

/** The document's shared text: its members `text`, `textOpen`, `textEdit`, `textSelect`, `textCursors`. */
export const DocumentText = markdownDocumentsPlugin.text("text");

/** The longest comment, in characters (Unicode code points, as the schema counts them). */
export const COMMENT_MAX = 4_000;

/** How many comments one send carries. */
export const COMMENTS_MAX = 50;

/**
 * The longest stretch of the document a comment quotes to the agent, in UTF-16 code units: past it the quote is cut
 * (the comment's anchor still names the whole stretch).
 */
export const QUOTE_MAX = 2_000;

/**
 * A person's comment on the live text: the stretch it is about, as an anchor (its characters' ids: it moves with the
 * edits around it and inside it), and what they say; no anchor for a comment whose every character the page saw
 * deleted. The server reads the quoted text from the text itself, so a comment can't put words in the document's mouth.
 */
export const DocumentComment = obj({ anchor: opt(TextAnchor), text: str({ min: 1, max: COMMENT_MAX }) });

/** A person's comment (see `DocumentComment`). */
export type DocumentComment = Static<typeof DocumentComment>;

/**
 * What a person sends to the agent of the session the document lives in: their comments, and an id the page chose (a
 * retried send with the same id is placed once).
 */
export const SendArgs = obj({
	comments: arr(DocumentComment, { min: 1, max: COMMENTS_MAX }),
	// The server places it as `<document>:<id>`, within the 200 characters an input's request id may have.
	requestId: str({ min: 1, max: 160 }),
});

/** What a person sends (see `SendArgs`). */
export type SendArgs = Static<typeof SendArgs>;

/**
 * A comment as its input carries it: the text it is about as the document had it when it was sent (cut to
 * `QUOTE_MAX`), or `deleted` (every character of it was deleted before the send: `quote` is empty), and what it says.
 */
export type SentComment = {
	readonly quote: string;
	readonly deleted?: true;
	readonly text: string;
};

/**
 * A person's comments on a document (`send`), as the transcript draws them: the document, its name then, and the
 * comments. Placed as an input by the person who sent them (the harness keeps the author beside it); the main agent
 * reads it as their message. Entries stored before documents had a live text carry a `version` and each comment's
 * `start` and `end` besides: they fit this shape (the renderer reads none of those), so the kind stays; a shape they
 * don't fit is a new entry kind.
 */
export type DocumentCommentsData = {
	readonly document: DocumentId;
	readonly name: string;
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

/** A version's number in versions 1 and 2 of the kind. */
const DocumentVersion = int({ min: 1 });

/**
 * Versions 1 and 2 of the kind kept every version: these were its members' schemas. Their holders are refused
 * (`server.ts` accepts none): a page and a worker load the newest kind with the server.
 */
const VersionRow = obj({ version: DocumentVersion, writtenAt: EpochMs });
const VersionRead = obj({ version: DocumentVersion, writtenAt: EpochMs, markdown: str() });
const VersionSendArgs = obj({
	version: DocumentVersion,
	comments: arr(obj({ start: int({ min: 0 }), end: int({ min: 1 }), text: str({ min: 1, max: COMMENT_MAX }) }), {
		min: 1,
		max: COMMENTS_MAX,
	}),
	requestId: str({ min: 1, max: 160 }),
});

/** Version 1 of the document kind: `writeVersion` took `base` as optional, and there was no `saveUrl`. */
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
		send: method(VersionSendArgs, nul()),
	},
	ticks: {
		// Sending comes with reading: what a person may send is decided by the session's agent (`send` checks Send
		// there), so a reader who may not prompt that agent sends nothing.
		read: { label: messages.message("tickRead"), gives: ["newest", "readVersion", "send"], atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody writes a document they can't see.
		write: { label: messages.message("tickWrite"), gives: ["read", "writeVersion", "edit"], atLeast: participant },
	},
	/** The first text (empty when left out). */
	input: obj({ markdown: opt(DocumentMarkdown) }),
});

/** Version 2 of the document kind: every whole write named its `base`, and a page saved through `saveUrl`. */
const DocumentKindV2 = DocumentKindV1.evolve((e) =>
	e
		.args("writeVersion", obj({ markdown: DocumentMarkdown, base: DocumentVersion }))
		.addMethod("saveUrl", obj({ base: DocumentVersion }), obj({ url: str() }))
		.changeTick("write", { gives: ["read", "writeVersion", "edit", "saveUrl"] }),
);

/**
 * A document (version 3): its live text. Read follows it (`text` and the text's reading members: a reader's cursor
 * shows too), reads it whole (`readText`) and sends comments to the agent of the session it lives in (`send`, by the
 * calling person); Write includes Read and edits it: typing (`textEdit`), a whole new text applied as the one stretch
 * that differs (`writeText`), or exact replacements (`edit`), each merged with whoever types.
 */
export const DocumentKind = DocumentKindV2.evolve((e) =>
	e
		.removeState("newest")
		.removeMethod("readVersion")
		.removeMethod("writeVersion")
		.removeMethod("saveUrl")
		.result("edit", nul())
		.args("send", SendArgs)
		.addMethod("readText", obj({}), obj({ markdown: str() }))
		.addMethod("writeText", obj({ markdown: DocumentMarkdown }), nul())
		.addMembers(DocumentText)
		.changeTick("read", { gives: ["readText", "send", ...DocumentText.reads] })
		.changeTick("write", { gives: ["read", "writeText", "edit", ...DocumentText.writes] }),
);

/** A document's id: a thing of `DocumentKind`. */
export type DocumentId = IdOf<typeof DocumentKind>;

/** A document's id's schema (see `DocumentId`). */
export const DocumentId = str<DocumentId>();
