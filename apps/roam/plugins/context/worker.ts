// The context plugin on a session's worker: the context tools' harness part (target §6) and their agent tools.
// The part follows the thing in effect's state, not only the grant: it is given again when the switches off or its
// values change (`againWhen`), so the next request lacks a tool switched off, and the kind's own tools while `manage`
// is off (`managedPart`), and a search's default hit count is the new one. A call is checked again (its thing still the nearest given, its reference live with Use, its tool not
// switched off now), so a call the model emitted before the harness dropped a tool is refused; a call already running
// finishes. No context tools thing held (a quiet place): no tools, the kind's own neither.

import { type Context, defineFacet, forbidden, until, withTicks } from "@earendil-works/pi-roam/v1";
import {
	againAll,
	againWhen,
	type HarnessTool,
	type HeldThing,
	managedPart,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CONTEXT_TOOLS_DECLARATION } from "./agent-tools.ts";
import { CONTEXT_SWITCHES, type ContextTool, type ContextToolsId, ContextToolsKind } from "./contract.ts";
import { handoffTool } from "./handoff.ts";
import { historyRead, historySearch, historySection } from "./history-tools.ts";
import { HANDOFF_TOOL, READ_TOOL, SEARCH_TOOL } from "./own.ts";

/** A context tools thing the agent holds. */
type Held = HeldThing<typeof ContextToolsKind>;

/** Each tool's switch, by the tool's installed name. */
const SWITCHES: Readonly<Record<string, ContextTool>> = {
	[SEARCH_TOOL]: "search",
	[READ_TOOL]: "read",
	[HANDOFF_TOOL]: "handoff",
};

export default defineFacet((_host, self) => {
	thingTools(self, ContextToolsKind, CONTEXT_TOOLS_DECLARATION);
	// The section and the read and handoff tools don't depend on the thing: made once, so a part called again with an
	// unchanged search limit installs nothing new.
	const section = historySection();
	const read = historyRead();
	const handoff = handoffTool();
	/** The search tool last made, with the hit count it was made with. */
	let search: { readonly limit: number; readonly tool: HarnessTool } | undefined;
	const searchWith = (limit: number): HarnessTool => {
		if (search?.limit !== limit) search = { limit, tool: historySearch(limit) };
		return search.tool;
	};
	// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the part
	// again, and a tool built from the one before refuses its call from then on.
	let nearestNow: ContextToolsId | undefined;
	const inEffect = (thing: ContextToolsId) => thing === nearestNow;
	thingHarness(self, ContextToolsKind, (things) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return managedPart(undefined);
		const disabled = use.disabled.value;
		const tools = [searchWith(use.searchLimit.value), read, handoff].filter(
			(tool) => !disabled.includes(SWITCHES[tool.name]!),
		);
		return {
			tools: tools.map((tool) => guarded(tool, nearest, inEffect)),
			prompt: [section],
			// Without search and read (handoff is no script's) only the kind's own tools are left in its namespace.
			...(disabled.includes("search") && disabled.includes("read")
				? { description: "Context tools: settings only." }
				: {}),
			...managedPart(disabled),
			again: againAll(
				// The switches off (`manage` too) as one string in the kind's order, compared with `===`: an exception to the
				// repo's no-serialized-compare rule (a rare flip; simple), as the coding tools' part does.
				againWhen([use.disabled], (off) => CONTEXT_SWITCHES.filter((name) => off.includes(name)).join(",")),
				againWhen([use.searchLimit], (limit) => limit),
			),
		};
	});
});

/**
 * `tool` offered to the model, refusing a call once `held` is no longer the thing in effect (`inEffect`), its reference
 * no longer gives the agents Use, or it switches the tool off.
 */
function guarded(tool: HarnessTool, held: Held, inEffect: (thing: ContextToolsId) => boolean): HarnessTool {
	const name = SWITCHES[tool.name]!;
	return {
		...tool,
		execute: async (args, api, context) => {
			// The reference's state decides first: loading says nothing about access, so the call waits until it
			// settles; any other state but live is refused, on purpose (its grant and state are only their last values).
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			if (!inEffect(held.thing))
				throw forbidden(`context: ${tool.name} comes from context tools no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`context: ${tool.name} is no longer given here`);
			if (use.disabled.value.includes(name)) throw forbidden(`context: ${tool.name} is switched off here`);
			return tool.execute(args, api, context);
		},
	} as HarnessTool;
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
