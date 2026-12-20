// The agent to agent plugin's names its own facets share (the server's, the worker's and the page's): a session's inbox
// as its Settings and the agents' `inbox` tool read and set it (`SessionInbox`).

import { method, obj, Server, SessionId } from "@earendil-works/p4/v1";
import { Inbox, InboxState } from "./contract.ts";
import { agentToAgentPlugin } from "./plugin.ts";

/**
 * Session `session`'s inbox for whoever is present there (`inbox`, for anyone admitted, live as it is set and as the
 * session turns Private or shared), set by people at Editor there and agents at Admin (Edit: `setInbox`, answering it
 * then): the page's hold of it and the agents' `inbox` tool's, the one way to it from outside the server.
 */
export const SessionInbox = agentToAgentPlugin.remote("inbox", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { inbox: InboxState },
	methods: { setInbox: method(obj({ inbox: Inbox }), InboxState) },
	ticks: { edit: { gives: ["setInbox"] } },
});
