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
		noRecent: "Only a person has recent folders.",
		// The first-login ask (`first-login.tsx`).
		noModelYet: "No model yet: sign in to a model provider to start a session.",
		signIn: "Sign in",
		save: "Save",
		noModel: "No model",
		defaultsNote: "What new sessions here start with.",
		folderRow: "Folder",
		// The folder picker (`location-picker.tsx`, `location-sheet.tsx`, `location-words.tsx`).
		whereItWorks: "Where it works",
		thisDevice: "This device",
		machineFolder: (first: string, second: string) => `${first} · ${second}`,
		machineHeading: "Machine",
		folderOnMachine: (machine: string) => `Folder on ${machine}`,
		machineOffline: "offline",
		machineGone: "a machine no longer here",
		home: "Home",
		connecting: "Connecting…",
		browse: "Browse…",
		back: "Back",
		filterFolders: "Filter folders",
		useFolder: (folder: string) => `Use ${folder}`,
		moreFolders: "More folders",
		loadingFolders: "Loading…",
		noFolders: "No folders here.",
		unreachable: (machine: string) => `${machine} can't be reached now.`,
		folderMissing: "This folder doesn't exist.",
		folderNotFolder: "This is a file, not a folder.",
		folderDenied: "This folder can't be read.",
		folderHidden: "This is Pi's own data: it isn't shown.",
		retry: "Retry",
		// Where a session runs (`session-location.tsx`).
		whereItRuns: "Where it runs",
		fromNextTurn: "from the next turn",
		// The agents' move's card (`web.tsx`).
		cardMoving: "Moving to",
		cardMoved: "From the next turn in",
		cardMovedTimes: (count: number) => `Moved ${count} times`,
		modelAndWhere: (model: string, where: string) => `${model} · ${where}`,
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
