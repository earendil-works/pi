// The agent to agent plugin's texts people see: its kind's ticks and Settings, a session's inbox, the note on Share
// where people would talk to the sessions of an agent network, and the tools' steps in the transcript.

import { agentToAgentPlugin } from "./plugin.ts";

/** The agent to agent plugin's texts, by key. */
export const messages = agentToAgentPlugin.messages({
	en: {
		kindTitle: "Agent to agent tools",
		tickRead: "See which agent to agent tools are on",
		tickUse: "Message, read the answers of and stop other sessions' agents",
		tickEdit: "Switch agent to agent tools on and off",
		// Its Settings part (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote:
			"A session's agent messages, reads the answers of and stops the other sessions' agents of its agent network: the " +
			"sessions below the place this applies from. Others write to a session only where it lets them.",
		hiddenLine: "Disabled here: agents here and below message no other session, and none messages them.",
		toolSend: "Message other sessions",
		toolSendLine: "Each message lets the session answer once.",
		toolAnswer: "Read other sessions' answers",
		toolStop: "Stop other sessions' work",
		toolList: "List the sessions it may message",
		// A session's inbox, on the thing's Settings when it is a session's.
		inbox: "Messages from other sessions",
		inboxOpen: "From any session of its agent network",
		inboxReplies: "Only replies to its own messages",
		inboxDefault: "Its default",
		inboxDefaultPrivate: "Its default while Private: only replies",
		// The note on Share where people here could talk to the sessions of an agent network through its agents, the
		// network named by the place its thing lives at.
		shareSession: (place: string) =>
			"People here can message, read the answers of and stop the other sessions in the agent network of " +
			`${place} through its agent.`,
		sharePlace: (place: string) =>
			"People here can message, read the answers of and stop the other sessions in the agent network of " +
			`${place} through the agents of the sessions here.`,
		// The tools' steps in a script.
		cardSent: "Messaged another session",
		cardSending: "Messaging another session",
		cardAnswers: "Read another session's answers",
		cardReadingAnswers: "Reading another session's answers",
		cardStopped: "Stopped another session",
		cardStopping: "Stopping another session",
		cardListed: "Listed the sessions to message",
		cardListing: "Listing the sessions to message",
		cardInboxRead: "Read a session's inbox",
		cardInboxReading: "Reading a session's inbox",
		cardInboxSet: "Set a session's inbox",
		cardInboxSetting: "Setting a session's inbox",
	},
});
