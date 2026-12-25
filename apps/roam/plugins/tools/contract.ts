// The coding tools kind (`pi.tools.coding`, target §3, §6, §18): the agent's read, write, edit and bash on the machine
// its conversation works on, and the most output read and bash return (`maxLines`, `maxBytes`). One of the agent
// tools (`AgentTools`): a place's Settings shows it under that heading.
// A switch is no tick: Edit flips one tool in the store's commit (`switchTool`), so flips at once by several people or
// calls all hold; callers get no whole-list setter, and `configure` changes only the values it is given (the whole
// list is replaced only at the thing's making and by the config files' value, pushed when it changes; a lock there
// withholds Edit while in force). `disabled` holds only the switches the kind knows: the tools (`CODING_TOOLS`,
// Durable's, pinned by a test) and `manage` (the kind's own tools for the agents, target §6), last; a switch absent is
// on.
//
// Agents switch them only at Admin: it changes what agents may do (a setup agent switches them; a session's own agents,
// Editor of their session, don't). The tools act on the conversation's location, never on the thing. Data only: every
// facet imports it.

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
import { toolsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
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

/**
 * The coding tools kind's switches in the order Settings shows them: the tools, then `manage` (on, the agents get the
 * kind's own tools: `make`, `config`, `switch`, `configure`).
 */
export const CODING_SWITCHES = [...CODING_TOOLS, MANAGE] as const;

/** A coding tools switch's name (one of `CODING_SWITCHES`). */
export const CodingSwitch = oneOf(...CODING_SWITCHES);

/** A coding tools switch's name (see `CodingSwitch`). */
export type CodingSwitch = (typeof CODING_SWITCHES)[number];

/** The coding tools switches switched off (absent: on). */
export const Disabled = arr(CodingSwitch);

/** The most lines read and bash return before the values say otherwise: Durable's own (a test pins it). */
export const DEFAULT_MAX_LINES = 2000;

/** The most bytes read and bash return before the values say otherwise: Durable's own (a test pins it). */
export const DEFAULT_MAX_BYTES = 50 * 1024;

/** The most lines read and bash return: bounded so one call can't fill a model's context. */
export const MaxLines = int({ min: 100, max: 100_000 });

/** The most bytes read and bash return: at least 4 KB, at most 10 MB. */
export const MaxBytes = int({ min: 4 * 1024, max: 10 * 1024 * 1024 });

/** The fields of a change of the coding tools' values (`CodingChange`), for a tool's parameters too. */
export const CODING_CHANGE_FIELDS = { maxLines: opt(MaxLines), maxBytes: opt(MaxBytes) };

/** A change of the coding tools' values: each field given replaces its own, each left out is kept. */
export const CodingChange = obj(CODING_CHANGE_FIELDS);

/** The coding tools' values: what read and bash return at most. */
export const CodingValues = obj({ maxLines: MaxLines, maxBytes: MaxBytes });

/** The coding tools' values (see `CodingValues`). */
export type CodingValues = Static<typeof CodingValues>;

/**
 * The coding tools: which switches are off (`disabled`: the tools, and `manage`), switched with Edit (`switchTool`), and
 * the most output read and bash return (`maxLines`, `maxBytes`), changed with Edit (`configure`); Read shows them, Use
 * gives them to agents. A make may give the values.
 */
export const CodingToolsKind = toolsPlugin.thing("coding", {
	// No members of its own: implementing it leaves the kind's contract as it is (a test pins it).
	implements: AgentTools,
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
	override: true,
	state: { disabled: Disabled, maxLines: int(), maxBytes: int() },
	methods: {
		// One switch flipped in the store's commit, the others kept: two at once both hold. Answers `disabled` then.
		switchTool: method(obj({ tool: CodingSwitch, on: bool() }), Disabled),
		configure: method(CodingChange, CodingValues),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled", "maxLines", "maxBytes"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled, ...CODING_CHANGE_FIELDS }),
	seed: { name: "Coding tools", input: { disabled: [] } },
});

/** A coding tools thing's id. */
export type CodingToolsId = IdOf<typeof CodingToolsKind>;

/** A coding tools thing's id as a schema (see `CodingToolsKind`). */
export const CodingToolsId = str<CodingToolsId>();
