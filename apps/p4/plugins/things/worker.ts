// The things plugin on a session's worker: the registries the harness reads there,
// `p4.things.harness-parts` (each kind, with its part, by kind name), `p4.things.held-kinds` (the kinds held without
// a part, by kind name) and `p4.things.interface-harness-parts` (the interface-wide parts, by interface name).

import { defineFacet } from "@earendil-works/p4/v1";
import { collectedByKey, collectedByPlugin } from "./collect.ts";
import { HeldKinds, InterfaceHarnessParts, ThingHarnessParts } from "./thing-harness.ts";

export default defineFacet((host) => {
	host.serve(ThingHarnessParts, {
		compose: (table, { report }) => collectedByKey(table, (part) => part.kind, report),
	});
	host.serve(HeldKinds, { compose: (table, { report }) => collectedByKey(table, (held) => held.kind, report) });
	host.serve(InterfaceHarnessParts, {
		compose: (table, { report }) => collectedByPlugin(table, (part) => part.interface.name, report),
	});
});
