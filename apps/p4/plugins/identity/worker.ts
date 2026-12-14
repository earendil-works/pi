// The identity plugin on a session's worker: one always-installed extension giving every conversation the `identity`
// section (what the agent is, `identity-section.ts`) and the docs tools in the namespace `docs` (`docs-tools.ts`),
// which code mode lists in every request in one line; how to use them comes on demand (`api("docs")`).

import { defineFacet } from "@earendil-works/p4/v1";
import { defineExtension } from "@earendil-works/p4/v1/worker";
import { HarnessPlugins } from "@earendil-works/p4/v1/worker/harness";
import { DOCS_DESCRIPTION, DOCS_INSTRUCTIONS, docsTools } from "./docs-tools.ts";
import { IDENTITY } from "./identity-section.ts";
import { identityPlugin } from "./plugin.ts";
import { DOCS_TOOLS } from "./tool-names.ts";

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: identityPlugin.id("identity"),
			namespace: { name: DOCS_TOOLS, description: DOCS_DESCRIPTION, instructions: DOCS_INSTRUCTIONS },
			sections: [IDENTITY],
			tools: docsTools(),
		}),
	]);
});
