// The subagents plugin's texts people see: its title, the subagent tools' title, tick labels and switch, and the page's
// words.

import { subagentsPlugin } from "./plugin.ts";

/** The subagents plugin's texts, by key. */
export const messages = subagentsPlugin.messages({
	en: {
		kindTitle: "Subagents",
		// What hiding the subagent tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below start no subagents (messages already sent still arrive).",
		tickRead: "See whether subagents are on",
		tickUse: "Start and message subagents",
		tickEdit: "Switch subagents on and off",
		// The Settings part and the make form: what the agents do with the subagent tool, then its switch.
		toolsNote: "Agents start helper agents for parts of their work, message them and get their reports.",
		switchLabel: "Subagents",
		// The summary above the main conversation's composer and its tray.
		listTitle: "Subagents",
		runningCount: (count: number) => `${count} running`,
		failedCount: (count: number) => `${count} failed`,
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
		working: "Working",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds}s`
				: seconds < 3600
					? `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`
					: `${Math.floor(seconds / 3600)}h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}m`,
		archiveOne: (name: string) => `Archive ${name}`,
		// A subagent's tab in a session's area, before its name is known.
		tabTitle: "Subagent",
		restoreOne: (name: string) => `Restore ${name}`,
		unavailable: "Not available",
		// The command menu's subagent command (`conversation-commands.tsx`).
		openSubagent: "Open subagent…",
		// The subagent tool's card.
		spawned: "Started subagent",
		spawning: "Starting subagent",
		itemStarted: "Started",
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
