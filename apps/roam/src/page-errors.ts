// `pi.page-errors` (target §21, "Plugins"): where a signed-in person's page tells the server the errors it hit while it
// ran (`PageErrorKind`), as raw frames: the server maps them to the plugins' files and keeps them for the owner and
// the agents (`page-errors-store.ts`). The base declares and serves it (`page-errors-server.ts`) and its page entry
// calls it (`web/page-errors.ts`); no plugin uses it. Data only: the page bundle imports it.

import { arr, bool, int, method, nul, obj, remote, type Static, str, union } from "@earendil-works/chord";
import { PageErrorKind, Server } from "@earendil-works/pi-roam/v1";

/** How long a message a page sends is at most, in UTF-16 code units: the page cuts a longer one. */
export const PAGE_MESSAGE_MAX = 2_000;

/** How many frames of a stack a page sends at most: its innermost. */
export const PAGE_FRAMES_MAX = 20;

/** How many frames of React's component stack a page sends at most: its innermost. */
export const PAGE_COMPONENTS_MAX = 10;

/** How many new errors one report carries at most, and how many counts. */
export const PAGE_REPORT_ERRORS_MAX = 20;
export const PAGE_REPORT_COUNTS_MAX = 100;

/** The longest function name and script URL a frame holds: a page leaves out a frame past them. */
export const PAGE_FN_MAX = 256;
export const PAGE_URL_MAX = 2_048;

/** A frame of a page's stack as the browser names it: its function (`""`: none), its script's URL, line and column. */
export const PageFrame = obj({
	fn: str({ max: PAGE_FN_MAX }),
	url: str({ max: PAGE_URL_MAX }),
	line: int({ min: 0 }),
	column: int({ min: 0 }),
});

/** A frame of a page's stack (see `PageFrame`). */
export type PageFrame = Static<typeof PageFrame>;

/**
 * An error new to the page: its kind, its message, its stack's frames and React's component stack (render errors; the
 * innermost first), and how often the page hit it before the report.
 */
export const PageErrorReport = obj({
	kind: PageErrorKind,
	message: str({ max: PAGE_MESSAGE_MAX }),
	frames: arr(PageFrame, { max: PAGE_FRAMES_MAX }),
	components: arr(PageFrame, { max: PAGE_COMPONENTS_MAX }),
	count: int({ min: 1 }),
});

/** An error new to the page (see `PageErrorReport`). */
export type PageErrorReport = Static<typeof PageErrorReport>;

/**
 * More hits of an error the page reported before, named as the page keys it: its kind, message and first frame
 * (`null`: its stack named none).
 */
export const PageErrorCount = obj({
	kind: PageErrorKind,
	message: str({ max: PAGE_MESSAGE_MAX }),
	frame: union([nul(), PageFrame]),
	count: int({ min: 1 }),
});

/** More hits of an error the page reported before (see `PageErrorCount`). */
export type PageErrorCount = Static<typeof PageErrorCount>;

/** One page's report: the page (an id it makes once), its new errors, its counts, and how many errors it dropped. */
export const PageErrorsReport = obj({
	page: str({ min: 1, max: 64 }),
	errors: arr(PageErrorReport, { max: PAGE_REPORT_ERRORS_MAX }),
	counts: arr(PageErrorCount, { max: PAGE_REPORT_COUNTS_MAX }),
	dropped: int({ min: 0 }),
});

/** One page's report (see `PageErrorsReport`). */
export type PageErrorsReport = Static<typeof PageErrorsReport>;

/**
 * Every signed-in person's page's reports of the errors it hit (anyone's page may break where only they look): text
 * anyone signed in can send, so the server keeps who sent it and whether they are an owner (the admission, live), and
 * bounds each reporter. People only: an agent's or the server's principal is refused.
 */
export const PageErrors = remote("pi.page-errors", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ owner: bool() }),
	methods: {
		/** The page's errors since its last report: new ones, more hits of known ones, how many it dropped. */
		report: method(PageErrorsReport, nul()),
	},
});
