// The registries the kinds' plugins give the harness their parts and tools in (`thingHarness`, `thingTools`).
// The harness's worker facet serves them; a test serves them alone with this file's facet.

import {
	collectedByKey,
	collectedByPlugin,
	defineFacet,
	type FacetHost,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { InterfaceHarnessParts, ThingHarnessParts } from "./thing-harness.ts";
import { KindTools } from "./thing-tools.ts";

/** Serves the parts' and the kind tools' registries on `host`. */
export function serveThingParts(host: FacetHost<PiRoamPrincipal>): void {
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
