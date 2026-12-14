// The harness plugin on a session's worker (target §6, §19): it serves the harness's registries (the always-installed
// extensions, Durable's run settings, the session's inputs: the holding and the settings, and the open harness) and the
// one host-lifetime object that runs Durable for the session's agent (`runtime.ts`); the registries the kinds' parts
// and tools come in (`thing-parts.ts`), and its own extension of things tools for the agents: what is in the session,
// the places they may work in, open, rename and remove (`agent-tools.ts`).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { serveAgentTools } from "./agent-tools.ts";
import { onlyContribution, pluginsByName, runSettings } from "./compose.ts";
import { HarnessPlugins, HarnessSettings, HeldThings, SessionHarness, SessionSettings } from "./contract.worker.ts";
import { harnessPlugin } from "./plugin.ts";
import { harnessRuntime } from "./runtime.ts";
import { serveThingParts } from "./thing-parts.ts";

export default defineFacet((host) => {
	host.serve(HarnessPlugins, { compose: pluginsByName });
	host.serve(HarnessSettings, { compose: runSettings });
	host.serve(HeldThings, { compose: onlyContribution });
	host.serve(SessionSettings, { compose: onlyContribution });
	// The harness object is the one contributor.
	host.serve(SessionHarness, { compose: (table) => table[0]?.value });
	contribute(host, harnessPlugin.id("runtime"), harnessRuntime);
	serveThingParts(host);
	serveAgentTools(host);
});
