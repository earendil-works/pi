// The coding plugin's workspace kinds (target §8, §20): Coding, the workspace the coding app is anchored to (shared
// logins, instructions, the coding tools), and a project below it with a start folder. Data only: no app is named
// here (the page anchors the app to Coding, `web.tsx`), the hooks are `server.ts`'s and the looks `web.tsx`'s.

import {
	bool,
	editor,
	FolderPath,
	type MachineId,
	ModelChoiceOrNull,
	obj,
	opt,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { ProjectView } from "./app-id.ts";
import { codingPlugin } from "./plugin.ts";

/**
 * The coding app's and the project view's tokens (`app-id.ts`: a module of its own, so `/v1` promises them without
 * loading this one first).
 */
export { CodingApp, ProjectView } from "./app-id.ts";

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

/** Coding: projects and sessions below it, made right here as their kinds' `make` says. */
export const Coding = codingPlugin.workspace("coding", {
	leaf: false,
	input: obj({}),
});
