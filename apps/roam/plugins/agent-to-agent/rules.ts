// The agent to agent rules (the brief's §7, "the rules as built"): whether a session's main agent (S) may start with
// another session (T) by `send`, `answer` or `stop`, or reply to it with a `send`, decided from facts the server read
// (`facts.ts`). Pure: one function over plain data, so every rule is a row of a table in its test.
//
// Starting needs a thing in effect at both (none at either: nothing, for Admin agents too), and either the same thing
// in effect at both (one network: an Override here fences its place both ways) with T's inbox open, or S's agents Admin
// at T (a role row or an elevation, as the things layer reads it), which passes the network and the inbox. A reply needs
// none of that: one grant left from a message T sent S, and only for `send`. T must be another live session. Whether
// the call came through the caller's own thing in effect with the verb's switch on is decided before (`Called`, the
// broker's one check), so the network here is that thing.

import type { SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import type { Inbox, InboxState } from "./contract.ts";

/** What the broker does for another session: `send` (which may be a reply), `answer` or `stop`. */
export type Verb = "send" | "answer" | "stop";

/** The thing a call came through, as the caller's session has it now. */
export type Called =
	/** The nearest agent to agent thing at the caller's session, with the verb's switch on. */
	| { readonly kind: "in-effect" }
	/** Another one is nearer now, or none is given there any more. */
	| { readonly kind: "not-in-effect" }
	/** In effect, its switch for the verb off. */
	| { readonly kind: "switched-off" };

/** The other session as the server reads it now. */
export type Target =
	/** No live session of the caller's reach: archived, removed, no session, or unknown. */
	| { readonly kind: "gone" }
	/**
	 * A live session: its name, its thing in effect (`undefined`: none, hidden or never made), its inbox in effect, and
	 * whether the caller's agents are Admin there now.
	 */
	| {
			readonly kind: "live";
			readonly name: string;
			readonly network: ThingId | undefined;
			readonly inbox: Inbox;
			readonly admin: boolean;
	  };

/** What one call asks: its verb, the caller's network, whether it names the caller's own session, and the target. */
export type Facts = {
	readonly verb: Verb;
	/** The caller's thing in effect, which the call came through: the network it starts in. */
	readonly network: ThingId;
	/** Whether the target is the caller's own session. */
	readonly self: boolean;
	readonly target: Target;
	/** Whether the target sent the caller a message it has not yet replied to (a grant left). */
	readonly grant: boolean;
};

/** Why a call is refused, one per rule (the first two `Called`'s). */
export type Refusal =
	| "not-in-effect"
	| "switched-off"
	| "self"
	| "gone"
	| "no-thing"
	| "other-network"
	| "replies-only";

/** What the broker does with a call: start (a message, or a read or a stop), spend a reply, or refuse. */
export type Decision =
	| { readonly kind: "start" }
	| { readonly kind: "reply" }
	| { readonly kind: "refused"; readonly why: Refusal };

/** Decides a call by the rules (see the file's head). */
export function decide({ verb, network, self, target, grant }: Facts): Decision {
	if (self) return refused("self");
	if (target.kind === "gone") return refused("gone");
	const starts = startRefusal(network, target);
	if (starts === undefined) return START;
	return verb === "send" && grant ? REPLY : refused(starts);
}

/** Why live `target` can't be started with from network `network` (`undefined`: it can). */
export function startRefusal(network: ThingId, target: Extract<Target, { kind: "live" }>): Refusal | undefined {
	if (target.network === undefined) return "no-thing";
	if (target.admin) return undefined;
	if (target.network !== network) return "other-network";
	return target.inbox === "open" ? undefined : "replies-only";
}

const START: Decision = { kind: "start" };

const REPLY: Decision = { kind: "reply" };

/** A refusal for `why`. */
function refused(why: Refusal): Decision {
	return { kind: "refused", why };
}

/** The words of refusal `why` for a call about session `session`, for the agent that made it. */
export function refusalText(why: Refusal, session: SessionId): string {
	switch (why) {
		case "not-in-effect":
			return "agent-to-agent: the Agent to agent tools thing these tools came from is no longer in effect for your session";
		case "switched-off":
			return "agent-to-agent: this tool is switched off here";
		case "self":
			return "agent-to-agent: that is your own session";
		case "gone":
			return `agent-to-agent: no live session ${session} (archived, removed or never made)`;
		case "no-thing":
			return `agent-to-agent: session ${session} has no Agent to agent tools in effect, so it takes no messages`;
		case "other-network":
			return `agent-to-agent: session ${session} is in another Agent to agent network than yours`;
		case "replies-only":
			return `agent-to-agent: session ${session} takes only replies: it may be written to once it wrote to you`;
	}
}

/** A session's inbox as set: what was set, and whether the session was Private then. */
export type InboxRow = { readonly inbox: Inbox; readonly whilePrivate: boolean };

/**
 * The inbox in effect of a session Private or not (`private`) whose inbox was set as `row` (`undefined`: never): the one
 * set while it was as Private as now, else its default, `replies` while Private and `open` otherwise. So turning Private
 * on makes an inbox set open read as `replies`, and turning it off again brings that one back.
 */
export function inboxState(row: InboxRow | undefined, isPrivate: boolean): InboxState {
	if (row !== undefined && row.whilePrivate === isPrivate) return { inbox: row.inbox, set: true, private: isPrivate };
	return { inbox: isPrivate ? "replies" : "open", set: false, private: isPrivate };
}
