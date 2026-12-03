// The transcript plugin's texts people see (decision 65): the session's own view, the list's edges and button, the
// rows' words (markers, notices, the activity's summary and the generic card), the composer's texts, and when a message
// was written, in the reader's language.

import { defineMessages, formatTime } from "@earendil-works/p4/v1";

/** A time today: hours and minutes. */
const TODAY: Intl.DateTimeFormatOptions = { timeStyle: "short" };
/** A time on another day: its date and its time. */
const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** Whether `at` is on the same day as `now`, in the reader's time zone. */
function sameDay(at: number, now: number): boolean {
	return new Date(at).toDateString() === new Date(now).toDateString();
}

/** The transcript plugin's texts, by key. */
export const messages = defineMessages("transcript", {
	en: {
		sessionView: "Conversation",
		denied: "You can't read this conversation.",
		missing: "This conversation isn't here.",
		/** A person's message (entries don't record who sent one: a neutral name, never "You"). */
		personMessage: "Message",
		loading: "Loading…",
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
		queued: "Queued",
		queuedNote: "Sends when the agent is ready",
		answerFailed: "The answer failed",
		runFailed: "The run ended without an answer",
		used: (count: number) => (count === 1 ? "Used a tool" : `Used ${count} tools`),
		failures: (count: number) => (count === 1 ? "1 failed" : `${count} failed`),
		/** A summary's parts joined: "Ran 4 commands, edited 2 files". */
		joined: (parts: readonly string[]) => parts.join(", "),
		running: (tool: string) => `Running ${tool}`,
		called: (tool: string) => tool,
		statusRunning: "Running",
		statusParked: "Waiting",
		statusError: "Failed",
		statusInterrupted: "Interrupted",
		statusCancelled: "Cancelled",
		arguments: "Arguments",
		output: "Output",
		message: "Message",
		placeholder: "Message the agent…",
		send: "Send",
		stop: "Stop",
		close: "Close",
		draftNotSaved: "This draft can't be saved on this device: the browser's storage is full or turned off.",
		suggestions: "Suggestions",
		peopleAndAgents: "People and agents",
		nobodyFound: "Nobody found",
		person: "person",
		agent: "agent",
		mentionedPerson: (name: string) => `${name} · person`,
		mentionedAgent: (name: string) => `${name} · agent`,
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
		model: "Model",
		defaultModel: "Default model",
		chooseModel: "Choose a model",
		searchModels: "Search models",
		noModels: "No models found.",
		thinkingLevel: "Thinking level",
		thinkingPlaceholder: "Thinking",
		pickedModel: (name: string, provider: string) => `Model: ${name} (${provider})`,
		pickedLevel: (level: string) => `Thinking level: ${level}`,
		modelRefused: (name: string, reason: string) => `${name} wasn't chosen: ${reason}`,
		levelRefused: (level: string, reason: string) => `Thinking level ${level} wasn't set: ${reason}`,
		/** When a message was written: its time today, its date and time on another day. */
		time: (at: number, now: number) => formatTime(at, sameDay(at, now) ? TODAY : DAY),
	},
});
