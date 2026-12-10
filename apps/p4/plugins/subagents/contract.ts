// The subagent tools kind (`pi.subagents.tools`, target §9 "Subagents", §18): whether the session's agents get the
// `subagent` tool. Use (the agents', Viewer) gives it; the plugin seeds one in Pi, so every session has it unless a
// place hides it or a nearer one overrides it. It has no state and no view: the subagents themselves live on the
// session's agent thing (its conversations' rows, the registry). Losing Use only stops offering the tool: messages
// already queued for a subagent are still delivered. Data only: every facet imports it, and `/v1` promises it
// (`SubagentToolsKind`).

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
