// The coding plugin's texts people see (decision 65): the workspace kinds' titles, the app's screens (start, project,
// session frame, rail, sheets) and the refusals a person can cause. Imported by the kinds, the server and the page.

import { defineMessages } from "@earendil-works/p4/v1";

/** The coding plugin's texts, by key. */
export const messages = defineMessages("coding", {
	en: {
		plugin: "Coding",
		app: "Coding",
		coding: "Coding",
		project: "Project",
		noMachine: "There is no machine to work on here: pick one.",
		noCoding: "No Coding workspace here.",
		pick: "Pick a project or a session",
		newProject: "New project",
		newSession: "New session",
		newSessionName: "New session",
		noModelYet: "No model yet: sign in to a model provider to start a session.",
		signIn: "Sign in",
		addLogin: "Add a model provider",
		notAvailable: "Not available",
		loading: "Loading",
		name: "Name",
		folder: "Folder",
		folderPlaceholder: "/home/you/project",
		fullPath: "A full path, starting with /.",
		model: "Model",
		machine: "Machine",
		thisDevice: "This device",
		next: "Next",
		make: "Make",
		rail: "Projects and sessions",
		openRail: "Projects and sessions",
		sessions: "Sessions",
		folderLine: (folder: string) => `Folder: ${folder}`,
		noFolder: "No folder of its own",
		markFailed: "Failed",
		markNeedsYou: "Needs you",
		markWorking: "Working",
		markUnread: "Unread",
		newSessionIn: (name: string) => `New session in ${name}`,
	},
});
