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
	nul,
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

/** Version 1's error: its text and when it first came (`PageError` since version 2 also says its kind and reporter). */
const PageErrorV1 = obj({ text: str({ max: PAGE_ERROR_MAX }), at: EpochMs });

/**
 * Version 1 of the page, as it shipped: Read read a version's HTML; no frame; errors were texts alone. Exported for the
 * test of its holders (a page or worker not reloaded yet), which the server serves through `accepts`.
 */
export const HtmlPagesKindV1 = htmlPagesPlugin.thing("page", {
	version: 1,
	make: { atLeast: editor },
	state: {
		newest: PageVersionRow,
		errors: obj({ version: PageVersion, errors: arr(PageErrorV1) }),
	},
	methods: {
		readVersion: method(obj({ version: opt(PageVersion) }), PageRead),
		report: method(
			obj({ version: PageVersion, errors: arr(str({ max: PAGE_ERROR_MAX }), { max: PAGE_ERRORS_MAX }) }),
		),
		writeVersion: method(obj({ html: PageHtml }), PageVersion),
		edit: method(obj({ edits: PageEdits }), PageVersion),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["newest", "errors", "readVersion", "report"],
			atLeast: viewer,
		},
		write: { label: messages.message("tickWrite"), gives: ["read", "writeVersion", "edit"], atLeast: participant },
	},
	input: obj({ html: PageHtml }),
});

/**
 * A page (version 2): Read sees its newest version and its errors, frames any version (`frame`: a one-time address of
 * the page route, sandboxed) and reports what an open page hit (each error with its kind; the server adds who reported
 * it); Source, agents' only, reads a version's HTML (`readVersion`); Write includes Read and writes the next version.
 * People get a page's HTML only as the sandboxed frame runs it: HTML the Pi's page put into itself would run on the Pi's
 * origin, with the person's sign-in, which is what the sandbox keeps a page from. Version 2 added `frame` and Source
 * (moving `readVersion` there from Read), errors' kind and reporter, and report's kinds.
 */
export const HtmlPagesKind = HtmlPagesKindV1.evolve(
	(e) =>
		e
			.state("errors", PageErrors)
			.method("report", obj({ version: PageVersion, errors: PageReports }), nul())
			.addMethod("frame", obj({ version: opt(PageVersion) }), obj({ version: PageVersion, url: str() }))
			.addTick("source", { label: messages.message("tickSource"), gives: ["readVersion"] })
			.changeTick("read", { gives: ["newest", "errors", "frame", "report"] }),
	{ for: { source: "agents" }, atLeast: { source: viewer } },
);

/** A page's id: a thing of `HtmlPagesKind`. */
export type PageId = IdOf<typeof HtmlPagesKind>;
export const PageId = str<PageId>();
