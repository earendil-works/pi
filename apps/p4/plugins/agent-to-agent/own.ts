// The agent to agent plugin's names its own facets share (the server's, the worker's and the page's): a session's inbox
// as its Settings and the agents' `inbox` tool read and set it (`SessionInbox`), and the agent network in effect at a
// workspace as the note atop its Share shows it (`NetworkInEffect`).

import {
	KindName,
	lit,
	method,
	obj,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { Inbox, InboxState, MessagesId } from "./contract.ts";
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

/**
 * The place an agent network's thing lives at, as the note names it: its id, its workspace kind (Pi's is Global in the
 * reader's words, `useNames().place`) and its name.
 */
export const NetworkPlace = obj({ workspace: WorkspaceId, kind: KindName, name: str() });

/**
 * An agent network as Share's note shows it: `none` (no agent to agent thing in effect, or messaging, reading answers
 * and stopping all switched off there), or the thing in effect and the place it lives at.
 */
export const NetworkShown = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("network"), thing: MessagesId, place: NetworkPlace }),
]);

/** An agent network as Share's note shows it (see `NetworkShown`). */
export type NetworkShown = Static<typeof NetworkShown>;

/**
 * The agent network in effect at workspace `workspace` for whoever is present there, as the note atop its Share shows
 * it (`network`), live as the thing in effect, its switches and its place's name change: one hold, so the note costs
 * Share no wave of its own (`network-object.ts`).
 */
export const NetworkInEffect = agentToAgentPlugin.remote("network-in-effect", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { network: NetworkShown },
});
