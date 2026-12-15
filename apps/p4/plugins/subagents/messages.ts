// The subagents plugin's texts people see: its title, the subagent tools' title and tick label, and the page's words.

import { subagentsPlugin } from "./plugin.ts";

/** The subagents plugin's texts, by key. */
export const messages = subagentsPlugin.messages({
	en: {
		plugin: "Subagents",
		kindTitle: "Subagents",
		// What hiding the subagent tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below start no subagents (messages already sent still arrive).",
		tickUse: "Start and message subagents",
		// The summary above the main conversation's composer and its tray.
		listTitle: "Subagents",
		// The main conversation's row in a subagent's view, the way back.
		main: "Main",
		idle: "Idle",
		runningCount: (count: number) => `${count} running`,
		failedCount: (count: number) => `${count} failed`,
		// The summary's words with every subagent archived.
		allArchived: "all archived",
		// The summary's name for a screen reader: its title and its counts.
		summaryLabel: (title: string, counts: string) => `${title}: ${counts}`,
		closeList: "Close subagents",
		filter: "Filter by name",
		groupFailed: "Failed",
		groupRunning: "Running",
		groupDone: "Done",
		archiveDone: "Archive all",
		archived: "Archived",
		noArchived: "No archived subagents",
		forked: "Forked from the main conversation",
		thinking: "Thinking",
		compacting: "Compacting",
		working: "Working",
		usingTools: (names: string) => `Running ${names}`,
		steps: (count: number) => (count === 1 ? "1 step" : `${count} steps`),
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds}s`
				: seconds < 3600
					? `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`
					: `${Math.floor(seconds / 3600)}h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}m`,
		starting: "Starting",
		answered: "Answered",
		stopped: "Stopped",
		more: (name: string) => `More for ${name}`,
		archive: "Archive",
		archiveOne: (name: string) => `Archive ${name}`,
		openFullView: (name: string) => `Open ${name} in full view`,
		// A subagent's tab in a session's area, before its name is known.
		tabTitle: "Subagent",
		restore: "Restore",
		unavailable: "Not available",
		// The command menu's conversation commands (`conversation-commands.tsx`).
		switchConversation: "Switch conversation…",
		backToMain: "Back to main conversation",
		archiveSubagent: "Archive subagent",
		conversations: "Conversations",
		mainConversation: "Main conversation",
		// A subagent's breadcrumb, the title of a session view bound to it.
		back: "Back to the main conversation",
		// The subagent tool's card.
		spawned: "Started subagent",
		spawning: "Starting subagent",
		calls: (count: number) => (count === 1 ? "1 subagent call" : `${count} subagent calls`),
		messaged: "Messaged",
		asked: "Asked",
		configured: "Configured",
		stoppedAgent: "Stopped",
		archivedAgent: "Archived",
		called: "Subagent call",
		listed: "Listed subagents",
		openAgent: (name: string) => `Open ${name}'s transcript`,
	},
});
