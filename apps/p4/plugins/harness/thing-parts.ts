// The registries the kinds' plugins give the harness their parts and tools in (`thingHarness`, `thingTools`):
// `pi.harness.parts` (each kind, with its part, by kind name), `pi.harness.interface-parts` (the interface-wide parts,
// by interface name) and `pi.harness.kind-tools` (each acting kind's tools, by kind name). The harness's worker facet
// serves them; a test serves them alone with this file's facet.

import {
	collectedByKey,
	collectedByPlugin,
	defineFacet,
	type FacetHost,
	type P4Principal,
} from "@earendil-works/p4/v1";
import { InterfaceHarnessParts, ThingHarnessParts } from "./thing-harness.ts";
import { KindTools } from "./thing-tools.ts";

/** Serves the parts' and the kind tools' registries on `host`. */
export function serveThingParts(host: FacetHost<P4Principal>): void {
	host.serve(ThingHarnessParts, {
		compose: (table, { report }) => collectedByKey(table, (part) => part.kind, report),
	});
	host.serve(InterfaceHarnessParts, {
		compose: (table, { report }) => collectedByPlugin(table, (part) => part.interface.name, report),
	});
	host.serve(KindTools, {
		compose: (table, { report }) => collectedByKey(table, (entry) => entry.kind, report),
	});
}

/** The registries alone, as a facet (a test's worker without the harness). */
export default defineFacet((host) => serveThingParts(host));
