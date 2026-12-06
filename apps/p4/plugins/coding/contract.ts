// The coding plugin's workspace kinds (target §8, §20): Coding, the workspace the coding app is anchored to (shared
// logins, instructions, the coding tools), and a project below it with a start folder. Data only: no app is named
// here (the page anchors the app to Coding, `web.tsx`), the hooks are `server.ts`'s and the looks `web.tsx`'s.

import {
	editor,
	FolderPath,
	type MachineId,
	ModelChoiceOrNull,
	makeTick,
	NotesKind,
	obj,
	opt,
	SessionWorkspace,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { codingPlugin } from "./plugin.ts";

/** The coding app's token (`app-id.ts`: a module of its own, so `/v1` promises it without loading this one first). */
export { CodingApp } from "./app-id.ts";

/** A project's make input (see `Project`). */
export const ProjectInput = obj({
	folder: FolderPath,
	machine: opt(str<MachineId>({ min: 1, max: 200 })),
	model: opt(ModelChoiceOrNull),
});

/** A project's make input (see `ProjectInput`). */
export type ProjectInput = Static<typeof ProjectInput>;

/**
 * A project, only inside Coding: its start folder (a full path, as a session's location takes it), the machine it is
 * on (this device's when left out) and the model its sessions start with (the nearest defaults' when left out), which
 * its `making` turns into its fixed Defaults; everyone present may make sessions and notes there.
 */
export const Project = codingPlugin.workspace("project", {
	leaf: false,
	makers: "people",
	make: { atLeast: editor },
	// Coding's name, from the maker: Coding below names Project in its default ticks, so Project can't name
	// `Coding.name`.
	madeIn: [codingPlugin.kindName("coding")],
	input: ProjectInput,
	defaultTicks: {
		everyone: [makeTick(SessionWorkspace), makeTick(NotesKind), "link", "hide", "rename"],
		agents: [makeTick(NotesKind)],
	},
});

/** Coding: projects and sessions below it; everyone present may make a project or a session right here. */
export const Coding = codingPlugin.workspace("coding", {
	leaf: false,
	makers: "people",
	input: obj({}),
	defaultTicks: { everyone: [makeTick(Project), makeTick(SessionWorkspace)] },
});
