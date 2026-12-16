// The coding tools kind (`pi.tools.coding`, target §3, §6, §18): the agent's read, write, edit and bash on the machine
// its conversation works on.
// A switch is no tick: Edit flips one tool in the store's commit (`switchTool`), so flips at once by several people or
// calls all hold; there is no whole-list setter. `disabled` holds only the tools the kind knows (`CODING_TOOLS`,
// Durable's, pinned by a test); a tool absent is on.
//
// Agents switch them only at Admin: it changes what agents may do (a setup agent switches them; a session's own agents,
// Editor of their session, don't). The tools act on the conversation's location, never on the thing. Data only: every
// facet imports it.

import { admin, arr, bool, editor, type IdOf, method, obj, oneOf, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { toolsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * Durable's coding tools (`createCodingTools()`) by name, in its order: the switches the page shows (a page can't load
 * Durable's tools) and every name `disabled` may hold. The worker offers Durable's own list; a test pins this one to
 * it.
 */
export const CODING_TOOLS = ["read", "write", "edit", "bash"] as const;

/** A coding tool's name (one of `CODING_TOOLS`). */
export const CodingTool = oneOf(...CODING_TOOLS);

/** A coding tool's name (see `CodingTool`). */
export type CodingTool = (typeof CODING_TOOLS)[number];

/** The coding tools switched off (absent: on). */
export const Disabled = arr(CodingTool);

/** The coding tools: which are switched off (state), switched with Edit; Read shows them, Use gives them to agents. */
export const CodingToolsKind = toolsPlugin.thing("coding", {
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: Disabled },
	methods: {
		// One switch flipped in the store's commit, the others kept: two at once both hold. Answers `disabled` then.
		switchTool: method(obj({ tool: CodingTool, on: bool() }), Disabled),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled }),
	seed: { name: "Coding tools", input: { disabled: [] } },
});

/** A coding tools thing's id. */
export type CodingToolsId = IdOf<typeof CodingToolsKind>;

/** A coding tools thing's id as a schema (see `CodingToolsKind`). */
export const CodingToolsId = str<CodingToolsId>();
