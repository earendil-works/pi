// The context tools kind (`pi.context.tools`, target §3, §6, §18): the agents' tools over their own context, `search`
// and `read` (their conversation's earlier messages, also after a compaction or handoff) and `handoff` (a fresh
// context in the same conversation), and how many hits a search answers when it asks for no number.
// A switch is no tick: Edit flips one switch in its value's transaction (`switchTool`), so flips at once by several
// people or calls all hold. `disabled` holds only the switches the kind knows: its tools (`CONTEXT_TOOLS`) and `manage`
// (the agents may manage these context tools with the kind's own tools); one absent is on.
//
// Agents switch them only at Admin: it changes what agents may do. Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { contextPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The context tools by name, in the order the page shows them: every name `disabled` may hold. */
export const CONTEXT_TOOLS = ["search", "read", "handoff"] as const;

/** A context tool's name (one of `CONTEXT_TOOLS`). */
export const ContextTool = oneOf(...CONTEXT_TOOLS);

/** A context tool's name (see `ContextTool`). */
export type ContextTool = (typeof CONTEXT_TOOLS)[number];

/** The context tools' switches in the order the page shows them: each tool's, then `manage`. */
export const CONTEXT_SWITCHES = [...CONTEXT_TOOLS, MANAGE] as const;

/** A context tools switch: a tool's (`ContextTool`) or `manage`. */
export const ContextSwitch = oneOf(...CONTEXT_SWITCHES);

/** A context tools switch (see `ContextSwitch`). */
export type ContextSwitch = (typeof CONTEXT_SWITCHES)[number];

/** The context tools switches off (absent: on). */
export const Disabled = arr(ContextSwitch);

/** How many hits a search answers when it asks for no number, before the values say otherwise. */
export const DEFAULT_SEARCH_LIMIT = 10;

/** A search's hits when it asks for no number: at most the most one search answers. */
export const SearchLimit = int({ min: 1, max: 20 });

/** The fields of a change of the context tools' values (`ContextChange`), for a tool's parameters too. */
export const CONTEXT_CHANGE_FIELDS = { searchLimit: opt(SearchLimit) };

/** A change of the context tools' values: each field given replaces its own, each left out is kept. */
export const ContextChange = obj(CONTEXT_CHANGE_FIELDS);

/** The context tools' values. */
export const ContextValues = obj({ searchLimit: SearchLimit });

/** The context tools' values (see `ContextValues`). */
export type ContextValues = Static<typeof ContextValues>;

/** The context tools: which are switched off and their values (state), changed with Edit; Use gives them to agents. */
export const ContextToolsKind = contextPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
	override: true,
	state: { disabled: Disabled, searchLimit: int() },
	methods: {
		// One switch flipped in its value's transaction, the others kept: two at once both hold. Answers `disabled` then.
		switchTool: method(obj({ tool: ContextSwitch, on: bool() }), Disabled),
		// The values given changed in their value's transaction, the others kept. Answers the values then.
		configure: method(ContextChange, ContextValues),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled", "searchLimit"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: opt(Disabled), searchLimit: opt(SearchLimit) }),
	seed: { name: "Context tools", input: {} },
});

/** A context tools thing's id. */
export type ContextToolsId = IdOf<typeof ContextToolsKind>;

/** A context tools thing's id as a schema (see `ContextToolsKind`). */
export const ContextToolsId = str<ContextToolsId>();
