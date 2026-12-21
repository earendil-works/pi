// A place for a session's agents: `make` makes one right below a place where the agents may make one, as the agents
// (their role there, the kind's `make`), Private in its make's commit when asked.

import { bool, defineFacet, obj, opt, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeWorkspaceAsAgents,
	type SessionObjects,
	WORKSPACE_FROM,
	workspaceTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Place } from "./contract.ts";

export default defineFacet((_host, self) => {
	workspaceTools(self, Place, {
		description: "Places: make one below a place you have a role in, to hold things and workspaces.",
		tools: ({ here }) => [make(here)],
	});
});

/** `make`: a place right below `workspace`, Private when asked. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a place right below a place (${WORKSPACE_FROM}). \`private: true\` makes it Private: people from ` +
			`above don't see it. Answers \`{ workspace }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: WorkspaceId, name: str({ min: 1, max: 200 }), private: opt(bool()) }),
		structuredOutputSchema: obj({ workspace: WorkspaceId }),
		execute: async ({ workspace, name, ...input }, _api, context) =>
			answered({
				workspace: await chord(
					(ctx) => makeWorkspaceAsAgents(here, workspace, Place, { name, input }, ctx),
					context,
				),
			}),
	});
}
