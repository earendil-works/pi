// The agent to agent plugin's server contracts, for its own server code only: the store (`A2AStore`: the inboxes, the
// reply grants and the record of every send by its request id), apart from `store.ts`, which serves it, so a file that
// only calls it (`contract.server.ts`, which other plugins' server code bundles) carries no tables; and one agent
// network as the note on Share shows it (`AgentNetwork`, served by `network-object.ts`).

import {
	arr,
	bool,
	EpochMs,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	queries,
	SessionId,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { Inbox, MessagesId } from "./contract.ts";
import { NetworkShown } from "./own.ts";
import { agentToAgentPlugin } from "./plugin.ts";

/** A session's inbox as set (see `InboxRow` in `rules.ts`). */
const InboxSet = obj({ inbox: Inbox, whilePrivate: bool() });

/** A reply grant: the send that gave it, who sent it (`from`, owed the reply), who may reply (`to`) and when. */
export const Grant = obj({ request: str(), from: SessionId, to: SessionId, at: EpochMs });

/**
 * What a send was, as its record keeps it: a message that started (and granted a reply), a reply placed, or a reply
 * whose grant is spent and whose placing is under way or never answered (`pending`).
 */
const SentAs = oneOf("message", "reply", "pending");

/** Where a reply's spend stands: its request seen already (`known`), a grant spent for it, or none left to spend. */
const Spent = union([
	obj({ kind: lit("known"), as: SentAs }),
	obj({ kind: lit("spent"), grant: Grant }),
	obj({ kind: lit("none") }),
]);

/** The inboxes, the reply grants and the sends' records (see the file's head). */
export const A2AStore = agentToAgentPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Session `session`'s inbox as set; `null`: never set (its default applies). */
		inboxOf: method(obj({ session: SessionId }), union([InboxSet, nul()])),
		/** Session `session`'s inbox as set, live (`ofSession`: its row, none while never set). */
		inboxes: queries(InboxSet, { ofSession: obj({ session: SessionId }) }),
		/** Sets session `session`'s inbox, with whether it is Private now. */
		setInbox: method(obj({ session: SessionId, inbox: Inbox, whilePrivate: bool() })),
		/** What the send of request id `request` was; `null`: none recorded. */
		sent: method(obj({ request: str() }), union([SentAs, nul()])),
		/**
		 * Records the message `from` sent `to` under `request` and gives `to` one send back to `from`, both once per
		 * request; answers what the request was (`reply` for one recorded as a reply already).
		 */
		started: method(obj({ request: str(), from: SessionId, to: SessionId }), SentAs),
		/**
		 * Spends, for the reply `from` sends `to` under `request`, the oldest grant `from` holds to send back to `to`, and
		 * records the reply as `pending`, in one commit; a request recorded already spends nothing again.
		 */
		replied: method(obj({ request: str(), from: SessionId, to: SessionId }), Spent),
		/** Records pending reply `request` placed. */
		placed: method(obj({ request: str() })),
		/** Takes back reply `request`, which went nowhere: its record goes, `grant` comes back. */
		unreplied: method(obj({ request: str(), grant: Grant })),
		/** Whether `to` holds a grant to send back to `from`. */
		owes: method(obj({ from: SessionId, to: SessionId }), bool()),
		/**
		 * The sessions `to` may send back to, after session `after` (in id order), at most `limit`: each once, however many
		 * grants it holds for it.
		 */
		owedTo: method(obj({ to: SessionId, after: opt(SessionId), limit: int({ min: 1, max: 100 }) }), arr(SessionId)),
		/** Forgets session `session`: its inbox, every grant it gave or holds, its sends' records. Safe to repeat. */
		forget: method(obj({ session: SessionId })),
	},
});

/**
 * The agent network of thing `thing`, living at `place`, as Share's note shows it (`network`): `none` while messaging,
 * reading answers and stopping are all switched off, else the thing and its place named; live as a switch flips and
 * the place is renamed. Read as the server; one per network, whoever's note shows it (`NetworkInEffect` holds it).
 */
export const AgentNetwork = agentToAgentPlugin.local("network", {
	version: 1,
	params: { thing: MessagesId, place: WorkspaceId },
	members: { network: NetworkShown },
});
