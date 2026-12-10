// The lists probe's Selections (`useSelection`'s cases in `lists-page.test.ts`): the places (the places test plugin's
// workspaces) right in a workspace, by name (all, or those touched within the last hour), and every place below one
// grouped by where it is; two workspace kinds for children of more than one kind, and a session kind for the agents
// picker. Registered by the probe's server facet, named by its page.

import { obj } from "@earendil-works/p4/v1";
import { touchedWithin } from "../../../src/things/selection-spec.ts";
import { Place } from "../places/contract.ts";
import { listsProbePlugin } from "./plugin.ts";

/** Two workspace kinds for children of more than one kind (served by the probe's server facet). */
export const Beta = listsProbePlugin.workspace("beta", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});
export const Alpha = listsProbePlugin.workspace("alpha", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});

/** A session's shape for the agents picker (`useAgentsPicker`): a leaf whose named agent is put in at its make. */
export const ProbeSession = listsProbePlugin.workspace("session", {
	make: { atLeast: "editor" },
	leaf: true,
	agent: true,
	input: obj({}),
});

/** Every place below a workspace, grouped by where it is, by name: a list ordered by place. */
export const ByPlace = listsProbePlugin.selection("by-place", {
	kinds: [Place],
	depth: "below",
	group: "where",
	sort: [{ by: "name", dir: "asc" }],
});

/** The places right in a workspace, by name. */
export const Here = listsProbePlugin.selection("here", {
	kinds: [Place],
	depth: "here",
	sort: [{ by: "name", dir: "asc" }],
});

/** The places right in a workspace touched within the last hour, by name. */
export const Recent = listsProbePlugin.selection("recent", {
	kinds: [Place],
	depth: "here",
	where: touchedWithin(60 * 60 * 1000),
	sort: [{ by: "name", dir: "asc" }],
});
