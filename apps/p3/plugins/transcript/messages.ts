// The transcript plugin's texts on the page (decision 65): its view's title under "Open with…", its pane's tab, and
// the transcript's and the composer's texts (its chips, its suggestions, a message's sender, time, pictures and
// queued note, the words Elanor's `Message` takes).

import { defineMessages, formatNumber, formatTime } from "@earendil-works/p3/v1";

// Module constants: `formatTime` caches its formatter per language and options object.
/** A time of day, 24-hour, as Max's Message spec has it: 14:05. */
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "long" };
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const DAY_IN_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };

/** The transcript plugin's messages, by key. */
export const messages = defineMessages("transcript", {
	en: {
		view: "Transcript",
		pane: "Transcript",
		denied: "You have no access to this session.",
		ended: "This conversation ended.",
		loadEarlier: "Load earlier",
		empty: "Nothing here yet.",
		loading: "Loading…",
		reconnecting: "Reconnecting…",
		broken: (reason: string) => `This session cannot be opened: ${reason}`,
		summarized: "Earlier messages were summarized.",
		newContext: "A new context starts here.",
		stopped: "Stopped.",
		runFailed: (reason: string, detail: string | undefined) =>
			`The run ended without an answer (${reason}${detail === undefined ? "" : `: ${detail}`}).`,
		failed: "Failed.",
		thinking: "Thinking",
		message: "Message",
		placeholder: "Message Pi…",
		send: "Send",
		stop: "Stop",
		close: "Close",
		draftNotSaved: "This draft can't be saved on this device: the browser's storage is full or turned off.",
		you: "You",
		messageRole: "message",
		showMore: "Show more",
		showLess: "Show less",
		someone: "Someone",
		anAgent: "Agent",
		subagentFailed: (name: string) => `${name} · failed`,
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `Yesterday ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)}, ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)}, ${formatTime(at, CLOCK)}`,
		imageOf: (index: number, count: number) => `Image ${index} of ${count}`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		queuedSteer: "Queued (steer)",
		queuedFollowUp: "Queued (follow-up)",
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
	},
});
