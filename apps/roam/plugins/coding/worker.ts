// The coding plugin on a session's worker: the agents' tool over projects (target §6, §8), given through the project
// tools thing in effect while its switch is on (`switchedTools`), named under the project kind.

import {
	agentKind,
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
	switchedTools,
	switchesTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { PROJECT_SWITCHES, Project, ProjectToolsKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	switchedTools(self, ProjectToolsKind, ({ here }) => [make(here)], PROJECTS);
	switchesTools(self, ProjectToolsKind, {
		namespace: PROJECTS,
		makes: "a project",
		names: PROJECT_SWITCHES,
		seed: "Project tools",
	});
});

/** The tools' namespace: the project kind's agent form. */
const PROJECTS = {
	name: agentKind(Project.name),
	description: "Projects: a folder on a machine that its sessions start in.",
};

/** `make`: a project right below `workspace`, Private when asked. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: agentTool(Project.name, "make"),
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
