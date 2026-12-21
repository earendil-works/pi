// The agents' port forward tools (`pi__ports__forwards__list`, `__open`, `__close`, behind code mode), each given while
// its switch is on (`PORTS_SWITCHES`, the tool's last part). Each acts on the machine the calling conversation works
// on, read from the open harness at the call, through the held thing's Use methods, which the server checks again:
// Use, the agents' Work on that machine (the machine rule), its kind's carrier. A call is checked again first (its
// thing still the one in effect, its reference live with Use, its switch on now), so a call the model emitted before
// the harness dropped a tool is refused.
// Open and close go by port and are idempotent (one forward per port), so a call a restart cut off runs again and keeps
// its first run's answer (`api.memo`, per call task).

import {
	bool,
	type Context,
	described,
	forbidden,
	invalid,
	type JsonValue,
	nul,
	obj,
	opt,
	type ThingId,
	union,
	until,
	type WithTicks,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ConversationKey, conversationKey, type Location, switchOf } from "@earendil-works/pi-roam/v1/harness";
import type { ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, type HarnessTool, type HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { Forward, ForwardName, MachineForwards, Port, type PortsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { portsPlugin } from "./plugin.ts";
import { CLOSE_TOOL, LIST_TOOL, OPEN_TOOL } from "./tool-names.ts";
import { forwardsText, forwardText } from "./tool-text.ts";

/** The port forwards thing the tools act through. */
export type Held = HeldThing<typeof PortsKind>;

/** Where a conversation works now (`OpenHarness.location`); none when it works nowhere. */
export type LocationOf = (conversation: ConversationKey, context: Context) => Promise<Location | undefined>;

/**
 * What a call asks of the session: where its conversation works now (`locationOf`), and whether a thing is still the
 * port forwards in effect (`inEffect`: a nearer one made since, or none held any more, refuses the older one's tools).
 */
export type Session = {
	readonly locationOf: LocationOf;
	readonly inEffect: (thing: ThingId) => boolean;
};

/** The namespace's line: the kind's own tools' declaration gives it, for the forward tools too. */
export const PORTS_DESCRIPTION = "Port forwards: give a dev server on the machine you work on an address of its own.";

/** The three tools over `held`, in `PORTS_SWITCHES`' order; `session` names the machine and the thing in effect. */
export function portTools(held: Held, session: Session): readonly HarnessTool[] {
	return [listTool(held, session), openTool(held, session), closeTool(held, session)];
}

/** What the tools' answers say of a forward, once for their descriptions. */
const FORWARD_ANSWER =
	"A forward is { forward, port, name, public, opened, url, publicUrl }: url opens it for the owner signed in " +
	"(null while not known yet), publicUrl for anyone (only while public).";

/** A tool's `port` parameter. */
const PORT = described(Port, "The port a program listens on, on the machine you work on (localhost).");

/** `pi__ports__forwards__list`: the forwards of the machine the conversation works on. */
function listTool(held: Held, session: Session) {
	return defineTool({
		name: LIST_TOOL,
		description:
			"The port forwards of the machine you work on, and whether it can forward now: { status, forwards }. " +
			FORWARD_ANSWER,
		parameters: obj({}),
		structuredOutputSchema: MachineForwards,
		replay: "safe", // a read
		execute: async (_args, api, context) => {
			const { use, machine } = await callOf(held, LIST_TOOL, api, session, context);
			const listed = await use.forwardsOn({ machine }, context);
			return { output: [{ type: "text" as const, text: forwardsText(listed) }], structuredOutput: listed };
		},
	});
}

/** `pi__ports__forwards__open`: forwards a port of the machine the conversation works on. */
function openTool(held: Held, session: Session) {
	return defineTool({
		name: OPEN_TOOL,
		description:
			"Forward a port of the machine you work on, so a dev server there gets an address of its own: private to " +
			"the owner, or for anyone with `public: true` (no sign-in). One forward per port: a port already " +
			`forwarded gets the name and public given. Answers the forward. ${FORWARD_ANSWER}`,
		parameters: obj({
			port: PORT,
			name: opt(described(ForwardName, "A short name people see beside it (at most 40 characters).")),
			public: opt(described(bool(), "Whether anyone may open it without signing in (false by default).")),
		}),
		structuredOutputSchema: Forward,
		// One forward per port: a rerun after a restart forwards the same port again, and answers its first run's.
		replay: "safe",
		execute: async (args, api, context) =>
			forwardAnswer(
				await once(api, context, async () => {
					const { use, machine, conversation } = await callOf(held, OPEN_TOOL, api, session, context);
					return use.forwardPort({ machine, conversation, ...args }, context);
				}),
			),
	});
}

/** `pi__ports__forwards__close`: closes the forward of a port of the machine the conversation works on. */
function closeTool(held: Held, session: Session) {
	return defineTool({
		name: CLOSE_TOOL,
		description:
			"Close the forward of a port of the machine you work on: its addresses stop working. Answers " +
			"{ closed }: the forward closed, null when the port had none. Close only once what should come first is " +
			"over: tool calls of one reply run at the same time.",
		parameters: obj({ port: PORT }),
		structuredOutputSchema: Closed,
		// Closing a port again closes nothing more: a rerun after a restart answers its first run's.
		replay: "safe",
		execute: async ({ port }, api, context) => {
			const closed = await once(api, context, async () => {
				const { use, machine } = await callOf(held, CLOSE_TOOL, api, session, context);
				return { closed: await use.closePort({ machine, port }, context) };
			});
			const text = closed.closed === null ? `Port ${port} had no forward.` : `Closed the forward of port ${port}.`;
			return { output: [{ type: "text" as const, text }], structuredOutput: closed };
		},
	});
}

/** What close answers. */
const Closed = obj({ closed: union([Forward, nul()]) });

/** What a call works with: the held thing's Use now, the machine, the calling conversation. */
type Call = {
	readonly use: WithTicks<typeof PortsKind.contract, ["use"]>;
	readonly machine: MachineId;
	readonly conversation: ConversationKey;
};

/**
 * What a call of `tool` acts with, decided now: the thing (still the one in effect) and its reference (loading waited
 * out; any other state but live refused, as its grant is only its last value then) still granting Use with the tool's
 * switch on, and the machine the conversation works on.
 */
async function callOf(
	held: Held,
	tool: string,
	api: ToolExecutionApi,
	session: Session,
	context: Context,
): Promise<Call> {
	if (held.ref.state.value.kind === "loading") await settled(held, context);
	if (!session.inEffect(held.thing)) throw forbidden(`ports: ${tool} comes from port forwards no longer in effect`);
	const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
	if (use === undefined) throw forbidden("ports: forwarding ports is no longer given here");
	const off: readonly string[] = use.disabled.value;
	if (off.includes(switchOf(tool))) throw forbidden(`ports: ${tool} is switched off here`);
	const conversation = conversationKey(api.conversationId);
	const location = await session.locationOf(conversation, context);
	if (location === undefined) {
		throw invalid("args", "ports: this conversation works on no machine, so it has no ports to forward", {
			message: messages.message("noMachine"),
		});
	}
	return { use, machine: location.machine, conversation };
}

/** Waits until `held`'s reference leaves `loading` (its end ends the wait too); rejects only with `context`'s abort. */
async function settled(held: Held, context: Context): Promise<void> {
	try {
		await until(held.ref.state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}

/** The memo keeping a write's answer for the call's reruns. */
const ANSWER = portsPlugin.id("answer");

/** `write`'s answer, kept for the call: a rerun after a restart answers the first run's without writing again. */
async function once<T extends JsonValue>(api: ToolExecutionApi, context: Context, write: () => Promise<T>): Promise<T> {
	const kept = await api.memo<T>(ANSWER, context);
	if (kept !== undefined) return kept;
	return api.memo(ANSWER, await write(), context);
}

/** An open's answer: its text, the forward for scripts and for the card. */
function forwardAnswer(forward: Forward) {
	return {
		output: [{ type: "text" as const, text: forwardText(forward) }],
		structuredOutput: forward,
		details: forward,
	};
}
