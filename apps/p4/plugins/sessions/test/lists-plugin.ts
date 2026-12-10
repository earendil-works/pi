// A sidebar's plugin as the sessions' list tests load it (target §20, "Sessions in lists"): its own pin mark
// (`test.pinned`) and two Selections over sessions, the active ones anywhere below (working or failed, unread for the
// viewer, or pinned) and those right in a workspace, each newest first. Nothing of it is the sessions plugin's: what
// any sidebar writes with the things layer's helpers, `ReadAt` and `SessionSummary`.

import {
	bool,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	plugin,
	type SelectionSpec,
} from "@earendil-works/p4/v1";
import { serveMarks, serveSelections } from "@earendil-works/p4/v1/server";
import { anyOf, attention, marked, unread } from "../../../src/things/selection-spec.ts";
import { ReadAt, SessionSummary, SessionWorkspace } from "../contract.ts";

const testNames = plugin("test");

/** The sidebar's pins: its own mark. */
export const Pinned = testNames.mark("pinned", bool(), false);

/** The newest activity first. */
const NEWEST: SelectionSpec["sort"] = [{ by: "touchedAt", dir: "desc" }];

/** The sessions anywhere below that ask for the viewer: working or failed, unread for them, or pinned. */
export const ActiveSessions = testNames.selection("active-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(
		attention("working", "failed"),
		unread(ReadAt, SessionSummary.field("answeredAt")),
		marked(Pinned, true),
	),
	sort: NEWEST,
});

/** The sessions right in a workspace. */
export const ProjectSessions = testNames.selection("project-sessions", {
	kinds: [SessionWorkspace],
	depth: "here",
	sort: NEWEST,
});

/** The sidebar's plugin: its mark and its Selections registered. */
export const LISTS: PluginFacet<P4Principal> = {
	name: "p4-test-session-lists",
	facet: defineFacet((host) => {
		serveMarks(host, [Pinned]);
		serveSelections(host, [ActiveSessions, ProjectSessions]);
	}),
};
