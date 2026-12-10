// The subagents plugin's texts people see (decision 65): its title, the subagent tools' title and their tick's label
// (as Share's preview shows it), and the page's words: the bar, the list, a subagent's header and the tool's card.
// Imported by the kind and the web facet.

import { subagentsPlugin } from "./plugin.ts";

/** The subagents plugin's texts, by key. */
export const messages = subagentsPlugin.messages({
	en: {
		plugin: "Subagents",
		kindTitle: "Subagents",
		// What hiding the subagent tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below start no subagents (messages already sent still arrive).",
		tickUse: "Start and message subagents",
		// The bar above the main conversation's composer and its list.
		running: (names: string) => `Running: ${names}`,
		runningCount: (count: number) => `${count} running`,
		subagents: (count: number) => (count === 1 ? "1 subagent" : `${count} subagents`),
		archivedCount: (count: number) => `${count} archived`,
		listTitle: "Subagents",
		main: "Main",
		archived: "Archived",
		noArchived: "No archived subagents",
		forked: "Forked from the main conversation",
		thinking: "thinking",
		compacting: "compacting",
		working: "working",
		usingTools: (names: string) => `${names}…`,
		idle: "idle",
		starting: "starting",
		answered: "answered",
		failedWhy: (reason: string) => `failed: ${reason}`,
		stopped: "stopped",
		more: (name: string) => `More for ${name}`,
		stop: "Stop",
		archive: "Archive",
		restore: "Restore",
		// A subagent's header above its transcript.
		back: "Back to the main conversation",
		filesHere: "Open its folder in Files",
		// The subagent tool's card.
		spawned: "Started subagent",
		spawning: "Starting subagent",
		calls: (count: number) => (count === 1 ? "1 subagent call" : `${count} subagent calls`),
		messaged: "Messaged",
		asked: "Asked",
		configured: "Configured",
		stoppedAgent: "Stopped",
		listed: "Listed subagents",
		openAgent: (name: string) => `Open ${name}'s transcript`,
	},
});
