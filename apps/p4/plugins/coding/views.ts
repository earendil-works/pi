// The coding app's Selections (target §20, "Sessions in lists"): shared by the server (registers them) and the page
// (names them). Active: the sessions anywhere below the rail's root that are working, failed or unread for the reader,
// newest activity first, at the top of the rail.

import { anyOf, attention, ReadAt, SessionSummary, SessionWorkspace, unread } from "@earendil-works/p4/v1";
import { codingPlugin } from "./plugin.ts";

/** The sessions below a workspace that are working, failed or unread for the reader, newest activity first. */
export const ActiveSessions = codingPlugin.selection("active-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(attention("working", "failed"), unread(ReadAt, SessionSummary.field("answeredAt"))),
	sort: [{ by: "touchedAt", dir: "desc" }],
});
