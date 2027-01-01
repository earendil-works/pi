// The machine rule (`MachineRules`), the one place that says who may use a machine: a person needs Use, an agent Work,
// the server (trusted code) always may. The caller's answer lists every tick the given ones give, so a person let in
// only by a kind's own tick (an SSH host's Edit) sees the machine but may not use it. Other plugins ask the running
// plugin for it, so a change here reaches plugins built long ago.

import { type Caller, type Ctx, callerKeyOf, forbidden } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { accessOfTicks } from "./access.ts";
import type { MachineAt, MachineDecision, MachineDenial, MachineRules } from "./contract.server.ts";
import { Machine } from "./contract.ts";
import { messages } from "./messages.ts";

/** The functions `MachineRules` hands out. */
export const MACHINE_RULES: MachineRules = {
	decide,
	// `machine` may be a caller's text: an inherited property of the answers object is no answer.
	decideIn: ({ given, machine, caller }) =>
		decisionOf(machine, caller, Object.hasOwn(given, machine) ? given[machine] : undefined),
	check: async (at, ctx) => {
		const decision = await decide(at, ctx);
		if (decision.kind !== "use") throw forbidden(decision.denial.text, { message: decision.denial.message });
	},
	requirements: ({ workspace, machine, caller }) => {
		const tick = tickOf(caller);
		return tick === undefined ? [] : [{ kind: "answer", workspace, thing: machine, caller, tick }];
	},
};

/** See `MachineRules.decide`. */
async function decide({ workspace, machine, caller }: MachineAt, ctx: Ctx): Promise<MachineDecision> {
	if (caller.kind === "server") return USE;
	const things = await ctx.get(Things, {});
	return decisionOf(
		machine,
		caller,
		await things.answerOf({ workspace, thing: machine, callerKey: callerKeyOf(caller) }, ctx),
	);
}

/** What the things layer answers a caller on a thing: nothing there without one. */
type Answer = { readonly implements: string; readonly ticks: readonly string[] } | null | undefined;

/** What `caller` may do on `machine`, by its `answer` there; none for a thing that is no machine. */
function decisionOf(machine: string, caller: Caller, answer: Answer): MachineDecision {
	if (caller.kind === "server") return USE;
	const ticks = answer?.implements === Machine.name ? answer.ticks : undefined;
	const kind = accessOfTicks(caller.kind === "agent" ? "agents" : "people", ticks);
	return kind === "use" ? USE : { kind, denial: denialOf(machine, caller, ticks !== undefined) };
}

/** Use: one value. */
const USE: MachineDecision = { kind: "use" };

/**
 * Why `caller` may not use `machine`: not available here (not `seen`: it gets nothing there), no Use (a person let in
 * otherwise), no Work (an agent let in otherwise).
 */
function denialOf(machine: string, caller: Caller, seen: boolean): MachineDenial {
	const key = !seen ? "notHere" : caller.kind === "agent" ? "noWork" : "noUse";
	return {
		text: `environments: machine ${machine} is not available to the caller here (${key})`,
		message: messages.message(key),
	};
}

/** The tick the rule asks of `caller`: Use of a person, Work of an agent; none of the server (it always may). */
function tickOf(caller: Caller): "use" | "work" | undefined {
	switch (caller.kind) {
		case "person":
			return "use";
		case "agent":
			return "work";
		case "server":
			return undefined;
	}
}
