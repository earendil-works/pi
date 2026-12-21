// The coding plugin on a session's worker: the project kind's tools for the agents (target §6, §8).

import {
	agentTool,
	bool,
	defineFacet,
	obj,
	opt,
	str,
	TypedPath,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ModelChoiceOrNull } from "@earendil-works/pi-roam/v1/sessions";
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
			`${agentTool(Workspace.name, "things")}({ kind: "pi__environments__machine" }); This device when left out), ` +
			"`model` what its sessions start with (the nearest session defaults' when left out; `null` for none); " +
			"`private: true` makes it " +
			"Private: people from above don't see it (needs Admin at the place). Needs Editor at the place. Answers " +
			`\`{ workspace }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			folder: TypedPath,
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
