// The subagent tools kind (`pi.subagents.tools`): whether the session's agents get the `subagent` tool.
// Use (the agents', Viewer) gives it. The plugin seeds one in Pi, so every session has it unless a place hides it or
// a nearer one overrides it. No state, no view: the subagents live on the session's agent thing. Losing Use only stops
// offering the tool: messages already queued for a subagent are still delivered. Data only
// (`@earendil-works/p4/v1/subagents`): every facet imports it.

import { type IdOf, obj, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { subagentsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** The subagent tools: Use gives the agents the `subagent` tool. */
export const SubagentToolsKind = subagentsPlugin.thing("tools", {
	version: 1,
	override: true,
	state: {},
	ticks: {
		use: { label: messages.message("tickUse"), for: "agents", atLeast: viewer },
	},
	input: obj({}),
	seed: { name: "Subagents", input: {} },
});

/** A subagent tools thing's id. */
export type SubagentToolsId = IdOf<typeof SubagentToolsKind>;

/** A subagent tools thing's id as a schema (see `SubagentToolsKind`). */
export const SubagentToolsId = str<SubagentToolsId>();
