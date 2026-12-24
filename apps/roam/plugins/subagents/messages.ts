// The subagents plugin's texts people see: its title, the subagent tools' title, tick labels and switch, and the page's
// words.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { subagentsPlugin } from "./plugin.ts";

// The summary's counts, as the language lists measures: "2 running, 1 failed".
const COUNTS = new Intl.ListFormat("en", { type: "unit" });

/** The subagents plugin's texts, by key. */
export const messages = subagentsPlugin.messages({
	en: {
		kindTitle: "Subagents",
		// What hiding the subagent tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below start no subagents (messages already sent still arrive).",
		tickRead: "See which switches are on",
		tickUse: "Start and message subagents",
		tickEdit: "Turn the switches on and off",
		// The Settings part and the make form: what the agents do with the subagent tool, then its switch.
		toolsNote: "Agents delegate parts of a task to subagents and receive their reports.",
		switchLabel: "Start and message subagents",
		// The summary above the main conversation's composer and its tray.
		listTitle: "Subagents",
		runningCount: (count: number) => `${formatNumber(count)} running`,
		failedCount: (count: number) => `${formatNumber(count)} failed`,
		// At rest: how many subagents there are.
		allCount: (count: number) => formatNumber(count),
		// The summary's name for a screen reader: its title and its counts (each a count above).
		summaryLabel: (title: string, counts: readonly string[]) => `${title}: ${COUNTS.format(counts)}`,
		filter: "Filter by name",
		groupFailed: "Failed",
		// Under a failed one where its failure came without words of its own ("Rate limited"), by Durable's reason.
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
		failedOther: "Ended without an answer",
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
		spawned: (name: string) => `Started subagent ${name}`,
		spawnedUnnamed: "Started a subagent",
		spawning: (name: string) => `Starting subagent ${name}`,
		spawningUnnamed: "Starting a subagent",
		itemStarted: "Started",
		calls: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Called" : "called"} a subagent`
				: `${place === "first" ? "Called" : "called"} subagents ${formatNumber(count)} times`,
		messaged: (name: string) => `Messaged ${name}`,
		messagedUnnamed: "Messaged a subagent",
		readAnswer: (name: string) => `Read ${name}'s answer`,
		readAnswerUnnamed: "Read a subagent's answer",
		updated: (name: string) => `Updated ${name}`,
		updatedUnnamed: "Updated a subagent",
		stoppedAgent: (name: string) => `Stopped ${name}`,
		stoppedUnnamed: "Stopped a subagent",
		archivedAgent: (name: string) => `Archived ${name}`,
		archivedUnnamed: "Archived a subagent",
		called: "Subagent call",
		listed: "Listed subagents",
		openAgent: (name: string) => `Open ${name}'s transcript`,
	},
});
