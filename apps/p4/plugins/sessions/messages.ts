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
		// What hiding the session defaults from above means at a place (`thingPage`'s `hiddenLine`).
		defaultsHidden:
			"Disabled here: new sessions here start from the built-in defaults (no model chosen, your home folder, shared).",
		sessionTitle: "Session",
		fixedLine: "Part of this session: it can't be removed or moved.",
		tickRead: "Read",
		tickSend: "Send",
		tickStop: "Stop",
		tickConfigure: "Configure",
		tickArchive: "Archive subagents",
		tickEdit: "Edit",
		mainNotArchived: "The main conversation can't be archived.",
		subagentNotMain: "A subagent can't be the main conversation.",
		toolsAgentsOnly: "Only the main agent chooses a subagent's tools.",
		spawnAgentsOnly: "Only the main agent starts subagents.",
		agentNameTaken: (name: string) => `A subagent named ${name} exists already.`,
		noConversation: "This conversation is not one of this session's.",
		tooManyMentions: (max: number) => `A message can mention at most ${max} people and things.`,
		modelNotOffered: "This model is not offered to this session.",
		modelNotOfferedHere: "This could not be made: its model is not offered here any more. Choose another.",
		notFullPath: "The folder must be a full path.",
		workEnded: "This session's work ended: it was archived or removed.",
		noRecent: "Only a person has recent folders.",
		// The first-login ask (`first-login.tsx`).
		noModelYet: "No model yet: sign in to a model provider to start a session.",
		noModelMember: "No model provider yet: the owner of this Pi signs in to one.",
		signIn: "Sign in",
		loginTitle: "Log in to a provider",
		wayOAuth: "Subscription (OAuth)",
		wayOAuthWhy: "Sign in with your ChatGPT, Claude, GitHub Copilot or other subscription account.",
		wayApiKey: "API key",
		wayApiKeyWhy: "Paste a key from your provider's dashboard.",
		addKey: "Add a key",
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
		// Where a session runs (`session-location.tsx`).
		whereItRuns: "Where it runs",
		fromNextRun: "from the next run",
		// The agents' edit of their session's card (`web.tsx`): a move, or the settings it changes.
		cardMoving: "Moving to",
		cardMoved: "From the next run in",
		cardEditing: "Changing",
		cardEdited: "Changed",
		cardEditedTimes: (count: number) => `Changed the session ${count} times`,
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
