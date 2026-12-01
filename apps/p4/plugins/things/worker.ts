// The things plugin on a session's worker: the registry the harness reads there, `things.harness-parts` (each kind's
// part, by kind name).

import { defineFacet } from "@earendil-works/p4/v1";
import { collectedByKey } from "./collect.ts";
import { ThingHarnessParts } from "./thing-harness.ts";

export default defineFacet((host) => {
	host.serve(ThingHarnessParts, {
		compose: (table, { report }) => collectedByKey(table, (part) => part.kind, report),
	});
});
