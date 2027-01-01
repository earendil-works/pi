// The sessions plugin's texts people see: titles, ticks' labels, refusals, status marks and a move dialog's lines.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { sessionsPlugin } from "./plugin.ts";

/** The sessions plugin's texts, by key. */
export const messages = sessionsPlugin.messages({
	en: {
		agentTitle: "Agent",
		defaultsTitle: "Session defaults",
		// A session defaults value from the config files left out (`defaults-policy.ts`).
		defaultsFolderNotPlaced: "The folder couldn't be found on its machine.",
		// What hiding the session defaults from above means at a place (`thingPage`'s `hiddenLine`).
		defaultsHidden:
			"Without inherited defaults, new sessions start shared, with no model and a new scratch folder on This device.",
		sessionTitle: "Session",
		// The session mention type's group in the `@` list and what a screen reader says its chip is.
		sessionsTitle: "Sessions",
		sessionMention: "session",
		fixedLine: "Part of this session: it can't be removed or moved.",
		tickRead: "Read",
		tickSend: "Send",
		tickStop: "Stop",
		tickConfigure: "Configure",
		tickArchive: "Archive subagents",
		tickSpawn: "Start subagents",
		tickEdit: "Edit",
		mainNotArchived: "The main conversation can't be archived.",
		subagentNotMain: "A subagent can't be the main conversation.",
		agentNameTaken: (name: string) => `A subagent named ${name} exists already.`,
		noConversation: "This conversation isn't one of this session's.",
		tooManyMentions: (max: number) => `A message can mention at most ${max} people and things.`,
		// A compaction asked by hand that made no summary: the conversation is short or compacted just now, or a plugin's
		// hook declined it; no reason given, as it may be either.
		nothingToCompact: "Nothing to compact yet.",
		// Name the command: Durable's error already says what failed ("Summarization failed: …").
		compactionFailed: (error: string) => `Compact context: ${error}`,
		compactionRunning: "A compaction is already running.",
		modelNotOffered: "This model isn't offered to this session.",
		modelNotOfferedHere: "This couldn't be made: its model isn't offered here any more. Choose another.",
		scratchNoMachine: "That machine isn't here, so no scratch folder can be made on it.",
		workEnded: "This session's work ended: it was archived or removed.",
		noRecent: "Only a person has recent folders.",
		// The first-login ask (`first-login.tsx`).
		noModelYet: "Sign in with ChatGPT, Claude, Copilot or an API key to start a session.",
		noModelMember: "No model yet. An owner of this Pi signs in to a provider.",
		signIn: "Sign in",
		defaultsNote: "New sessions inherit these defaults. Existing sessions keep their settings.",
		folderRow: "Folder",
		// The folder picker and the location page (`location-picker.tsx`, `location-page.tsx`, `location-words.tsx`).
		whereItWorks: "Where it works",
		thisDevice: "This device",
		machineFolder: (first: string, second: string) => `${first} · ${second}`,
		/** A location in a sentence: a folder on a machine other than This device ("~/code/pi at build-box"). */
		folderAtMachine: (folder: string, machine: string) => `${folder} at ${machine}`,
		machineHeading: "Machine",
		otherMachines: "Other machines",
		folderOnMachine: (machine: string) => `Folder on ${machine}`,
		machineOffline: "offline",
		machineGone: "a machine no longer here",
		home: "Home",
		connecting: "Connecting…",
		current: "Current",
		noMachine: "No machine you may work on here is online.",
		browse: "Browse…",
		// A scratch folder (`location-words.tsx`, `location-page.tsx`): a new empty folder made for each session.
		scratchFolder: "Scratch folder",
		/** The location page's group of a place's own folder, the way back to it. */
		placeFolder: (name: string) => `${name}'s folder`,
		/** A scratch folder in a sentence: "Work on Pi in a scratch folder at build-box". */
		aScratchFolder: "a scratch folder",
		scratchHint: "New per session",
		scratchNote: "A new empty folder, made for each session",
		// Where a session runs (`session-location.tsx`).
		whereItRuns: "Where it runs",
		// The agents' edit of their session's card (`web.tsx`): a move, or the settings it changes.
		cardMoving: (folder: string) => `Moving to ${folder}`,
		cardMoved: (folder: string) => `Moved to ${folder}`,
		cardEditing: (settings: string) => `Changing ${settings}`,
		cardEditingSession: "Changing the session",
		cardEdited: (settings: string) => `Changed ${settings}`,
		cardEditedSession: "Changed the session",
		cardEditedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Changed" : "changed"} the session ${count === 1 ? "once" : `${formatNumber(count)} times`}`,
		shared: "Shared with people here",
		markFailed: "Failed",
		markFailedWhy: (reason: string) => `Failed: ${reason}`,
		// Why a run failed, by Durable's reason, where the failure came without words of its own (`failure-words.ts`): a
		// failed session's mark ("Failed: Nothing to answer"), under a failed subagent. Of a session or a subagent alike.
		failedModel: "The model's answer failed",
		failedNoModel: "No model available",
		// Its conversation started a new context while it ran.
		failedReset: "Its context was cleared before it answered",
		failedFault: "An internal error ended it",
		// The Pi no longer has the code its work was started with.
		failedOrphaned: "Couldn't be continued",
		// The Pi stopped meanwhile.
		failedInterrupted: "Interrupted while the model answered",
		failedRestarts: "Interrupted too often",
		failedNothing: "Nothing to answer",
		failedTurns: "Reached its turn limit",
		markUnread: "Unread",
		markWorking: "Working",
		choiceLocation: "Location",
		choiceModel: "Model",
		choiceDefaults: "Session defaults",
		followFolder: (machine: string, folder: string) => `Work in the new place's folder (${machine}:${folder})`,
		mayNotConfigure: "You may not configure this session's agents.",
		// The command menu's session commands (`session-commands.tsx`), their pages over a place (`place-pages.tsx`) and
		// Move to project… (`move-session.tsx`).
		renameSession: "Rename session",
		archiveSession: "Archive session",
		deleteSession: "Delete session…",
		restoreSession: "Restore session…",
		switchSession: "Switch session…",
		changeSession: "Change session",
		moveSession: "Move to project…",
		sessionsHere: "Sessions here",
		renameNamed: (name: string) => `New name for “${name}”`,
		renameTo: (name: string) => `Rename to “${name}”`,
		archiveHeading: "Archive",
		archiveNamed: (name: string) => `Archive “${name}”`,
		deleteHeading: "Delete",
		deleteNamed: (name: string) => `Delete “${name}”…`,
		deleteTitle: (name: string) => `Delete “${name}”?`,
		deleteText:
			"It goes with everything in it: the places and sessions below, and every thing living there, including ones you can't see. This can't be undone.",
		deleteAct: "Delete",
		archivedHeading: "Archived",
		nothingArchived: "Nothing archived.",
		archivedIn: (place: string) => `in ${place}`,
		// The command menu's commands on locations and the session defaults (`change-location.tsx`,
		// `defaults-commands.tsx`).
		changeLocation: "Change location…",
		usePath: (path: string) => `Use ${path}`,
		/** A typed path not there, made at the pick with every missing folder on its way. */
		createPath: (path: string) => `Create ${path}`,
		/** How many folders a Create makes where that is more than one: the typed path's last name and those above it. */
		newFolders: (count: number) => `${formatNumber(count)} new folders`,
		makeDefault: "Set current model as default",
		defaultModel: "Set default model…",
		defaultThinking: "Set default thinking level…",
		defaultLocation: "Change default location…",
		defaultForNew: "Default for new sessions here",
		defaultsWhere: "Set the defaults of",
		/** A failure's words as they came, the heading of a page that couldn't list. */
		errorText: (text: string) => `${text}`,
		// A side pane's choice of the conversation it shows (`conversation-picker.tsx`): its name for screen readers, and
		// the main conversation's item.
		paneConversation: "Conversation",
		mainConversation: "Main conversation",
		// How long ago (`time-ago.tsx`) for under a minute, where a count would read "0m".
		underAMinute: "now",
		// The Session tools' Settings (`switchesPage`): the note, what hiding them means, a row per switch.
		sessionToolsTitle: "Session tools",
		sessionToolsNote: "Agents make sessions and change settings, their own session's too.",
		sessionToolsHidden: "Disabled here: agents here and below get no session tools.",
		sessionToolConfig: "Read session settings",
		sessionToolConfigure: "Change session settings",
		sessionToolConfigureLine:
			"Name, model, where it works, what it opens with and whether it is Private. Places and things tools can also rename it and make it Private.",
		sessionToolArchive: "Archive their own session",
		sessionToolArchiveLine: "After they have finished answering.",
		sessionToolMake: "Make sessions",
	},
});
