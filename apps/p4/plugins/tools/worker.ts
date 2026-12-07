// The tools plugin on a session's worker: the coding tools' harness part (target §6). The agent gets Durable's coding
// tools that the nearest coding tools thing it holds (`override`: the last held) doesn't switch off (its `disabled`,
// read through Use), offered to the model (`direct`) and callable from scripts. A switch is followed, not only the
// grant: the part's `again` (`againWhen` over `disabled`) gives the part again when the switched-off set changes, so
// the next request lacks a tool switched off. A call is checked again: each tool waits out `loading`, then runs only
// while the reference is live, grants Use and the tool is not switched off now, so a call the model emitted before the
// harness dropped a tool is refused, and a call already running finishes (decision 116). The tools act on the
// conversation's environment (`api.env`, the machine part's), never on the thing; `read` fits the images it returns
// with the worker's one image processor (`WorkerRuntime.images`).

import { type Context, contribute, defineFacet, forbidden, until, withTicks } from "@earendil-works/p4/v1";
import {
	againWhen,
	createCodingTools,
	type Extension,
	type HarnessTool,
	type HeldThing,
	thingHarness,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import { CodingToolsKind } from "./contract.ts";
import { toolsPlugin } from "./plugin.ts";

/** A coding tools thing the agent holds. */
type Held = HeldThing<typeof CodingToolsKind>;

/**
 * One of Durable's tools as its extension gives it: annotating the `map` with it keeps each tool's own arguments
 * (inferred, the four tools' argument types would be joined into one no call satisfies).
 */
type DurableTool = NonNullable<Extension["tools"]>[number];

export default defineFacet((host) => {
	// The part reads `WorkerRuntime`: a registry is read from an object's `self` (a facet's setup only contributes), so
	// the part comes from a host-lifetime object of its own.
	contribute(host, toolsPlugin.id("coding-part"), (self) => {
		const durable = createCodingTools({ images: self.registry(WorkerRuntime).value.images }).tools ?? [];
		thingHarness(self, CodingToolsKind, (things) => {
			const nearest = things.at(-1);
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) return {};
			const disabled = use.disabled.value;
			return {
				tools: durable.filter((tool) => !disabled.includes(tool.name)).map((tool) => codingTool(tool, nearest)),
				// The switched-off set as one string, compared with `===`: Mario chose it over the repo's no-serialized-compare
				// rule (a rare flip; simple), so a rename or an equal list written again calls the part again no more.
				again: againWhen([use.disabled], (off) => [...off].sort().join(",")),
			};
		});
	});
});

/**
 * Durable's `tool` as it is (name, description, schemas, output limits, replay), offered to the model, refusing a call
 * once `held`'s reference no longer gives the agents Use or switches the tool off.
 */
function codingTool(tool: DurableTool, held: Held): HarnessTool {
	return {
		...tool,
		direct: true,
		execute: async (args, api, context) => {
			// A tool acts on the environment, never through the thing: nothing would reject it, so the reference's state
			// decides first, then its grant and its switch, read now. Loading (a link down a moment, a reload, an allow
			// being bound) says nothing about access: the call waits until it settles. In every other state but live
			// (failed, denied included, or ended) the grant and the state are only their last values: refused, on purpose.
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`tools: ${tool.name} is no longer given here`);
			if (use.disabled.value.includes(tool.name)) throw forbidden(`tools: ${tool.name} is switched off here`);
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
