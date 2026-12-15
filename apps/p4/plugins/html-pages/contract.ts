// The page kind (`pi.html-pages.page`, `@earendil-works/p4/v1/html-pages`): an HTML page, every version kept.
// A page has no state shared between its viewers: what several people use at once is a plugin's kind with a view of
// its own. Whoever may write a page sees who has it open (one row per open frame) and runs code in one of those frames;
// a frame sends a value to the main agent of the session the page lives in (`pi.send`), by the person who has it
// open. Data only: every facet imports it.

import {
	arr,
	bool,
	Caller,
	described,
	EpochMs,
	editor,
	type IdOf,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	type Static,
	str,
	union,
	unknown,
	viewer,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { htmlPagesPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * The largest page, in UTF-8 bytes (2 MiB): far above what a model writes in one go, room for data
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
export const HtmlPagesKindV1 = htmlPagesPlugin.thing("page", {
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

/** One open frame of a page: an id its view mints for each version it loads, never reused. */
export const ViewerId = str({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });

/**
 * One open frame of a page as `viewers` lists it: its id, who has it open (a person's `name` as signed in), the version
 * it shows, its size in CSS pixels, whether its tab is in front, and since when it is open.
 */
export const PageViewerRow = obj({
	viewer: described(ViewerId, "The open frame: what run takes as `viewer`."),
	by: described(Caller, "Who has it open."),
	name: described(str(), "Their name as signed in."),
	version: described(PageVersion, "The version the frame shows."),
	width: described(int({ min: 0 }), "The frame's width in CSS pixels."),
	height: described(int({ min: 0 }), "The frame's height in CSS pixels."),
	visible: described(bool(), "Whether its tab is in front now: a tab behind may not answer run in time."),
	since: described(EpochMs, "When the frame opened."),
});

/** One open frame of a page (see `PageViewerRow`). */
export type PageViewerRow = Static<typeof PageViewerRow>;

/** The longest code `run` takes, in UTF-16 code units. */
export const RUN_CODE_MAX = 256 * 1024;

/** The longest answer a frame gives to `run`, as JSON text: a screenshot as a data URL fits. */
export const RUN_VALUE_MAX = 1024 * 1024;

/** How long `run` waits for a frame's answer when the caller names no time, and the longest it may name. */
export const RUN_WAIT_MS = 10_000;
export const RUN_WAIT_MAX_MS = 60_000;

/** The code `run` runs: the body of an async function. */
export const RunCode = described(
	str({ min: 1, max: RUN_CODE_MAX }),
	"The body of an async function, run in the page: `return` gives the answer's value (through JSON).",
);

/** How long `run` waits for the frame's answer, in milliseconds. */
export const RunWait = described(
	int({ min: 100, max: RUN_WAIT_MAX_MS }),
	`How long to wait for the frame's answer, in milliseconds (default ${RUN_WAIT_MS}, at most ${RUN_WAIT_MAX_MS}).`,
);

/** What `run` takes: the frame, the body of an async function to run in it, and how long to wait for its answer. */
export const RunArgs = obj({
	viewer: described(ViewerId, "The open frame to run it in: a row's `viewer` from viewers."),
	code: RunCode,
	waitMs: opt(RunWait),
});

/** What `run` answers: the value the code returned (as JSON gives it back), or what it threw. */
export const RunAnswer = union([
	obj({ ok: lit(true), value: described(unknown(), "What the code returned, through JSON.") }),
	obj({ ok: lit(false), error: described(str(), "What it threw, or why the frame didn't answer.") }),
]);

/** What `run` answers (see `RunAnswer`). */
export type RunAnswer = Static<typeof RunAnswer>;

/** Code a frame is asked to run: the ask's id and the code. */
export const PageAsk = obj({ id: str({ min: 1, max: 64 }), code: str({ max: RUN_CODE_MAX }) });

/** Code a frame is asked to run (see `PageAsk`). */
export type PageAsk = Static<typeof PageAsk>;

/** What a frame answers to an ask: its JSON text, or the error's text. */
export const PageAskAnswer = obj({
	id: str({ min: 1, max: 64 }),
	ok: bool(),
	json: opt(str({ max: RUN_VALUE_MAX })),
	error: opt(str({ max: PAGE_ERROR_MAX })),
});

/** What a frame answers to an ask (see `PageAskAnswer`). */
export type PageAskAnswer = Static<typeof PageAskAnswer>;

/** A frame's size in CSS pixels and whether its tab is in front. */
export const PageSeen = obj({ width: int({ min: 0 }), height: int({ min: 0 }), visible: bool() });

/** A frame's size and whether its tab is in front (see `PageSeen`). */
export type PageSeen = Static<typeof PageSeen>;

/** The longest value `pi.send` sends, as JSON text. */
export const SEND_MAX = 64 * 1024;

/**
 * What a frame sends to the agent of the session the page lives in (`pi.send`): the version it shows, the value as JSON
 * text, and an id the frame chose (a retried send with the same id is taken once).
 */
export const SendArgs = obj({
	version: PageVersion,
	json: str({ min: 1, max: SEND_MAX }),
	requestId: str({ min: 1, max: 200 }),
});

/**
 * What a page's frame sent (`pi.send`), as the transcript draws it: the page, its name then and the version the frame
 * showed, and the value as JSON text. Placed as an input by the person who sent it (the harness keeps the author
 * beside it); the main agent reads it as their message. A changed shape is a new entry kind.
 */
export type PageSendData = {
	readonly page: string;
	readonly name: string;
	readonly version: number;
	readonly json: string;
};

/** A page's send in a session's transcript (see `PageSendData`). */
export const PageSend = htmlPagesPlugin.entry<PageSendData>("send");

/**
 * One open frame of a page, on the server: each frame its view loads holds one, with an id of its own, while it is
 * open, and that hold is what `viewers` lists (Chord's presence: a closed tab or a dropped link takes it out). It
 * carries the code `run` asks it to run (`asks`), and takes the frame's size (`seen`) and its answers (`answer`).
 * Admitted for a person who may read the page.
 */
export const PageViewer = htmlPagesPlugin.remote("viewer", {
	version: 1,
	params: { workspace: WorkspaceId, page: str(), version: PageVersion, viewer: ViewerId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { asks: arr(PageAsk) },
	methods: { seen: method(PageSeen), answer: method(PageAskAnswer) },
});

/**
 * Version 2: who has a page open now (`viewers`, Write) and code run in one of their frames (`run`, Write: whoever may
 * write the page runs code in every frame of it anyway); a frame sends a value to the agent of the session the page
 * lives in (`send`, Read).
 */
export const HtmlPagesKind = HtmlPagesKindV1.evolve((e) =>
	e
		.addState("viewers", arr(PageViewerRow))
		.addMethod("run", RunArgs, RunAnswer)
		.addMethod("send", SendArgs, nul())
		.changeTick("read", { gives: ["newest", "errors", "frame", "report", "send"] })
		.changeTick("write", { gives: ["read", "writeVersion", "edit", "viewers", "run"] }),
);

/** A page's id: a thing of `HtmlPagesKind`. */
export type PageId = IdOf<typeof HtmlPagesKind>;
export const PageId = str<PageId>();
