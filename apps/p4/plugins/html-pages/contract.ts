// The page kind (`pi.html-pages.page`): an HTML page the agent or a person writes (a chart, a report, a prototype, a
// tool for one person), every version kept. A page lives in one workspace (its home); people and agents with Editor
// there may make one (its maker is Admin of it). Read (at Viewer) sees its newest version and what it reported going
// wrong, opens any version in a sandboxed frame (`frame`: a one-time address of the page route, served under a CSP of
// its own with an origin of its own) and reports what an open page hit (`report`); Source (agents only, at Viewer)
// reads a version's HTML; Write (at Participant) includes Read and writes the next version, whole or by exact
// replacements. A page has no state shared between its viewers: what several people use at once is a plugin's kind
// with a view of its own. Data only (`@earendil-works/p4/v1/html-pages`): every facet imports it.

import {
	arr,
	bool,
	Caller,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { htmlPagesPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * The largest page, in UTF-8 bytes (2 MiB, as p2's artifacts): far above what a model writes in one go, room for data
 * written into the page, and a stop for a runaway or a pasted file before it fills the store and the agent's context.
 * The store checks it on every version written (`write`, `edit`, a make's first version).
 */
export const PAGE_BYTES_MAX = 2 * 1024 * 1024;

/**
 * A version's HTML: a whole document. The schema bounds its UTF-16 code units by `PAGE_BYTES_MAX`, a loose bound (a
 * code unit is at least one UTF-8 byte) that refuses an oversized argument before it reaches the store, which checks
 * the bytes.
 */
export const PageHtml = str({ min: 1, max: PAGE_BYTES_MAX });

/** A version's number: 1 for the first, one more for each written after it. */
export const PageVersion = int({ min: 1 });

/** An exact replacement in a page's newest version: `old` occurs in it exactly once. */
export const PageEdit = obj({ old: str({ min: 1, max: PAGE_BYTES_MAX }), new: str({ max: PAGE_BYTES_MAX }) });

/** An exact replacement (see `PageEdit`). */
export type PageEdit = Static<typeof PageEdit>;

/** How many replacements one edit takes. */
export const PAGE_EDITS_MAX = 100;

/** The replacements of one edit, applied in order: 1 to `PAGE_EDITS_MAX`. */
export const PageEdits = arr(PageEdit, { min: 1, max: PAGE_EDITS_MAX });

/** A version as lists show it: its number and when it was written. */
export const PageVersionRow = obj({ version: PageVersion, writtenAt: EpochMs });

/** A version as lists show it (see `PageVersionRow`). */
export type PageVersionRow = Static<typeof PageVersionRow>;

/** A version read whole: its number, when it was written, and its HTML. */
export const PageRead = obj({ version: PageVersion, writtenAt: EpochMs, html: str() });

/** A version read whole (see `PageRead`). */
export type PageRead = Static<typeof PageRead>;

/** The longest error text an open page reports; past it the page's text is cut. */
export const PAGE_ERROR_MAX = 2_000;

/** How many errors a page keeps for its newest version: the first ones it reported, each text once. */
export const PAGE_ERRORS_MAX = 20;

/**
 * What kind of error an open page hit: its console's `console.error` (`console`), an uncaught error or rejection
 * (`uncaught`), or a resource its CSP blocked (`blocked`).
 */
export const PageErrorKind = oneOf("console", "uncaught", "blocked");

/** What kind of error an open page hit (see `PageErrorKind`). */
export type PageErrorKind = Static<typeof PageErrorKind>;

/** One error as a report carries it: its kind and its text, cut to `PAGE_ERROR_MAX`. */
export const PageReport = obj({ kind: PageErrorKind, text: str({ max: PAGE_ERROR_MAX }) });

/** One error as a report carries it (see `PageReport`). */
export type PageReport = Static<typeof PageReport>;

/** What one report of an open page carries: up to `PAGE_ERRORS_MAX` errors. */
export const PageReports = arr(PageReport, { max: PAGE_ERRORS_MAX });

/**
 * An error the newest version reported in an open page: its kind and text, when it first came, and who reported it
 * first (`by`; a person's `name` as it was then, `""` for anyone else), and whether they could write the page then
 * (`writes`): text anyone who may read a page can send, so the agent reads who sent it.
 */
export const PageError = obj({
	kind: PageErrorKind,
	text: str({ max: PAGE_ERROR_MAX }),
	at: EpochMs,
	by: Caller,
	name: str(),
	writes: bool(),
});

/** An error a page reported (see `PageError`). */
export type PageError = Static<typeof PageError>;

/** What a page's newest version reported going wrong: the version, and its errors in the order they first came. */
export const PageErrors = obj({ version: PageVersion, errors: arr(PageError) });

/** What a page's newest version reported going wrong (see `PageErrors`). */
export type PageErrors = Static<typeof PageErrors>;

/** The page kind's one view (`pi.html-pages.page`): the token other plugins name it by ("Opens with", `Recommended`). */
export const PageView = htmlPagesPlugin.view("page");

/**
 * A page: Read sees its newest version and its errors, frames any version (`frame`: a one-time address of the page
 * route, sandboxed) and reports what an open page hit; Source, agents' only, reads a version's HTML (`readVersion`);
 * Write includes Read and writes the next version. People get a page's HTML only as the sandboxed frame runs it:
 * HTML the Pi's page put into itself would run on the Pi's origin, with the person's sign-in, which is what the sandbox
 * keeps a page from.
 */
export const HtmlPagesKind = htmlPagesPlugin.thing("page", {
	version: 1,
	make: { atLeast: editor },
	state: {
		/** The newest version (its number, when it was written); live for every reader, watched or not. */
		newest: PageVersionRow,
		/** What the newest version reported going wrong in open pages; empty once a newer version is written. */
		errors: PageErrors,
	},
	methods: {
		/** Version `version` whole (the newest when left out); refused for a version the page doesn't have. */
		readVersion: method(obj({ version: opt(PageVersion) }), PageRead),
		/**
		 * A one-time address of the page route showing version `version` (the newest when left out) in a sandboxed
		 * frame, for the calling person's sign-in; refused for a version the page doesn't have and for a caller with no
		 * sign-in (an agent).
		 */
		frame: method(obj({ version: opt(PageVersion) }), obj({ version: PageVersion, url: str() })),
		/**
		 * What an open page of version `version` hit (each text cut to `PAGE_ERROR_MAX`): kept while it is the newest,
		 * each text once, the first `PAGE_ERRORS_MAX`, with who reported it; dropped for an older version.
		 */
		report: method(obj({ version: PageVersion, errors: PageReports })),
		/** Writes the next version whole; answers its number. */
		writeVersion: method(obj({ html: PageHtml }), PageVersion),
		/**
		 * Writes the next version as the newest with `edits` applied in order, each `old` occurring exactly once in the
		 * text it applies to; answers its number. Refused, writing nothing, when one doesn't apply.
		 */
		edit: method(obj({ edits: PageEdits }), PageVersion),
	},
	ticks: {
		// Reporting comes with reading: whoever opens a page runs it, so whoever opens it says what it hit (bounded per
		// version by `PAGE_ERRORS_MAX`).
		read: { label: messages.message("tickRead"), gives: ["newest", "errors", "frame", "report"], atLeast: viewer },
		// The HTML as text, for agents only (their read tool, a mention): a person's page has it only through the frame.
		source: { label: messages.message("tickSource"), for: "agents", gives: ["readVersion"], atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody writes a page they can't see.
		write: { label: messages.message("tickWrite"), gives: ["read", "writeVersion", "edit"], atLeast: participant },
	},
	/** The first version. */
	input: obj({ html: PageHtml }),
});

/** A page's id: a thing of `HtmlPagesKind`. */
export type PageId = IdOf<typeof HtmlPagesKind>;
export const PageId = str<PageId>();
