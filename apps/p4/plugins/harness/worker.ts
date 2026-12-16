// The harness plugin on a session's worker (target §6, §19).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { serveAgentTools } from "./agent-tools.ts";
import { onlyContribution, pluginsByName, runSettings } from "./compose.ts";
import { HarnessPlugins, HarnessSettings, HeldThings, SessionHarness, SessionSettings } from "./contract.worker.ts";
import { serveInputs } from "./inputs.ts";
import { harnessPlugin } from "./plugin.ts";
import { harnessRuntime } from "./runtime.ts";
import { serveShownThings } from "./shown-things.ts";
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
	serveInputs(host);
	serveShownThings(host);
});
