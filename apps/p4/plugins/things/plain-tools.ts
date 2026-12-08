// The plain workspace kind's tools for a session's agents (target §6, §8): `p4__things__plain__make` makes a plain
// workspace right below a place where the agents may make one, as the agents (their role there, the kind's `make`),
// Private in its make's commit when asked (`private`).

import { bool, type FacetSelf, obj, opt, str, WorkspaceId } from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { MAKER_NOTE, makeWorkspaceAsAgents, WORKSPACE_FROM } from "./agent-make.ts";
import { answered, defineTool, type SessionObjects } from "./contract.worker.ts";
import { workspaceTools } from "./thing-tools.ts";
import { Plain } from "./workspace.ts";

/** Gives the session's agents Plain's tools (`self`: the things plugin's worker facet's). */
export function plainTools(self: FacetSelf): void {
	workspaceTools(self, Plain, {
		description: "Plain workspaces: make one below a place you have a role in, to hold things and workspaces.",
		tools: ({ here }) => [make(here)],
	});
}

/** `make`: a plain workspace right below `workspace`, Private when asked. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a workspace right below a place (${WORKSPACE_FROM}; a session holds none). \`private: true\` makes ` +
			`it Private: people from above don't see it. Answers \`{ workspace }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: WorkspaceId, name: str({ min: 1, max: 200 }), private: opt(bool()) }),
		structuredOutputSchema: obj({ workspace: WorkspaceId }),
		execute: async ({ workspace, name, ...input }, _api, context) =>
			answered({
				workspace: await chord(
					(ctx) => makeWorkspaceAsAgents(here, workspace, Plain, { name, input }, ctx),
					context,
				),
			}),
	});
}
