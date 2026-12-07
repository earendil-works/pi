// The tools plugin on a session's worker: the coding tools' harness part (target §6). The agent gets Durable's coding
// tools whose ticks the nearest coding tools thing it holds grants (stacking `nearest`: the last held), each named as
// its tick, offered to the model (`direct`) and callable from scripts. A grant is checked twice: the published grant
// decides which tools are offered; each call checks the tick on the held reference once it is live (it waits out
// `loading`), so a call the model emitted before the harness dropped a tool is refused, and a call already running
// finishes (decision 116). The tools act on the conversation's environment (`api.env`, the machine part's), never on
// the thing; `read` fits the images it returns with the worker's one image processor (`WorkerRuntime.images`).

import { type Context, contribute, defineFacet, forbidden, until } from "@earendil-works/p4/v1";
import {
	createCodingTools,
	type Extension,
	type HarnessTool,
	type HeldThing,
	type ImageProcessor,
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
		const { images } = self.registry(WorkerRuntime).value;
		thingHarness(self, CodingToolsKind, (things) => {
			const nearest = things.at(-1);
			return nearest === undefined ? {} : { tools: codingTools(nearest, images) };
		});
	});
});

/**
 * Durable's coding tools whose ticks `held` grants as published, as they are (name, description, schemas, output
 * limits, replay), offered to the model, each refusing a call once its reference no longer grants its tick.
 */
function codingTools(held: Held, images: ImageProcessor): readonly HarnessTool[] {
	// The reference's own ticks, read as names: a tool's name is its tick's (decision 120 addendum). Read at each call:
	// Chord hands out a new set on every regrant.
	const live: { readonly state: Held["ref"]["state"]; readonly granted: ReadonlySet<string> } = held.ref;
	const given = (createCodingTools({ images }).tools ?? []).filter((tool) => held.granted.has(tool.name));
	return given.map(
		(tool: DurableTool): HarnessTool => ({
			...tool,
			direct: true,
			execute: async (args, api, context) => {
				// A tool acts on the environment, never through the thing: nothing would reject it, so the reference's state
				// decides first, then its grant. Loading (a link down a moment, a reload, an allow being bound) says nothing
				// about access: the call waits until it settles. In every other state but live (failed, denied included, or
				// ended) `granted` is only its last state: refused, on purpose.
				if (live.state.value.kind === "loading") await settled(live.state, context);
				if (live.state.value.kind !== "live" || !live.granted.has(tool.name)) {
					throw forbidden(`tools: ${tool.name} is no longer given here (its tick was taken back)`);
				}
				return tool.execute(args, api, context);
			},
		}),
	);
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
