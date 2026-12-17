// The `subagent` tool as the subagent tools thing in effect offers it (target §6): a call is checked again when it
// runs (its thing still the nearest given, its reference live with Use, the switch on now), so a call the model emitted
// before the harness dropped the tool is refused; a call already running finishes.

import { type Context, forbidden, until, withTicks } from "@earendil-works/p4/v1";
import type { DirectTool, HeldThing } from "@earendil-works/p4/v1/worker/harness";
import type { SubagentToolsId, SubagentToolsKind } from "./contract.ts";

/** A subagent tools thing the agent holds. */
export type HeldSubagentTools = HeldThing<typeof SubagentToolsKind>;

/**
 * `tool` refusing a call once `held` is no longer the thing in effect (`inEffect`), its reference no longer gives the
 * agents Use, or it switches subagents off.
 */
export function gatedTool<P extends object>(
	tool: DirectTool<P>,
	held: HeldSubagentTools,
	inEffect: (thing: SubagentToolsId) => boolean,
): DirectTool<P> {
	return {
		...tool,
		execute: async (args, api, context) => {
			// Nothing on the thing rejects the call, so the reference's state decides first, then which thing is in effect,
			// its grant and its switch, read now. Loading (a link down a moment, a reload) says nothing about access: the
			// call waits until it settles. In every other state but live the grant and the switch are only their last
			// values: refused, on purpose.
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			if (!inEffect(held.thing))
				throw forbidden("subagents: subagent comes from subagent tools no longer in effect");
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden("subagents: subagent is no longer given here");
			if (!use.enabled.value) throw forbidden("subagents: subagents are switched off here");
			return tool.execute(args, api, context);
		},
	};
}

/**
 * Waits until `state` leaves `loading` (its reference ending ends the wait too, the watch with it); rejects only with
 * `context`'s abort reason.
 */
async function settled(state: HeldSubagentTools["ref"]["state"], context: Context): Promise<void> {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}
