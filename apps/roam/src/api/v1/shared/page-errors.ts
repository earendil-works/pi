// Errors Pi's own page hit while it ran (target §21, "Plugins"), as data: what a page's code threw while rendering,
// in an event handler or a promise nobody awaited, and what it reported (`reportError`), each attributed on the server
// to the plugin whose script threw it. The base keeps them (`ServerRuntime.plugins.pageErrors`); the control plugin
// shows them to the owner and its agents.

import { arr, bool, int, nul, obj, oneOf, type Static, str, union } from "@earendil-works/chord";
import { Caller } from "../../../things/contract.ts";
import { EpochMs, PluginPath } from "./ids.ts";

/**
 * How a page hit an error: a component threw while rendering (`render`: caught by a boundary or not), code threw
 * outside rendering and nothing caught it (`uncaught`: an event handler, a timer), a promise nobody awaited rejected
 * (`rejection`), or page code reported it (`reported`: `reportError`, the error it caught).
 */
export const PageErrorKind = oneOf("render", "uncaught", "rejection", "reported");

/** How a page hit an error (see `PageErrorKind`). */
export type PageErrorKind = Static<typeof PageErrorKind>;

/**
 * An error pages hit, one per plugin, kind, message and place: its number (rising: the newest highest), the plugin
 * whose script threw it (the first frame in a plugin's script; `null`: no frame was, the page's own), its kind, its
 * message (`reported`: the reporter's words, then the error's), where in the plugin's files it was thrown
 * (`web.tsx:41:22`; `null`: not mapped), the component whose rendering threw (the innermost of that plugin's in React's
 * component stack, by its source name; `null`: none), its stack mapped to the plugins' files (at most 20 lines), how
 * often pages hit it and in how many pages (at most `PAGE_ERROR_PAGES` counted), when first and last, and who sent it
 * first (`by`; a person's `name` as it was then; whether they were an owner then): every signed-in person's page reports,
 * so the text is theirs, and the agents read who sent it.
 */
export const PageError = obj({
	id: int({ min: 1 }),
	plugin: union([nul(), PluginPath]),
	kind: PageErrorKind,
	message: str(),
	where: union([nul(), str()]),
	component: union([nul(), str()]),
	stack: arr(str()),
	count: int({ min: 1 }),
	pages: int({ min: 1 }),
	first: EpochMs,
	last: EpochMs,
	by: Caller,
	name: str(),
	owner: bool(),
});

/** An error pages hit (see `PageError`). */
export type PageError = Static<typeof PageError>;

/** How many pages an error counts at most: past it, more pages hitting it change its count only. */
export const PAGE_ERROR_PAGES = 100;
