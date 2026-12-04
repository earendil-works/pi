// The lists probe's Selections (`useSelection`'s cases in `lists-page.test.ts`): the plain workspaces right in a
// workspace touched after the screen's `since`, by name, and every plain workspace below one grouped by where it is; two workspace kinds for children of more than one kind, and a
// session kind for the agents picker. Registered by the probe's server facet, named by its page.

import { defineSelection, defineWorkspace, obj, Plain, touchedSince } from "@earendil-works/p4/v1";

/** Two workspace kinds for children of more than one kind (served by the probe's server facet). */
export const Beta = defineWorkspace("lists-probe.beta", { leaf: false, makers: "people", input: obj({}) });
export const Alpha = defineWorkspace("lists-probe.alpha", { leaf: false, makers: "people", input: obj({}) });

/** A session's shape for the agents picker (`useAgentsPicker`): a leaf whose named agent is put in at its make. */
export const ProbeSession = defineWorkspace("lists-probe.session", {
	leaf: true,
	agent: true,
	makers: "anyone",
	input: obj({}),
});

/** Every plain workspace below a workspace, grouped by where it is, by name: a list ordered by place. */
export const ByPlace = defineSelection("lists-probe.by-place", {
	kinds: [Plain],
	depth: "below",
	group: "where",
	sort: [{ by: "name", dir: "asc" }],
});

/** The plain workspaces right in a workspace touched after the screen's `since`, by name. */
export const Recent = defineSelection("lists-probe.recent", {
	kinds: [Plain],
	depth: "here",
	where: touchedSince(),
	sort: [{ by: "name", dir: "asc" }],
});
