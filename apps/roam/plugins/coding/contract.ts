// The coding plugin's contract (`@earendil-works/pi-roam/v1/coding`, target §8, §20): its workspace kind, a project.
// Data only: no app is named here (the coding app is a global app).

import { bool, editor, type IdOf, obj, opt, type Static, str, TypedPath } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { ModelChoiceOrNull } from "@earendil-works/pi-roam/v1/sessions";
import { codingPlugin } from "./plugin.ts";

// The hidden-sessions mark, public so a plugin can keep its own session out of the sidebar (`hidden.ts`).
export { Hidden } from "./hidden.ts";
// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";
/** The coding app's and the project view's tokens (made in `plugin.ts`, beside the maker). */
export { CodingApp, ProjectView } from "./plugin.ts";

/** A project's make input (see `Project`). */
export const ProjectInput = obj({
	folder: TypedPath,
	machine: opt(str<MachineId>({ min: 1, max: 200 })),
	model: opt(ModelChoiceOrNull),
	private: opt(bool()),
});

/** A project's make input (see `ProjectInput`). */
export type ProjectInput = Static<typeof ProjectInput>;

/**
 * A project: its start folder (a full path as typed, placed on its machine as a session's location is), the machine it
 * is on (this device's when left out) and the model its sessions start with (the nearest defaults' when left out),
 * which its `making` turns into its fixed Defaults, and whether it is Private (people from above never see it: one
 * commit); sessions and documents are made there as their kinds' `make` says (an Editor's, by default).
 */
export const Project = codingPlugin.workspace("project", {
	leaf: false,
	make: { atLeast: editor },
	input: ProjectInput,
});

/** The project tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const PROJECT_SWITCHES = ["make"] as const;

/**
 * The project tools (`pi.coding.project-tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents those
 * switched on (`toolSwitches`). Who may make a project where stays the place's: a role there.
 */
export const ProjectToolsKind = codingPlugin.thing("project-tools", toolSwitches(PROJECT_SWITCHES, "Project tools"));

/** A project tools thing's id. */
export type ProjectToolsId = IdOf<typeof ProjectToolsKind>;
