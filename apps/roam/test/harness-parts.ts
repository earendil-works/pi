// The harness's part and kind-tool registries alone (`pi.harness.parts`, `pi.harness.interface-parts`,
// `pi.harness.kind-tools`), served as the harness's worker facet serves them: for a test's worker without the harness
// (a kind's part or tools read from what its plugin contributed).

import {
	collectedByKey,
	collectedByPlugin,
	defineFacet,
	type FacetHost,
	type PiRoamPrincipal,
	type PluginFacet,
} from "@earendil-works/pi-roam/v1";
import { InterfaceHarnessParts, KindTools, ThingHarnessParts } from "@earendil-works/pi-roam/v1/worker/harness";

/** Serves the parts' and the kind tools' registries on `host`. */
export function serveHarnessParts(host: FacetHost<PiRoamPrincipal>): void {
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

/** The registries alone, as a plugin a test's worker loads. */
export const HARNESS_PARTS: PluginFacet<PiRoamPrincipal> = {
	name: "test.harness-parts",
	facet: defineFacet((host) => serveHarnessParts(host)),
};
