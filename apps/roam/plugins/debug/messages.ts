// The debug plugin's texts people read: the Session Info pane's.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translator } from "@earendil-works/pi-roam/v1";
import { debugPlugin } from "./plugin.ts";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
/** A moment with its date, to the second. */
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
/** A time of day to the second, 24-hour. */
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
/** A count shortened (12.3K). */
const COMPACT: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
/** Names listed as the language lists them ("a, b, and c"). */
const LIST = new Intl.ListFormat("en", { type: "conjunction" });
/** A cost in US dollars, small amounts to four places. */
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 4 };

/** A span of milliseconds the way the trace shows it: 840 ms, 2.4 s, 3 min 12 s. */
function duration(ms: number): string {
	if (ms < 1000) return `${formatNumber(Math.round(ms))} ms`;
	if (ms < 60_000) return `${formatNumber(Math.round(ms / 100) / 10)} s`;
	const minutes = Math.floor(ms / 60_000);
	return `${formatNumber(minutes)} min ${formatNumber(Math.round((ms % 60_000) / 1000))} s`;
}

/** The debug plugin's texts, by key. */
export const messages = debugPlugin.messages({
	en: {
		title: "Session info",
		loading: "Loading…",
		refresh: "Refresh",
		noAccess:
			"You need Editor on this session to open Session info, as it shows the agents' prompt and all of the session's stores.",
		conversation: "Conversation",
		/** A conversation in the picker: its name and key. */
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "Main",
		copy: "Copy",
		copied: "Copied",
		none: "None",
		yes: "Yes",
		no: "No",
		tabOverview: "Overview",
		tabTrace: "Trace",
		tabPrompt: "Prompt",
		tabContext: "Context",
		tabTasks: "Tasks",
		tabData: "Data",
		tabs: "Session info sections",
		/** Numbers and amounts. */
		count: (n: number) => formatNumber(n),
		compact: (n: number) => formatNumber(n, COMPACT),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `~${formatNumber(n, COMPACT)} tokens`,
		chars: (n: number) => `${formatNumber(n)} characters`,
		entry: (n: number) => `Entry ${formatNumber(n)}`,

		// Overview
		session: "Session",
		sessionId: "Session ID",
		mainConversation: "Main conversation",
		model: "Model",
		modelProvider: "Model provider",
		thinking: "Thinking",
		location: "Location",
		conversations: "Conversations",
		runState: "Run state",
		lastActivity: "Last activity",
		workerProcess: "Worker process",
		pid: "Process ID",
		runtime: "Runtime",
		uptime: "Up for",
		memory: "Memory (RSS)",
		heap: "JavaScript heap",
		heapOf: (used: number, total: number) => `${formatBytes(used)} of ${formatBytes(total)}`,
		storage: "Storage",
		folder: "Folder",
		storageNote:
			"The worker's private folder: its store holds Durable's conversations, entries, documents and tasks.",
		durable: "Durable",
		scheduling: "Scheduling",
		workToRun: "Work to run",
		nextWake: "Next wake",
		liveTasks: "Live tasks",
		submissions: "Queued and placed inputs",
		usage: "Usage",
		usageNote: "Every conversation's model calls, failed and aborted ones included.",
		input: "Input",
		output: "Output",
		cacheRead: "Cache read",
		cacheWrite: "Cache write",
		cost: "Cost",
		runSettings: "Run settings",

		// Trace
		runs: "Runs",
		modelCalls: "Model calls",
		toolCalls: "Tool calls",
		errors: "Errors",
		cacheHit: "Cache hit",
		contextPerRequest: "Context per request",
		contextPerRequestNote: "Input tokens of each model call; the darker part was read from the provider's cache.",
		contextBar: (n: number, cached: number) =>
			`${formatNumber(n, COMPACT)} tokens, ${formatNumber(cached, COMPACT)} from the cache`,
		earlierRun: "Started before the loaded entries",
		loadEarlier: "Load earlier entries",
		noEntries: "Nothing here yet.",
		/** A prompt change in the trace: the keys of the sections set and removed, the counts of tools added and removed. */
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `set ${LIST.format(set)}` : undefined,
				removed.length > 0 ? `removed ${LIST.format(removed)}` : undefined,
				toolsAdded > 0 ? `${formatNumber(toolsAdded)} ${toolsAdded === 1 ? "tool" : "tools"} added` : undefined,
				toolsRemoved > 0
					? `${formatNumber(toolsRemoved)} ${toolsRemoved === 1 ? "tool" : "tools"} removed`
					: undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "Prompt changed" : `Prompt changed: ${parts.join("; ")}`;
		},
		compacted: "Context compacted",
		reset: "Context reset",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "Calls the script made: their durations, laid out one after another.",
		started: "Started",
		took: "Took",
		stopReason: "Stop reason",
		respondedAs: "Responded as",
		api: "API",
		reasoning: "Reasoning",
		text: "Text",
		thinkingChars: "Thinking",
		calls: "Calls",
		call: "Call",
		outcome: "Outcome",
		ok: "OK",
		failed: "Failed",
		unfinished: "Unfinished",
		arguments: "Arguments",
		role: "Role",
		called: "Called",
		noResultYet: "Pending",
		noResultYetNote: "No result yet: still running, or the run stopped before it answered",
		images: "Images",
		error: "Error",
		showEntry: "Show entry",
		hideEntry: "Hide entry",
		task: "Task",

		// Prompt
		promptInEffect: "System prompt in effect",
		promptNote: "Replayed from the pi.system entries in context: exactly what the model was sent, in its order.",
		sectionCount: (n: number) => `${formatNumber(n)} sections`,
		copyPrompt: "Copy the prompt",
		toolsInEffect: "Tools in effect",
		toolCount: (n: number) => `${formatNumber(n)} tools`,
		renderedNothing: "Sections with nothing to show now",
		agent: "Agent",
		workingFolder: "Working folder",
		turnLimit: "Turn limit",
		instructions: "Instructions",
		compaction: "Compaction",
		extensions: "Extensions",
		offered: "Offered to the model",
		callable: "Callable from scripts",
		hooks: "Hooks",
		systemEntries: "System entries",

		// Context
		nextRequest: "Context of the next request",
		contextNote: "Sizes estimated from characters (about 4 a token); the last request's tokens are the provider's.",
		startsAt: "Starts at",
		start: "The conversation's start",
		lastRequest: "Last request",
		messages: "Messages",
		roleSystem: "System",
		roleUser: "User",
		roleAssistant: "Assistant",
		roleToolResult: "Tool results",
		tool: "Tool",
		size: "Size",

		// Tasks
		tasksNote: "Durable's live tasks, as they change: each run's generation, its tool calls, compactions, subagents.",
		noTasks: "No live tasks: nothing runs or waits.",
		state: "State",
		background: "background",
		aborting: "aborting",
		scheduler: "Scheduler",
		blocked: (reason: string) => `Blocked: ${reason}`,
		/** What a task waits on: the other tasks, by their ids (`#12`). */
		waitingOn: (tasks: readonly string[]) => `Waiting on ${LIST.format(tasks)}`,
		sleepingUntil: (at: number) => `Sleeping until ${formatTime(at, CLOCK)}`,

		// Data
		documents: "Documents",
		record: "Conversation record",
		agentThing: "Agent thing (the server's rows)",
		entries: "Entries",
	},
});

/** The pane's words, as `useMessages(messages).t` gives them. */
export type DebugWords = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;
