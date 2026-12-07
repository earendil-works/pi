// The coding tools kind (`p4.tools.coding`, target §3, §6, §18): the agent's read, write, edit and bash on the
// machine its conversation works on. Which of them are on is the thing's state (`disabled`: the tool names switched
// off; a name absent is on, so a tool Durable adds later is on until someone switches it off): a switch is no tick
// (target §3). Read (for all, Viewer) shows the switches; Use (the agents', Viewer) puts the tools switched on in their
// hands; Edit switches them: a person's at Editor, the agents' only at Admin (it changes what agents may do: a setup
// agent switches them, a session's own agents, Editor of their session, don't). The plugin seeds one in Pi, so every
// session has them unless a place hides them (a quiet place) or overrides them: a nearer one, made by people at Editor
// and agents at Admin ("Override here"), replaces a farther one whole (`override`). The tools act on the
// conversation's location, never on the thing. The kind knows its tools' names (`CODING_TOOLS`, Durable's); it has no
// view: opened anywhere, its Settings face shows its Settings part, the switches. Data only: every facet imports it, and `/v1` promises it
// (`CodingToolsKind`).

import { admin, arr, editor, type IdOf, type MessageData, method, obj, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { toolsPlugin } from "./plugin.ts";

/** A coding tool's name, as Durable names it (`bash`). */
const ToolName = str({ max: 64 });

/** The names of the coding tools switched off (absent: on). */
const Disabled = arr(ToolName);

/**
 * Durable's coding tools (`createCodingTools()`), in its order, each by its name and with its label: the switches the
 * page shows (a page can't load Durable's tools). The worker offers Durable's own list; a test pins this one to it.
 */
export const CODING_TOOLS: readonly { readonly name: string; readonly label: MessageData }[] = [
	{ name: "read", label: messages.message("toolRead") },
	{ name: "write", label: messages.message("toolWrite") },
	{ name: "edit", label: messages.message("toolEdit") },
	{ name: "bash", label: messages.message("toolBash") },
];

/** The coding tools: which are switched off (state), switched with Edit; Read shows them, Use gives them to agents. */
export const CodingToolsKind = toolsPlugin.thing("coding", {
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: Disabled },
	methods: { setDisabled: method(Disabled) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "setDisabled"],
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
