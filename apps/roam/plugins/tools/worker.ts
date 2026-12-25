// The tools plugin on a session's worker: the coding tools' harness part (target §6).
// A switch and the values are followed, not only the grant: the part is given again when the switched-off set or the
// values change (`againWhen` over `disabled`, `maxLines` and `maxBytes`), so the next request lacks a tool switched off
// (and the kind's own tools while `manage` is off, `managedPart`) and read and bash are made anew with the new limits. A call is checked again (its thing still the nearest
// given, its reference live with Use, the tool not switched off now), so a call the model emitted before the harness
// dropped a tool is refused; a call already running finishes. No coding tools thing held (a quiet place): no tools.
//
// The tools act on the conversation's environment (`api.env`), never on the thing.

import { type Context, contribute, defineFacet, forbidden, until, withTicks } from "@earendil-works/pi-roam/v1";
import { createCodingTools, type Extension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	type HarnessTool,
	type HeldThing,
	managedPart,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { agentTools } from "./agent-tools.ts";
import { CODING_SWITCHES, type CodingToolsId, CodingToolsKind } from "./contract.ts";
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
		const images = self.registry(WorkerRuntime).value.images;
		/** Durable's tools last made, with the limits they were made with: made anew only when the limits change. */
		let made:
			| { readonly maxLines: number; readonly maxBytes: number; readonly tools: readonly DurableTool[] }
			| undefined;
		const durableWith = (maxLines: number, maxBytes: number): readonly DurableTool[] => {
			if (made?.maxLines !== maxLines || made.maxBytes !== maxBytes)
				made = { maxLines, maxBytes, tools: createCodingTools({ images, maxLines, maxBytes }).tools ?? [] };
			return made.tools;
		};
		// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the
		// part again, and a tool built from the one before refuses its call from then on, also while that thing's
		// reference still lives (held further up).
		let nearestNow: CodingToolsId | undefined;
		const inEffect = (thing: CodingToolsId) => thing === nearestNow;
		thingHarness(self, CodingToolsKind, (things) => {
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) return managedPart(undefined);
			const disabled = use.disabled.value;
			return {
				tools: durableWith(use.maxLines.value, use.maxBytes.value)
					.filter((tool) => !disabled.some((name) => name === tool.name))
					.map((tool) => codingTool(tool, nearest, inEffect)),
				...managedPart(disabled),
				again: againAll(
					// The switches off (`manage` last) as one string in the kind's order, compared with `===`: an exception
					// to the repo's no-serialized-compare rule (a rare flip; simple). A rename or an equal list written again
					// doesn't call the part again.
					againWhen([use.disabled], (off) => CODING_SWITCHES.filter((name) => off.includes(name)).join(",")),
					againWhen([use.maxLines, use.maxBytes], (limit) => limit),
				),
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
