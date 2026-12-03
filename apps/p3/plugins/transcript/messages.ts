// The transcript plugin's texts on the page (decision 65): its view's title under "Open with…", its pane's tab, and
// the transcript's and the composer's texts (its chips, its suggestions, a queued message).

import { defineMessages } from "@earendil-works/p3/v1";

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
		failed: "Failed.",
		thinking: "Thinking",
		message: "Message",
		placeholder: "Message Pi…",
		send: "Send",
		stop: "Stop",
		close: "Close",
		draftNotSaved: "This draft can't be saved on this device: the browser's storage is full or turned off.",
		queued: "Queued",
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
