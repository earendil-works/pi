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
		// The bar above the main conversation's composer and its list.
		moreSubagents: (count: number) => (count === 1 ? "1 more subagent" : `${count} more subagents`),
		listTitle: "Subagents",
		filter: "Filter by name",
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
		archive: "Archive",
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
