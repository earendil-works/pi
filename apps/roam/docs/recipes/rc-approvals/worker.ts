// The bash approvals plugin on a session's worker: the gate on the agent's bash calls, installed while the agents hold
// a rules thing (from the session or any place above it).
//
// The gate decides each call by the rules held (`rules.ts`): allow passes it, deny blocks it with the rule, ask parks
// it until a person answers. It asks by raising `BashApproval` from the call (its card shows under the call), and keeps
// the request and the command in the call's task (a memo); Things signals the settlement to that task
// (`RequestSettled`, the type's `notice: false`), which wakes the call. A parked call runs its gate again on every wake
// (the answer, an install, a reopened harness): a pass reads the settlement and lets the call run or refuses it; one
// before it raises again (the same call, the same request: the status a restart may have missed) and parks again. A
// call whose command changed since it was asked about (an earlier hook rewrote it) is refused: an approval is for the
// command a person read. A rules change gives the part again: a call parked under the old rules is decided by the new
// ones on its next wake, and a question it no longer needs is withdrawn from the card and the Inbox.
import {
	type Context,
	contribute,
	defineFacet,
	type JsonValue,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { againAll, againWhen, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { BashApproval, RulesKind } from "./contract.ts";
import { approvalsPlugin } from "./plugin.ts";
import { decide, parseRules, type Rules } from "./rules.ts";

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
	// The part reads `WorkerRuntime` (the session's id): a registry is read from an object's `self`.
	contribute(host, approvalsPlugin.id("gate"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		thingHarness(self, RulesKind, (things) => {
			const readable = things.flatMap((held) => {
				const read = withTicks(held.ref, "read");
				return read === undefined ? [] : [read];
			});
			if (readable.length === 0) return {};
			return {
				hooks: [
					gate(
						session,
						readable.map((read) => parseRules(read.rules.value)),
					),
				],
				// Each text as it is: a change gives the part again with the new rules.
				again: againAll(...readable.map((read) => againWhen([read.rules], (text) => text))),
			};
		});
	});
});

/** The gate on session `session`'s bash calls under `rules` (one parsed text per rules thing held). */
function gate(session: SessionId, rules: readonly Rules[]) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			if (call.name !== BASH) return undefined;
			const command = typeof call.arguments.command === "string" ? call.arguments.command : "";
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked !== undefined && asked.command !== command)
				return { block: "The command changed after a person was asked about it." };
			const decision = decide(rules, command);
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
