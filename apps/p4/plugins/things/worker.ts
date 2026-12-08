// The things plugin on a session's worker: the registries the harness reads there, `pi.things.harness-parts` (each
// kind, with its part, by kind name), `pi.things.interface-harness-parts` (the interface-wide parts, by interface name)
// and `pi.things.kind-tools` (each acting kind's tools, by kind name); and its own extension, installed in every
// conversation: `things`, `workspaces` and where the session is (`agent-tools.ts`); Plain's tools (`plain-tools.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveAgentTools } from "./agent-tools.ts";
import { collectedByKey, collectedByPlugin } from "./collect.ts";
import { plainTools } from "./plain-tools.ts";
import { InterfaceHarnessParts, ThingHarnessParts } from "./thing-harness.ts";
import { KindTools } from "./thing-tools.ts";

export default defineFacet((host, self) => {
	host.serve(ThingHarnessParts, {
		compose: (table, { report }) => collectedByKey(table, (part) => part.kind, report),
	});
	host.serve(InterfaceHarnessParts, {
		compose: (table, { report }) => collectedByPlugin(table, (part) => part.interface.name, report),
	});
	host.serve(KindTools, {
		compose: (table, { report }) => collectedByKey(table, (entry) => entry.kind, report),
	});
	serveAgentTools(host);
	plainTools(self);
});
