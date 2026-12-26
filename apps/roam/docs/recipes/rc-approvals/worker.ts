// The bash approvals plugin on a session's worker: the gate on the agent's bash calls, installed always, deciding by the
// rules things the agents hold now (from the session or any place above it).
//
// The gate decides each call by the rules held (`rules.ts`): allow passes it, deny blocks it with the rule, ask parks
// it until a person answers; with no rules held a call runs. It asks by raising `BashApproval` from the call (its card
// shows under the call), and keeps the request and the command in the call's task (a memo); Things signals the
// settlement to that task (`RequestSettled`, the type's `notice: false`), which wakes the call. A parked call runs its
// gate again on every wake (the answer, an install, a reopened harness): a pass reads the settlement and lets the call
// run or refuses it; one before it raises again (the same call, the same request: the status a restart may have missed)
// and parks again. A call whose command changed since it was asked about (an earlier hook rewrote it) is refused: an
// approval is for the command a person read. A rules change wakes the parked calls: one parked under the old rules is
// decided by the new ones, and a question it no longer needs is withdrawn from the card and the Inbox.
//
// Rules that go (disabled, deleted, not inherited any more) decide nothing about a call a person was asked about: it
// waits on for the answer, and only a yes runs it. That is why the gate is no hook of the rules kind's part: such a hook
// goes with the last rules thing, and the call it parked wakes and runs without it.
import {
	type Context,
	contribute,
	defineFacet,
	type JsonValue,
	type NativeWatchable,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	defineExtension,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { againAll, againWhen, HarnessPlugins, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { BashApproval, RulesKind } from "./contract.ts";
import { approvalsPlugin } from "./plugin.ts";
import { type Decision, decide, parseRules, type Rules } from "./rules.ts";

/** The tool the gate is on: Durable's bash, the same name in a script's nested calls. */
const BASH = "bash";

/** Why the request is raised, as its card and the Inbox show it. */
const WHY = "The agent wants to run a command the bash rules ask about.";

/** The longest command a person is asked about: a longer one can't be shown whole, so it is refused. */
const COMMAND_MAX = 20_000;

/** The longest reason (`because`, the rule that asked) the request shows. */
const BECAUSE_MAX = 400;

/** What the gate asked about in a call's task: the request, and the command a person reads in it. */
type Asked = { readonly request: RequestId; readonly command: string };

/** The memo of a call's task holding its `Asked`. */
const ASKED = approvalsPlugin.id("asked");

export default defineFacet((host) => {
	// The gate reads `WorkerRuntime` (the session's id): a registry is read from an object's `self`.
	contribute(host, approvalsPlugin.id("gate"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		/** The rules held now, one parsed text per rules thing; not known (`undefined`) until the part was first called. */
		const held = self.writable<readonly Rules[] | undefined>(undefined);
		self.contribute(HarnessPlugins, [
			defineExtension({ name: approvalsPlugin.id("gate"), hooks: [gate(session, held)] }),
		]);
		// The part only says which rules are held. It is called also with none.
		thingHarness(self, RulesKind, (things) => {
			const readable = things.flatMap((thing) => {
				const read = withTicks(thing.ref, "read");
				return read === undefined ? [] : [read];
			});
			held.set(readable.map((read) => parseRules(read.rules.value)));
			if (readable.length === 0) return {};
			return {
				// A hook that does nothing, new with each change of the rules: an install wakes the parked calls.
				hooks: [hook(ToolTask, {})],
				// Each text as it is: a change calls the part again with the new rules.
				again: againAll(...readable.map((read) => againWhen([read.rules], (text) => text))),
			};
		});
	});
});

/** The gate on session `session`'s bash calls, by the rules held at each pass (`held`). */
function gate(session: SessionId, held: NativeWatchable<readonly Rules[] | undefined>) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			if (call.name !== BASH) return undefined;
			const command = typeof call.arguments.command === "string" ? call.arguments.command : "";
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked !== undefined && asked.command !== command)
				return { block: "The command changed after a person was asked about it." };
			// A plugin just reloaded waits a moment here: not known yet is not "no rules".
			const rules = (await until(held, (now) => now !== undefined, context)) ?? [];
			const decision = rules.length === 0 && asked !== undefined ? GONE : decide(rules, command);
			if (decision.verdict !== "ask") {
				// Decided without the answer (the rules changed while it waited): the question goes.
				if (asked !== undefined) await withdraw(session, asked.request, context);
				if (decision.verdict === "allow") return undefined;
				return { block: `The bash rules refuse this command (${decision.because}).` };
			}
			if (command.length > COMMAND_MAX)
				return { block: `This command is too long to show a person whole (${command.length} characters).` };
			const settled = asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
			if (settled?.kind === "value") return approved(settled.value) ? undefined : { block: refusal(settled.value) };
			// Not answered yet: raised from the call it gates; the same call raises the same request again.
			const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
			const input = { command, because: decision.because.slice(0, BECAUSE_MAX) };
			let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
			try {
				receipt = await raiseAsAgents(BashApproval, { input, why: WHY }, withRequestInvocation(gated, context));
			} catch (error) {
				// A pass while the type isn't back (its plugin reloading) waits on the request already asked.
				if (asked === undefined) throw error;
				return { sleep: { signals: [RequestSettled.key(asked.request)] } };
			}
			if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, command }, context);
			// Closed with no wake to come (its session archived while it waited): refused, never parked for good.
			if (receipt.status !== "open" && receipt.status !== "resolved")
				return { block: refusal({ status: receipt.status }) };
			return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
		},
	});
}

/** What decides a call a person was asked about once no rules are held any more: still their answer. */
const GONE: Decision = { verdict: "ask", because: "the rules that asked are gone" };

/** Whether a settlement says run it: resolved with a yes. */
function approved({ status, result }: RequestSettledValue): boolean {
	return status === "resolved" && isAllow(result);
}

/** Whether a resolved request's result is a yes (`{ allow: true }`): stored JSON. */
function isAllow(result: JsonValue | undefined): boolean {
	return typeof result === "object" && result !== null && "allow" in result && result.allow === true;
}

/** What the agent is told when its command won't run. */
function refusal({ status }: Pick<RequestSettledValue, "status">): string {
	if (status === "expired") return "Nobody approved this command in time.";
	if (status === "closed") return "The approval request was closed.";
	return "A person declined to run this command.";
}

/** Withdraws request `request` of session `session`: no one is asked any more. One that can't be leaves it open. */
async function withdraw(session: SessionId, request: RequestId, context: Context): Promise<void> {
	try {
		await chord(async (ctx) => {
			await (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx);
		}, context);
	} catch {
		// Only the question stays: the call is decided by the rules either way.
	}
}
