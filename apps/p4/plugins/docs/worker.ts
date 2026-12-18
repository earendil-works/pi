// The docs plugin on a session's worker: one always-installed extension giving every conversation the `identity`
// section (what the agent is, `identity-section.ts`), and the docs tools (`docs-tools.ts`) through the docs tools thing
// in effect, each while its switch is on (`switchedTools`), in the kind's namespace `pi__docs__tools` with its own make,
// config and switch. Code mode lists the namespace in every request in one line; how to use it comes on demand
// (`api("pi__docs__tools")`).

import { defineFacet } from "@earendil-works/p4/v1";
import { defineExtension } from "@earendil-works/p4/v1/worker";
import { HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/p4/v1/worker/harness";
import { DOCS_SWITCHES, DocsToolsKind } from "./contract.ts";
import { DOCS_DESCRIPTION, DOCS_INSTRUCTIONS, docsTools } from "./docs-tools.ts";
import { IDENTITY } from "./identity-section.ts";
import { docsPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: docsPlugin.id("agent"), sections: [IDENTITY] })]);
	switchedTools(self, DocsToolsKind, docsTools());
	switchesTools(self, DocsToolsKind, {
		description: `${DOCS_DESCRIPTION} Its switches: make, config, switch.`,
		instructions: DOCS_INSTRUCTIONS,
		names: DOCS_SWITCHES,
		seed: "Docs",
	});
});
