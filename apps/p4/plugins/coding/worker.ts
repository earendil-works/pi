// The coding plugin on a session's worker: the project kind's tools for the agents (target §6, §8). `make` makes a
// project right below a place where the agents may make one (as its kind's `make` says), as the agents, Private in its
// make's commit when asked (`private`).

import { agentTool, bool, defineFacet, FolderPath, obj, opt, str, Workspace, WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ModelChoiceOrNull } from "@earendil-works/p4/v1/sessions";
import { chord } from "@earendil-works/p4/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeWorkspaceAsAgents,
	type SessionObjects,
	WORKSPACE_FROM,
	workspaceTools,
} from "@earendil-works/p4/v1/worker/harness";
import { Project } from "./contract.ts";

export default defineFacet((_host, self) => {
	workspaceTools(self, Project, {
		description: "Projects: a folder on a machine that its sessions start in.",
		tools: ({ here }) => [make(here)],
	});
});

/** `make`: a project right below `workspace`, Private when asked. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a project right below a place (${WORKSPACE_FROM}): ` +
			"`folder` its start folder (a full path), `machine` the machine it is on (a row's `thing` from " +
			`${agentTool(Workspace.name, "things")}({ kind: "pi__environments__machine" }); this device when left out), ` +
			"`model` what its sessions start with (the nearest session defaults' when left out); `private: true` makes it " +
			`Private: people from above don't see it. Answers \`{ workspace }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			folder: FolderPath,
			machine: opt(str<MachineId>({ min: 1, max: 200 })),
			model: opt(ModelChoiceOrNull),
			private: opt(bool()),
		}),
		structuredOutputSchema: obj({ workspace: WorkspaceId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			return answered({
				workspace: await chord(
					(ctx) => makeWorkspaceAsAgents(here, workspace, Project, { name, input }, ctx),
					context,
				),
			});
		},
	});
}
