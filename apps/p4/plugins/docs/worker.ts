// The docs plugin on a session's worker: one always-installed extension giving every conversation the `identity`
// section (what the agent is, `identity-section.ts`), and the docs tools in the namespace `docs` (`docs-tools.ts`)
// through the docs tools thing in effect, each while its switch is on (`switchedTools`), with the kind's own make,
// config and switch. Code mode lists the namespace in every request in one line; how to use it comes on demand
// (`api("docs")`).

import { defineFacet } from "@earendil-works/p4/v1";
import { defineExtension } from "@earendil-works/p4/v1/worker";
import { HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/p4/v1/worker/harness";
import { DOCS_SWITCHES, DocsToolsKind } from "./contract.ts";
import { DOCS_DESCRIPTION, DOCS_INSTRUCTIONS, docsTools } from "./docs-tools.ts";
import { IDENTITY } from "./identity-section.ts";
import { docsPlugin } from "./plugin.ts";
import { DOCS_TOOLS } from "./tool-names.ts";

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: docsPlugin.id("agent"), sections: [IDENTITY] })]);
	switchedTools(
		self,
		DocsToolsKind,
		{ name: DOCS_TOOLS, description: DOCS_DESCRIPTION, instructions: DOCS_INSTRUCTIONS },
		docsTools(),
	);
	switchesTools(self, DocsToolsKind, {
		description: "Docs tools: whether the agents at and below their place get the docs tools (`docs`).",
		names: DOCS_SWITCHES,
		seed: "Docs",
	});
});
