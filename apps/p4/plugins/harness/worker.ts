// The harness plugin on a session's worker (target §6, §19): it serves the harness's registries (the always-installed
// extensions, Durable's run settings, the session's inputs: the holding and the settings, and the open harness) and the
// one host-lifetime object that runs Durable for the session's agent (`runtime.ts`).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import {
	HarnessPlugins,
	HarnessSettings,
	HeldThings,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/p4/v1/worker";
import { onlyContribution, pluginsByName, runSettings } from "./compose.ts";
import { harnessPlugin } from "./plugin.ts";
import { harnessRuntime } from "./runtime.ts";

export default defineFacet((host) => {
	host.serve(HarnessPlugins, { compose: pluginsByName });
	host.serve(HarnessSettings, { compose: runSettings });
	host.serve(HeldThings, { compose: onlyContribution });
	host.serve(SessionSettings, { compose: onlyContribution });
	// The harness object is the one contributor.
	host.serve(SessionHarness, { compose: (table) => table[0]?.value });
	contribute(host, harnessPlugin.id("runtime"), harnessRuntime);
});
