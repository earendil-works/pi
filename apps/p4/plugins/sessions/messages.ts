// The sessions plugin's texts people see (decision 65): the agent thing's and the session defaults' titles and ticks'
// labels, as Share's preview shows them, the refusals a person can cause, a session row's status marks' names, and the lines
// a move's dialog shows of them (the stored choices it counts, the folder option). Imported by the kinds, the store and
// every facet that renders.

import { sessionsPlugin } from "./plugin.ts";

/** The sessions plugin's texts, by key. */
export const messages = sessionsPlugin.messages({
	en: {
		plugin: "Sessions",
		agentTitle: "Agent",
		defaultsTitle: "Session defaults",
		sessionTitle: "Session",
		fixedLine: "Part of this session: it can't be removed or moved.",
		tickRead: "Read",
		tickSend: "Send",
		tickStop: "Stop",
		tickConfigure: "Configure",
		tickEdit: "Edit",
		noConversation: "This conversation is not one of this session's.",
		tooManyMentions: (max: number) => `A message can mention at most ${max} people and things.`,
		modelNotOffered: "This model is not offered to this session.",
		notFullPath: "The folder must be a full path.",
		workEnded: "This session's work ended: it was archived or removed.",
		// The first-login ask (`first-login.tsx`).
		noModelYet: "No model yet: sign in to a model provider to start a session.",
		signIn: "Sign in",
		save: "Save",
		model: "Model",
		noModel: "No model",
		location: "Where new sessions work",
		defaultsNote: "What new sessions here start with.",
		folderRow: "Folder",
		ownFolder: "A folder of its own on this device",
		whereItWorks: "Where it works",
		newFolderEach: "This device · a new folder for each session",
		folderOn: (machine: string, folder: string) => `${machine} · ${folder}`,
		// Where a session runs (`session-location.tsx`).
		whereItRuns: "Where it runs",
		machine: "Machine",
		use: "Use",
		newFolderShort: "a new folder each",
		modelAndWhere: (model: string, where: string) => `${model} · ${where}`,
		folder: "Folder",
		folderPlaceholder: "/home/you/project",
		fullPath: "A full path, starting with /.",
		shared: "Shared with people here",
		markFailed: "Failed",
		markFailedWhy: (reason: string) => `Failed: ${reason}`,
		markUnread: "Unread",
		markWorking: "Working",
		choiceLocation: "Location",
		choiceModel: "Model",
		choiceDefaults: "Session defaults",
		followFolder: (machine: string, folder: string) => `Work in the new place's folder (${machine}:${folder})`,
		mayNotConfigure: "You may not configure this session's agents.",
		modelAndFolder: "Model and folder",
		modelAndFolderLine: "What new sessions here start with. Sessions already running keep theirs.",
	},
});
