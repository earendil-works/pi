// The agent to agent plugin's texts people see: its kind's ticks and Settings, a session's inbox, the note on Share
// where people would talk to the sessions of an agent network, and the tools' steps in the transcript.

import { agentToAgentPlugin } from "./plugin.ts";

/** The agent to agent plugin's texts, by key. */
export const messages = agentToAgentPlugin.messages({
	en: {
		kindTitle: "Agent to agent",
		tickRead: "See which agent to agent tools are on",
		tickUse: "Message other sessions' agents, read their answers and stop their work",
		tickEdit: "Switch agent to agent tools on and off",
		// Its Settings part (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote:
			"A session's agent can message the agents of other sessions in its agent network, read their answers and stop their work. The agent network is the sessions below the place this applies from. Each session chooses which sessions may write to it.",
		hiddenLine: "Disabled here: agents here and below can't message other sessions, and no session can message them.",
		toolSend: "Message other sessions",
		toolSendLine: "Each message lets the session answer once.",
		toolAnswer: "Read other sessions' answers",
		toolStop: "Stop other sessions' work",
		toolList: "List the sessions to message",
		// A session's inbox, on the thing's Settings when it is a session's.
		inbox: "Messages from other sessions",
		inboxOpen: "From any session of its agent network",
		inboxReplies: "Only replies to its own messages",
		inboxDefault: "Default",
		inboxDefaultPrivate: "Default for a Private session",
		// The note on Share where people here could talk to the sessions of an agent network through its agents, the
		// network named by the place its thing lives at.
		shareSession: (place: string) =>
			`People here can use this session's agent to message the other sessions in the agent network of ${place}, read their answers and stop their work.`,
		sharePlace: (place: string) =>
			`People here can use the agents of the sessions here to message the other sessions in the agent network of ${place}, read their answers and stop their work.`,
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
