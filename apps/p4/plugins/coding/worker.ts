// The coding plugin on a session's worker: the project kind's tools for the agents (target §6, §8). `make` makes a
// project right below a place where the agents may make one (as its kind's `make` says), as the agents.

import {
	agentTool,
	defineFacet,
	FolderPath,
	type MachineId,
	ModelChoiceOrNull,
	obj,
	opt,
	str,
	Workspace,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	answered,
	chord,
	defineTool,
	MAKER_NOTE,
	makeWorkspaceAsAgents,
	type SessionObjects,
	workspaceTools,
} from "@earendil-works/p4/v1/worker";
import { Project, type ProjectInput } from "./contract.ts";

export default defineFacet((_host, self) => {
	workspaceTools(self, Project, {
		description: "Projects: a folder on a machine that its sessions start in.",
		tools: ({ here }) => [make(here)],
	});
});

/** `make`: a project right below `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a project right below \`workspace\` (from ${agentTool(Workspace.name, "workspaces")}): \`folder\` its ` +
			"start folder (a full path), `machine` the machine it is on (this device when left out), `model` what its " +
			`sessions start with (the nearest session defaults' when left out). Answers \`{ workspace }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			folder: FolderPath,
			machine: opt(str<MachineId>({ min: 1, max: 200 })),
			model: opt(ModelChoiceOrNull),
		}),
		structuredOutputSchema: obj({ workspace: WorkspaceId }),
		execute: async ({ workspace, name, folder, machine, model }, _api, context) => {
			const input: ProjectInput = {
				folder,
				...(machine === undefined ? {} : { machine }),
				...(model === undefined ? {} : { model }),
			};
			return answered({
				workspace: await chord(
					(ctx) => makeWorkspaceAsAgents(here, workspace, Project, { name, input }, ctx),
					context,
				),
			});
		},
	});
}
