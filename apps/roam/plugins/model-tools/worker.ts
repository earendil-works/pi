// The model tools plugin on a session's worker: the model tools' harness part (target §6) and their agent tools.
// A switch is followed, not only the grant: the part is given again when the switched-off set changes (`againWhen` over
// `disabled`), so the next request lacks a tool switched off, and the kind's own tools while `manage` is off
// (`managedPart`). A call is checked again (its thing still the nearest
// given, its reference live with Use, its switch on now), so a call the model emitted before the harness dropped a tool
// is refused; a call already running finishes. No model tools thing held: no tools.
//
// The tools call models through the harness's `Models` (`api.models`), fetched for the call by the providers plugin
// (`TypedModels`), and write images through the conversation's environment (`api.env`), never through the thing.

import { type Context, contribute, defineFacet, forbidden, until, withTicks } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { MachineUploads } from "@earendil-works/pi-roam/v1/worker/environments";
import {
	againWhen,
	type CodeModeTool,
	type HarnessTool,
	type HeldThing,
	managedPart,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { TypedModels } from "@earendil-works/pi-roam/v1/worker/providers";
import { agentTools } from "./agent-tools.ts";
import { MODEL_SWITCHES, MODEL_TOOLS, type ModelTool, type ModelToolsId, ModelToolsKind } from "./contract.ts";
import { modelCalls } from "./model-calls.ts";
import { modelToolsPlugin } from "./plugin.ts";

/** A model tools thing the agent holds. */
type Held = HeldThing<typeof ModelToolsKind>;

export default defineFacet((host, self) => {
	agentTools(self);
	// The part reads registries: a registry is read from an object's `self` (a facet's setup only contributes), so the
	// part comes from a host-lifetime object of its own.
	contribute(host, modelToolsPlugin.id("part"), (self) => {
		const typed = self.registry(TypedModels);
		const uploads = self.registry(MachineUploads);
		const calls = modelCalls({
			typed: () => typed.value,
			session: self.registry(WorkerRuntime).value.session,
			uploads: (env, context) => uploads.value.folder(env, context),
		});
		/** Each tool with the switches that give it: `models` with either. */
		const switched: readonly { readonly tool: CodeModeTool; readonly by: readonly ModelTool[] }[] = [
			{ tool: calls.models, by: MODEL_TOOLS },
			{ tool: calls.classify, by: ["classifiers"] },
			{ tool: calls.images, by: ["images"] },
		];
		// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the
		// part again, and a tool built from the one before refuses its call from then on.
		let nearestNow: ModelToolsId | undefined;
		const inEffect = (thing: ModelToolsId) => thing === nearestNow;
		thingHarness(self, ModelToolsKind, (things) => {
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) return managedPart(undefined);
			const disabled = use.disabled.value;
			const on = (by: readonly ModelTool[]) => by.some((name) => !disabled.includes(name));
			return {
				tools: switched.filter(({ by }) => on(by)).map(({ tool, by }) => guarded(tool, by, nearest, inEffect)),
				...(on(MODEL_TOOLS) ? {} : { description: "Model tools: settings only." }),
				...managedPart(disabled),
				// The switches off (`manage` last) as one string in the kind's order, compared with `===`: an exception to
				// the repo's no-serialized-compare rule (a rare flip; simple), as the coding tools' part does.
				again: againWhen([use.disabled], (off) => MODEL_SWITCHES.filter((name) => off.includes(name)).join(",")),
			};
		});
	});
});

/**
 * `tool` offered to the model, refusing a call once `held` is no longer the thing in effect (`inEffect`), its reference
 * no longer gives the agents Use, or it switches off every switch of `by`.
 */
function guarded(
	tool: CodeModeTool,
	by: readonly ModelTool[],
	held: Held,
	inEffect: (thing: ModelToolsId) => boolean,
): HarnessTool {
	return {
		...tool,
		execute: async (args, api, context) => {
			// Loading (a link down a moment, a reload) says nothing about access: the call waits until it settles. In every
			// other state but live the grant and the switches are only their last values: refused, on purpose.
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			if (!inEffect(held.thing))
				throw forbidden(`model-tools: ${tool.name} comes from model tools no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`model-tools: ${tool.name} is no longer given here`);
			const off = use.disabled.value;
			if (by.every((name) => off.includes(name))) throw forbidden(`model-tools: ${tool.name} is switched off here`);
			return tool.execute(args, api, context);
		},
	};
}

/**
 * Waits until `state` leaves `loading` (its reference ending ends the wait too); rejects only with `context`'s abort
 * reason.
 */
async function settled(state: Held["ref"]["state"], context: Context): Promise<void> {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}
