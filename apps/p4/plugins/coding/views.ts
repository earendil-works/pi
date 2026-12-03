// The coding app's Selections (target §20, "Sessions in lists"): shared by the server (registers them) and the page
// (names them). Active: the sessions anywhere below Coding that are working, failed or unread for the reader, newest
// activity first, at the top of the rail (D815).

import {
	anyOf,
	attention,
	defineSelection,
	ReadAt,
	SessionSummary,
	SessionWorkspace,
	unread,
} from "@earendil-works/p4/v1";

/** The sessions below Coding that are working, failed or unread for the reader, newest activity first. */
export const ActiveSessions = defineSelection("coding.active-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(attention("working", "failed"), unread(ReadAt, SessionSummary.field("answeredAt"))),
	sort: [{ by: "touchedAt", dir: "desc" }],
});
