// The agent to agent kind's methods on the server (`MessagesKind`): the broker between sessions. Each call is the
// calling session's agents' (`caller`, from the principal, never input) through one thing; the server reads the facts
// (`facts.ts`) as itself, decides by the rules (`rules.ts`) and then acts on the other session as the server through
// the sessions plugin's `SessionControl` (its worker started if down): an input by `{ kind: "agent", session, name }`,
// a read of its newest answers, a Stop. Every send is recorded by its request id (`a2a:<S>:<task>`, the tool call's
// task): a message that started records itself and gives the receiver one send back once it was placed, a reply spends
// the oldest grant and records itself pending before it is placed, so a request seen again answers what it was and
// neither grants nor spends again.

import {
	BACKGROUND_CONTEXT,
	type Caller,
	type Ctx,
	forbidden,
	type Host,
	isChordError,
	type PiRoamPrincipal,
	PluginError,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { Answers, ListPage, MessagesId, Sent } from "./contract.ts";
import { type InEffect, inEffectAt, type LiveSession, sessionNow, targetOf } from "./facts.ts";
import { listPage } from "./list.ts";
import { A2AStore } from "./own.server.ts";
import { agentToAgentPlugin } from "./plugin.ts";
import { forgetRemoved } from "./removed.ts";
import { type Called, decide, refusalText, type Verb } from "./rules.ts";

/** What the broker works with: the thing called, its caller, its switches off now and the server's host. */
export type Broker = {
	readonly thing: MessagesId;
	readonly caller: Caller;
	/** The thing's switches off, read at the call. */
	readonly disabled: () => readonly string[];
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
};

/** A send's arguments (see `MessagesKind.send`). */
type Send = { session: SessionId; message: string; steer?: boolean; call: string };

/** The kind's broker methods for `broker`'s caller (see the file's head). */
export function brokerMethods(broker: Broker) {
	const { host } = broker;
	return {
		send: (args: Send, ctx: Ctx<PiRoamPrincipal>): Promise<Sent> =>
			host.root((root) => sent(broker, args, root), ctx),
		answer: (
			{ session, entries }: { session: SessionId; entries?: number },
			ctx: Ctx<PiRoamPrincipal>,
		): Promise<Answers> =>
			host.root(async (root) => {
				await decided(broker, callerSession(broker.caller), "answer", session, root);
				const control = await root.get(SessionControl, { session });
				return control.answer(entries === undefined ? {} : { entries }, root);
			}, ctx),
		stop: ({ session }: { session: SessionId }, ctx: Ctx<PiRoamPrincipal>): Promise<{ stopped: boolean }> =>
			host.root(async (root) => {
				await decided(broker, callerSession(broker.caller), "stop", session, root);
				// Always through its Stop: the worker checks the real run (none: nothing stopped).
				return (await root.get(SessionControl, { session })).stop({}, root);
			}, ctx),
		// The sessions are read as the server, but those where the caller's agents are Admin as they see them: `ctx`.
		list: ({ cursor }: { cursor?: string }, ctx: Ctx<PiRoamPrincipal>): Promise<ListPage> =>
			host.root(async (root) => {
				const from = callerSession(broker.caller);
				const { mine } = await calledThrough(broker, from, "list", root);
				return listPage({ from, mine, replies: !broker.disabled().includes("send"), ctx, root }, cursor);
			}, ctx),
	};
}

/**
 * `args`' send for `broker`'s caller, in `root` (the server's): a request recorded already answers what it was; else
 * decided, then a message placed and recorded with its grant, or a reply recorded pending with the grant it spends,
 * placed, then recorded placed.
 */
async function sent(
	broker: Broker,
	{ session, message, steer, call }: Send,
	root: Ctx<PiRoamPrincipal>,
): Promise<Sent> {
	const from = callerSession(broker.caller);
	const request = `a2a:${from}:${call}`;
	const store = await root.get(A2AStore, {});
	const known = await store.sent({ request }, root);
	if (known !== null) return answered(known, session);
	const { decision, own } = await decided(broker, from, "send", session, root);
	const input = {
		text: message,
		author: { kind: "agent", session: from, name: own.name },
		requestId: request,
		whenBusy: steer === true ? "steer" : "followUp",
	} as const;
	if (decision === "start") {
		await (await root.get(SessionControl, { session })).send(input, root);
		// Placed: a request seen again places once (its id), and grants once (its record).
		const as = await store.started({ request, from, to: session }, root);
		await forgetRemoved([from, session], root);
		return answered(as, session);
	}
	const spent = await store.replied({ request, from, to: session }, root);
	if (spent.kind === "known") return answered(spent.as, session);
	// Spent meanwhile by a send beside this one: none left.
	if (spent.kind === "none") throw forbidden(refusalText("replies-only", session));
	// From here the grant is spent. It comes back when the reply surely went nowhere: a failure before it was sent, or
	// the session's refusal. Any other failure (a lost acknowledgement) may hide a placed reply: the grant stays spent
	// and the record pending. A lost acknowledgement may cost a reply, never place one twice.
	const giveBack = () =>
		broker.host.root(async (own) => {
			await (await own.get(A2AStore, {})).unreplied({ request, grant: spent.grant }, own);
			await forgetRemoved([from, session], own);
		}, BACKGROUND_CONTEXT);
	let control: Reference<typeof SessionControl>;
	try {
		await forgetRemoved([from, session], root);
		control = await root.get(SessionControl, { session });
	} catch (error) {
		await giveBack();
		throw error;
	}
	try {
		await control.send(input, root);
	} catch (error) {
		if (!refused(error)) throw outcomeUnknown(session, error);
		await giveBack();
		throw error;
	}
	await store.placed({ request }, root);
	return { as: "reply" };
}

/** What a send recorded as `as` answers: a pending reply's outcome is unknown, never a success. */
function answered(as: "message" | "reply" | "pending", session: SessionId): Sent {
	if (as === "pending") throw outcomeUnknown(session, undefined);
	return { as };
}

/** The failure of a reply that may or may not have reached session `session` (`error` why, when known). */
function outcomeUnknown(session: SessionId, error: unknown): PluginError {
	const why = error instanceof Error ? ` (${error.message})` : "";
	return new PluginError(
		OUTCOME_UNKNOWN,
		`agent-to-agent: the reply to session ${session} is under way or its outcome is unknown${why}; its grant is spent`,
	);
}

/** The code of a reply whose outcome is unknown (see `outcomeUnknown`). */
const OUTCOME_UNKNOWN = agentToAgentPlugin.id("outcome-unknown");

/** Whether `error` is a definite refusal of the call (it acted on nothing), not a failure of its way there or back. */
function refused(error: unknown): boolean {
	return isChordError(error, "forbidden") || isChordError(error, "invalid") || isChordError(error, "gone");
}

/**
 * Session `from`'s own live session and its thing in effect, when that is `broker`'s thing with switch `tool` on (the
 * call came through it): the one check of the thing called through. Else the refusal in words.
 */
async function calledThrough(
	broker: Broker,
	from: SessionId,
	tool: Verb | "list",
	root: Ctx<PiRoamPrincipal>,
): Promise<{ readonly mine: InEffect; readonly own: LiveSession }> {
	const own = await sessionNow(from, root);
	if (own === undefined) throw forbidden("agent-to-agent: your session's work ended");
	const mine = await inEffectAt(from, root);
	const called: Called =
		mine?.thing !== broker.thing ? NOT_IN_EFFECT : broker.disabled().includes(tool) ? SWITCHED_OFF : IN_EFFECT;
	if (called.kind === "in-effect") return { mine: mine!, own };
	throw forbidden(refusalText(called.kind, from));
}

/**
 * Decides verb `verb` of `from`'s agents on session `target` through `broker`'s thing, read in `root`: what to do
 * (`start` or `reply`) and the caller's own session, or the refusal in words. The facts are read at the call: a change
 * of the network, an inbox or a role racing the call may let this one call through, as any read taken at a call may.
 */
async function decided(
	broker: Broker,
	from: SessionId,
	verb: Verb,
	target: SessionId,
	root: Ctx<PiRoamPrincipal>,
): Promise<{ readonly decision: "start" | "reply"; readonly own: LiveSession }> {
	const { own } = await calledThrough(broker, from, verb, root);
	const self = target === from;
	const facts = {
		verb,
		network: broker.thing,
		self,
		// Nothing more is read for a call refused already.
		target: self ? GONE : await targetOf(from, target, root),
		grant: !self && verb === "send" && (await (await root.get(A2AStore, {})).owes({ from: target, to: from }, root)),
	};
	const decision = decide(facts);
	if (decision.kind === "refused") throw forbidden(refusalText(decision.why, target));
	return { decision: decision.kind, own };
}

const IN_EFFECT: Called = { kind: "in-effect" };
const NOT_IN_EFFECT: Called = { kind: "not-in-effect" };
const SWITCHED_OFF: Called = { kind: "switched-off" };
const GONE = { kind: "gone" } as const;

/** The session whose agents `caller` is; refused for anyone else (people switch the tools, never use them). */
function callerSession(caller: Caller): SessionId {
	if (caller.kind !== "agent") throw forbidden("agent-to-agent: only a session's agents message other sessions");
	return caller.session;
}
