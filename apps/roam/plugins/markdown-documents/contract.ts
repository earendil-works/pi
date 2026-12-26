// The document kind (`pi.markdown-documents.document`, `@earendil-works/pi-roam/v1/markdown-documents`): a Markdown document
// the agents and people write (a plan, a report, notes): one live text several people and agents edit at once, each
// edit kept as it is made, no versions. People read it as text, rendered without raw HTML, so Read gives the Markdown
// itself. A person's comments, anchored to the live text, go to the main agent of the session the document lives in,
// as their input (`send`). And the document tools (`pi.markdown-documents.tools`): which of the tools over documents a
// place's agents get. Data only: every facet imports it.

import {
	arr,
	editor,
	type IdOf,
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
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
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

/** Read and edit the document's text without joining a live editing session. */
export const DOCUMENT_TEXT_METHODS = {
	/** The text now, whole. */
	readText: method(obj({}), obj({ markdown: str() })),
	/** Writes a whole new text, applied as the one stretch that differs, merged with whoever types. */
	writeText: method(obj({ markdown: DocumentMarkdown }), nul()),
	/**
	 * Applies `edits` in order to the text now, each `old` occurring exactly once in the text it applies to, merged
	 * with whoever types. Refused, writing nothing, when one doesn't apply.
	 */
	edit: method(obj({ edits: DocumentEdits }), nul()),
} as const;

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

/**
 * A document: its live text. Read follows it (`text` and the text's reading members: a reader's cursor shows too),
 * reads it whole (`readText`) and sends comments to the agent of the session it lives in (`send`, by the calling
 * person); Write includes Read and edits it: typing (`textEdit`), a whole new text applied as the one stretch that
 * differs (`writeText`), or exact replacements (`edit`), each merged with whoever types.
 */
export const DocumentKind = markdownDocumentsPlugin.thing("document", {
	version: 1,
	make: { atLeast: editor },
	state: { ...DocumentText.state },
	methods: {
		edit: DOCUMENT_TEXT_METHODS.edit,
		/** Delivers the calling person's comments to the main agent of the session the document lives in. */
		send: method(SendArgs, nul()),
		readText: DOCUMENT_TEXT_METHODS.readText,
		writeText: DOCUMENT_TEXT_METHODS.writeText,
		...DocumentText.methods,
	},
	events: { ...DocumentText.events },
	ticks: {
		// Sending comes with reading: what a person may send is decided by the session's agent (`send` checks Send
		// there), so a reader who may not prompt that agent sends nothing.
		read: {
			label: messages.message("tickRead"),
			gives: ["readText", "send", ...DocumentText.reads],
			atLeast: viewer,
		},
		// An editing tick gives the reading one (target §3): nobody writes a document they can't see.
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "writeText", "edit", ...DocumentText.writes],
			atLeast: participant,
		},
	},
	/** The first text (empty when left out). */
	input: obj({ markdown: opt(DocumentMarkdown) }),
});

/** A document's id: a thing of `DocumentKind`. */
export type DocumentId = IdOf<typeof DocumentKind>;

/** A document's id's schema (see `DocumentId`). */
export const DocumentId = str<DocumentId>();

/** The document tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const DOCUMENT_SWITCHES = ["read", "write", "edit", "make"] as const;

/**
 * The document tools (`pi.markdown-documents.tools`): one switch per tool, seeded in Pi with every tool on; Use gives
 * the agents those switched on (`toolSwitches`). What the agents may do with a document stays the document's: its Read
 * and Write.
 */
export const DocumentToolsKind = markdownDocumentsPlugin.thing(
	"tools",
	toolSwitches(DOCUMENT_SWITCHES, "Document tools"),
);

/** A document tools thing's id. */
export type DocumentToolsId = IdOf<typeof DocumentToolsKind>;
