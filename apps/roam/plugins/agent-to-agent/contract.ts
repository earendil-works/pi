// The agent to agent kind (`pi.agent-to-agent.messages`, "Agent to agent tools"): one of the agent tools, one per place (the
// nearest applies), seeded in Pi. Its thing in effect makes a network: a session's main agent may start with (send to,
// read the answers of, stop) another session whose thing in effect is the same thing and whose inbox is open, or any
// session with a thing in effect where its agents are Admin; each message it sent gives the receiver one send back.
// The kind's methods are the broker: the server decides each call by those rules for the calling session's agents
// (`caller`, never input) and acts on the other session as the server (`SessionControl`). One switch per tool and
// `manage` for the kind's own tools. Making one, switching it (Edit), hiding or showing it at a place (Disable here,
// Enable here), moving and removing it set a network: Admin, for people and agents alike (`placeAtLeast`). Data only
// (`@earendil-works/pi-roam/v1/agent-to-agent`): every facet imports it.

import {
	admin,
	arr,
	bool,
	type IdOf,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, switchSchemas } from "@earendil-works/pi-roam/v1/harness";
import { ANSWER_ENTRIES_MAX, ControlAnswer, SAID_MAX } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { agentToAgentPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The agent to agent tools' switches, in the order Settings shows them (each the last part of its tool's name). */
export const A2A_SWITCHES = ["send", "answer", "stop", "list"] as const;

/** One of the agent to agent tools' switches, or `manage` (see `A2A_SWITCHES`). */
const { Tool, Disabled } = switchSchemas(A2A_SWITCHES);

/**
 * A session's inbox: `open`, any session of its network may start with it; `replies`, only those it wrote to may write
 * back to it (one send per message it sent).
 */
export const Inbox = oneOf("open", "replies");

/** A session's inbox (see `Inbox`). */
export type Inbox = Static<typeof Inbox>;

/**
 * A session's inbox as its Settings shows it: the inbox in effect, whether it was set (`set: false`: the session's
 * default, `open`, or `replies` while Private), and whether the session is Private now (`private`).
 */
export const InboxState = obj({ inbox: Inbox, set: bool(), private: bool() });

/** A session's inbox as its Settings shows it (see `InboxState`). */
export type InboxState = Static<typeof InboxState>;

/** A message's text, as a session's input takes it. */
export const Message = str({ min: 1, max: SAID_MAX });

/** The tool call a send comes from (its Durable task's id): a restart places it once; its request id fits 200. */
export const CallId = str({ min: 1, max: 150 });

/** What an accepted send was: a message that starts a pair (and gives one reply back) or a reply spending one. */
export const Sent = obj({ as: oneOf("message", "reply") });

/** What an accepted send was (see `Sent`). */
export type Sent = Static<typeof Sent>;

/**
 * Another session's main conversation's newest final answers, as the sessions plugin reads them: whether it works now,
 * and each answer's words, when it was written and who sent the input it followed.
 */
export const Answers = ControlAnswer;

/** Another session's newest final answers (see `Answers`). */
export type Answers = ControlAnswer;

/**
 * A session `list` names: one the caller may start with (`start`: by its network, or `admin`: its agents are Admin
 * there), or one it may reply to (`reply`: it sent the caller messages not yet answered with a send).
 */
export const ListedSession = union([
	obj({ may: lit("start"), by: oneOf("network", "admin"), session: SessionId, name: str() }),
	obj({ may: lit("reply"), session: SessionId, name: str() }),
]);

/** A session `list` names (see `ListedSession`). */
export type ListedSession = Static<typeof ListedSession>;

/** One page of `list`: its sessions, and the cursor of the next page while more follow. */
export const ListPage = obj({ sessions: arr(ListedSession), next: opt(str()) });

/** One page of `list` (see `ListPage`). */
export type ListPage = Static<typeof ListPage>;

/** A `list` page's cursor as the tools pass it back. */
export const Cursor = str({ min: 1, max: 400 });

/** How many entries back `answer` may look (the sessions plugin's bound). */
const Entries = int({ min: 1, max: ANSWER_ENTRIES_MAX });

/**
 * The agent to agent kind: Read shows the switches; Use (the agents', Viewer) gives the broker's methods; Edit switches
 * tools (Admin, people and agents: it sets what a network may do). Made at Admin only. A session's inbox is its own
 * object (`SessionInbox`), decided at the session.
 */
export const MessagesKind = agentToAgentPlugin.thing("messages", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: admin },
	// Whoever may share a place sets its network: hiding, moving or removing one changes who reaches whom.
	placeAtLeast: admin,
	override: true,
	state: { disabled: Disabled },
	methods: {
		// One switch flipped in its value's transaction, the others kept: two at once both hold.
		switchTool: method(obj({ tool: Tool, on: bool() }), Disabled),
		/**
		 * Puts `message` in front of session `session`'s main agent, from the caller's (see the file's head): after its run
		 * ends, or into the run under way with `steer`.
		 */
		send: method(obj({ session: SessionId, message: Message, steer: opt(bool()), call: CallId }), Sent),
		/** Session `session`'s main conversation's newest final answers among its newest `entries` entries (1). */
		answer: method(obj({ session: SessionId, entries: opt(Entries) }), Answers),
		/** Stops session `session`'s main conversation's run: whatever runs when it lands. */
		stop: method(obj({ session: SessionId }), obj({ stopped: bool() })),
		/** The sessions the caller may start with, then those it may reply to, a page at a time. */
		list: method(obj({ cursor: opt(Cursor) }), ListPage),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["disabled"],
			atLeast: viewer,
		},
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "send", "answer", "stop", "list"],
			atLeast: viewer,
		},
		edit: { label: messages.message("tickEdit"), gives: ["read", "switchTool"], atLeast: admin },
	},
	input: obj({ disabled: Disabled }),
	seed: { name: "Agent to agent tools", input: { disabled: [] } },
});

/** An agent to agent thing's id. */
export type MessagesId = IdOf<typeof MessagesKind>;

/** An agent to agent thing's id as a schema (see `MessagesKind`). */
export const MessagesId = str<MessagesId>();
