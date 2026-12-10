// The tools plugin on a session's worker: the coding tools' harness part (target §6). The agent gets Durable's coding
// tools that the nearest coding tools thing it holds (`override`: the last held; none held, as in a quiet place: no
// tools) doesn't switch off (its `disabled`, read through Use), offered to the model (`direct`) and callable from
// scripts. A switch is followed, not only the grant: the part's `again` (`againWhen` over `disabled`) gives the part
// again when the switched-off set changes, so the next request lacks a tool switched off. A call is checked again:
// each tool waits out `loading`, then runs only while its thing is still the nearest the part was last given, its
// reference is live and grants Use, and the tool is not switched off now; so a call the model emitted before the
// harness dropped a tool (switched off, or replaced by a nearer thing's) is refused, and a call already running
// finishes (decision 116). The tools act on the conversation's environment (`api.env`, the machine part's), never on
// the thing; `read` fits the images it returns with the worker's one image processor (`WorkerRuntime.images`). The
// kind's tools for the agents (make, read, switch) are `agent-tools.ts`'.

import { type Context, contribute, defineFacet, forbidden, until, withTicks } from "@earendil-works/p4/v1";
import {
	createCodingTools,
	type Extension,
	type HarnessTool,
	type HeldThing,
	thingHarness,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import { againWhen } from "@earendil-works/p4/v1/worker/harness";
import { agentTools } from "./agent-tools.ts";
import { CODING_TOOLS, type CodingToolsId, CodingToolsKind } from "./contract.ts";
import { toolsPlugin } from "./plugin.ts";

/** A coding tools thing the agent holds. */
type Held = HeldThing<typeof CodingToolsKind>;

/**
 * One of Durable's tools as its extension gives it: typing `codingTool`'s parameter with it keeps each tool's own
 * arguments (inferred, the four tools' argument types would be joined into one no call satisfies).
 */
type DurableTool = NonNullable<Extension["tools"]>[number];

export default defineFacet((host, self) => {
	agentTools(self);
	// The part reads `WorkerRuntime`: a registry is read from an object's `self` (a facet's setup only contributes), so
	// the part comes from a host-lifetime object of its own.
	contribute(host, toolsPlugin.id("coding-part"), (self) => {
		const durable = createCodingTools({ images: self.registry(WorkerRuntime).value.images }).tools ?? [];
		// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the part
		// again, and a tool built from the one before refuses its call from then on, also while that thing's reference
		// still lives (held further up).
		let nearestNow: CodingToolsId | undefined;
		const inEffect = (thing: CodingToolsId) => thing === nearestNow;
		thingHarness(self, CodingToolsKind, (things) => {
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) return {};
			const disabled = use.disabled.value;
			return {
				tools: durable
					.filter((tool) => !disabled.some((name) => name === tool.name))
					.map((tool) => codingTool(tool, nearest, inEffect)),
				// The tools switched off as one string in the kind's order, compared with `===`: Mario chose it over the
				// repo's no-serialized-compare rule (a rare flip; simple). A rename or an equal list written again calls the
				// part again no more.
				again: againWhen([use.disabled], (off) => CODING_TOOLS.filter((tool) => off.includes(tool)).join(",")),
			};
		});
	});
});

/**
 * Durable's `tool` as it is (name, description, schemas, output limits, replay), offered to the model, refusing a call
 * once `held` is no longer the thing in effect (`inEffect`), its reference no longer gives the agents Use, or it
 * switches the tool off.
 */
function codingTool(tool: DurableTool, held: Held, inEffect: (thing: CodingToolsId) => boolean): HarnessTool {
	return {
		...tool,
		direct: true,
		execute: async (args, api, context) => {
			// A tool acts on the environment, never through the thing: nothing would reject it, so the reference's state
			// decides first, then which thing is in effect, its grant and its switch, read now. Loading (a link down a
			// moment, a reload, an allow being bound) says nothing about access: the call waits until it settles. In every
			// other state but live (failed, denied included, or ended) the grant and the state are only their last values:
			// refused, on purpose.
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			if (!inEffect(held.thing)) throw forbidden(`tools: ${tool.name} comes from coding tools no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`tools: ${tool.name} is no longer given here`);
			if (use.disabled.value.some((name) => name === tool.name)) {
				throw forbidden(`tools: ${tool.name} is switched off here`);
			}
			return tool.execute(args, api, context);
		},
	};
}

/**
 * Waits until `state` leaves `loading` (its reference ending ends the wait too, the watch with it); rejects only with
 * `context`'s abort reason.
 */
async function settled(state: Held["ref"]["state"], context: Context): Promise<void> {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}
