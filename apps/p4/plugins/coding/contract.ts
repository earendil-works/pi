// The coding plugin's workspace kind (target §8, §20): a project, with a start folder. Data only: no app is named here
// (the coding app is a global app, `web.tsx`), the hooks are `server.ts`'s and the looks `web.tsx`'s.

import { bool, editor, FolderPath, obj, opt, type Static, str } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ModelChoiceOrNull } from "@earendil-works/p4/v1/sessions";
import { codingPlugin, ProjectView } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";
/**
 * The coding app's and the project view's tokens (`plugin.ts`, beside the maker, so `/v1` promises them without loading
 * this one first).
 */
export { CodingApp, ProjectView } from "./plugin.ts";

/** A project's make input (see `Project`). */
export const ProjectInput = obj({
	folder: FolderPath,
	machine: opt(str<MachineId>({ min: 1, max: 200 })),
	model: opt(ModelChoiceOrNull),
	private: opt(bool()),
});

/** A project's make input (see `ProjectInput`). */
export type ProjectInput = Static<typeof ProjectInput>;

/**
 * A project: its start folder (a full path, as a session's location takes it), the machine it is on (this device's
 * when left out) and the model its sessions start with (the nearest defaults' when left out), which its `making` turns
 * into its fixed Defaults, and whether it is Private (people from above never see it: one commit); sessions and notes
 * are made there as their kinds' `make` says (an Editor's, by default).
 */
export const Project = codingPlugin.workspace("project", {
	leaf: false,
	make: { atLeast: editor },
	input: ProjectInput,
	views: [ProjectView],
});
