// The transcript plugin's texts people see (decision 65): the session's own view, the list's edges and button, the
// rows' words (markers, notices, the activity's summary and the generic card), the composer's texts, and when a message
// was written, in the reader's language.

import { formatNumber, formatTime } from "@earendil-works/p4/v1";
import { transcriptPlugin } from "./plugin.ts";

// Module constants: `formatTime` caches its formatter per language and options object (Ramiz's, 0aadb2233).
/** A time of day, 24-hour, as Max's Message spec has it: 14:05. */
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "long" };
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const DAY_IN_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };

/** The transcript plugin's texts, by key. */
export const messages = transcriptPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Transcript",
		sessionView: "Conversation",
		denied: "You can't read this conversation.",
		missing: "This conversation isn't here.",
		loading: "Loading…",
		loadingConversation: "Loading the conversation",
		earlier: "Earlier messages",
		loadingEarlier: "Loading earlier messages…",
		start: "Start of conversation",
		gap: "Load more",
		jump: "Jump to latest",
		copyAnswer: "Copy answer",
		copied: "Copied",
		thought: "Thought",
		compacted: "Context compacted",
		handoff: "Context handed off",
		reset: "New context",
		compacting: "Compacting context…",
		stopped: "Stopped",
		answerFailed: "The answer failed",
		runFailed: "The run ended without an answer",
		pickModel: "Pick a model",
		used: (count: number) => (count === 1 ? "Used a tool" : `Used ${count} tools`),
		failures: (count: number) => (count === 1 ? "1 failed" : `${count} failed`),
		/** A run's line: before its first step, a thought being written, the count of its steps, its time. */
		working: "Working…",
		thinking: "Thinking…",
		steps: (count: number) => (count === 1 ? "1 step" : `${count} steps`),
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`,
		/** A summary's parts joined: "Ran 4 commands, edited 2 files". */
		joined: (parts: readonly string[]) => parts.join(", "),
		running: (tool: string) => `Running ${tool}`,
		statusRunning: "Running",
		statusParked: "Waiting",
		statusError: "Failed",
		statusInterrupted: "Interrupted",
		statusCancelled: "Cancelled",
		arguments: "Arguments",
		ranScript: "Ran a script",
		runningScript: "Running a script",
		ranScripts: (count: number) => (count === 1 ? "Ran a script" : `Ran ${count} scripts`),
		scriptCalls: (count: number, failed: number) =>
			`${count === 1 ? "1 call" : `${count} calls`}${failed === 0 ? "" : `, ${failed} failed`}`,
		script: "Script",
		output: "Output",
		message: "Message",
		placeholder: "Message the agent…",
		send: "Send",
		stop: "Stop",
		close: "Close",
		draftNotSaved: "This draft can't be saved on this device: the browser's storage is full or turned off.",
		suggestions: "Suggestions",
		nothingFound: "Nothing found",
		searching: "Searching…",
		more: "More",
		mentioned: (label: string, what: string) => `${label} · ${what}`,
		mentionOpens: (label: string, what: string) => `@${label}, ${what}`,
		mentionOpensWarned: (label: string, what: string, warning: string) => `@${label}, ${what}: ${warning}`,
		unavailable: "Pi can't read this",
		notRead: "Pi couldn't read this",
		pasted: "Pasted",
		pastedText: "pasted text",
		lines: (count: number) => `${count} lines`,
		quoted: "Quoted response:",
		quotedShort: "Quote:",
		quotedResponse: "quoted response",
		chipSelected: (name: string, description: string, key: string) =>
			`${name}, ${description}, selected. Press ${key} to remove it`,
		chipRemoved: (name: string) => `Removed ${name}`,
		quote: "Quote",
		modelRefused: (name: string, reason: string) => `${name} wasn't chosen: ${reason}`,
		levelRefused: (level: string, reason: string) => `Thinking level ${level} wasn't set: ${reason}`,
		/**
		 * When a message was sent (`message-time.ts`): the time today, Yesterday, the weekday, the day, each with the
		 * time.
		 */
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `Yesterday ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)}, ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)}, ${formatTime(at, CLOCK)}`,
		/** The reader's own message (its `aria-label`). */
		you: "You",
		messageRole: "message",
		someone: "Someone",
		anAgent: "Agent",
		subagentFailed: (name: string) => `${name} · failed`,
		showMore: "Show more",
		showLess: "Show less",
		imageOf: (index: number, count: number) => `Image ${index} of ${count}`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		queuedSteer: "Queued (steer)",
		queuedFollowUp: "Queued (follow-up)",
	},
});
