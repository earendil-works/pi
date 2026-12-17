// The harness plugin on a session's worker (target §6, §19).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { serveAgentTools, WORKSPACE_TOOLS } from "./agent-tools.ts";
import { CodemodeKind } from "./codemode-kind.ts";
import { codemodeTools } from "./codemode-tools.ts";
import { onlyContribution, pluginsByName, runSettings } from "./compose.ts";
import { HarnessPlugins, HarnessSettings, HeldThings, SessionHarness, SessionSettings } from "./contract.worker.ts";
import { serveInputs } from "./inputs.ts";
import { PLACES_SWITCHES, PlacesToolsKind } from "./places-kind.ts";
import { harnessPlugin } from "./plugin.ts";
import { harnessRuntime } from "./runtime.ts";
import { serveShownThings } from "./shown-things.ts";
import { thingHarness } from "./thing-harness.ts";
import { serveThingParts } from "./thing-parts.ts";
import { switchesTools } from "./tool-switches-worker.ts";

/** Code mode's part: none. Its things are held for the runtime, which reads the nearest (`codemode-choice.ts`). */
const NO_PART = {};

export default defineFacet((host, self) => {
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
	thingHarness(self, CodemodeKind, () => NO_PART);
	codemodeTools(self);
	switchesTools(self, PlacesToolsKind, {
		description: `Places and things tools: which tools of \`${WORKSPACE_TOOLS}\` the agents at and below their place get.`,
		names: PLACES_SWITCHES,
		seed: "Places and things",
	});
});
