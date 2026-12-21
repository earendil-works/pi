// The bash approvals plugin on a session's worker: the gate on the agent's bash calls, installed while the agents hold
// a rules thing (from the session or any place above it).
//
// The gate decides each call by the rules held (`rules.ts`): allow passes it, deny blocks it with the rule, ask parks
// it until a person answers. A parked call runs its gate again on every wake (the answer, an install, a reopened
// harness), so the gate raises the request from the call each time (the same call: the same request, its card under
// the call) and reads its settlement, which Things signals to the call's task (`RequestSettled`, the type's `notice:
// false`); none yet: it parks on it. A rules change gives the part again: a call parked under the old rules is decided
// by the new ones on its next wake.
import { contribute, defineFacet, withTicks } from "@earendil-works/p4/v1";
import {
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	type SignalState,
	ToolTask,
	withRequestInvocation,
} from "@earendil-works/p4/v1/worker";
import { againAll, againWhen, thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { BashApproval, RulesKind } from "./contract.ts";
import { approvalsPlugin } from "./plugin.ts";
import { decide, parseRules, type Rules } from "./rules.ts";

/** The tool the gate is on: Durable's bash, the same name in a script's nested calls. */
const BASH = "bash";

/** Why the request is raised, as its card and the Inbox show it. */
const WHY = "The agent wants to run a command the bash rules ask about.";

/** The longest command the request shows: a longer one is cut, and says so. */
const SHOWN_MAX = 19_000;

export default defineFacet((host) => {
	contribute(host, approvalsPlugin.id("gate"), (self) => {
		thingHarness(self, RulesKind, (things) => {
			const readable = things.flatMap((held) => {
				const read = withTicks(held.ref, "read");
				return read === undefined ? [] : [read];
			});
			if (readable.length === 0) return {};
			return {
				hooks: [gate(readable.map((read) => parseRules(read.rules.value)))],
				// Each text as it is: a change gives the part again with the new rules.
				again: againAll(...readable.map((read) => againWhen([read.rules], (text) => text))),
			};
		});
	});
});

/** The gate on bash calls under `rules` (one parsed text per rules thing held). */
export function gate(rules: readonly Rules[]) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			if (call.name !== BASH) return undefined;
			const command = typeof call.arguments.command === "string" ? call.arguments.command : "";
			const decision = decide(rules, command);
			if (decision.verdict === "allow") return undefined;
			if (decision.verdict === "deny") return { block: `The bash rules refuse this command (${decision.because}).` };
			// Raised from the call it gates: the same call raises the same request again on every pass.
			const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
			const { request } = await raiseAsAgents(
				BashApproval,
				{ input: { command: shown(command), because: decision.because }, why: WHY },
				withRequestInvocation(gated, context),
			);
			const settled = await api.readSignal(RequestSettled, request, context);
			if (settled === undefined) return { sleep: { signals: [RequestSettled.key(request)] } };
			return approved(settled) ? undefined : { block: refusal(settled) };
		},
	});
}

/** Whether a settlement says run it: resolved with a yes. */
function approved(settled: SignalState<RequestSettledValue>): boolean {
	if (settled.kind !== "value" || settled.value.status !== "resolved") return false;
	const { result } = settled.value;
	return typeof result === "object" && result !== null && "allow" in result && result.allow === true;
}

/** What the agent is told when its command won't run. */
function refusal(settled: SignalState<RequestSettledValue>): string {
	if (settled.kind !== "value") return "The approval request went unanswered.";
	const { status } = settled.value;
	if (status === "expired") return "Nobody approved this command in time.";
	if (status === "closed") return "The approval request was closed.";
	return "A person declined to run this command.";
}

/** The command as the request shows it. */
function shown(command: string): string {
	return command.length <= SHOWN_MAX
		? command
		: `${command.slice(0, SHOWN_MAX)}\n… (cut: ${command.length} characters)`;
}
