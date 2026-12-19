// The coding tools kind (`pi.tools.coding`, target §3, §6, §18): the agent's read, write, edit and bash on the machine
// its conversation works on, and the most output read and bash return (`maxLines`, `maxBytes`). One of the agent
// tools (`AgentToolsV1`): a place's Settings shows it under that heading.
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
} from "@earendil-works/p4/v1";
import { AgentToolsV1, MANAGE } from "@earendil-works/p4/v1/harness";
import { messages } from "./messages.ts";
import { toolsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * Durable's coding tools (`createCodingTools()`) by name, in its order: the switches the page shows (a page can't load
 * Durable's tools) and every name `disabled` may hold. The worker offers Durable's own list; a test pins this one to
 * it. `bash` keeps its name on every machine, also where its commands run in another shell (PowerShell, cmd): the
 * prompt says which (the environments plugin's `shellLine`), and the machine's daemon starts it. A name for any shell
 * would rename the tool in `/v1/tools`, migrate the stored switches and keep a card for old `bash` calls: a decision
 * for later.
 */
export const CODING_TOOLS = ["read", "write", "edit", "bash"] as const;

/** A coding tool's name (one of `CODING_TOOLS`). */
export const CodingTool = oneOf(...CODING_TOOLS);

/** A coding tool's name (see `CodingTool`). */
export type CodingTool = (typeof CODING_TOOLS)[number];

/** The coding tools switched off at version 1 (absent: on). */
const DisabledV1 = arr(CodingTool);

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

/**
 * Version 1 of the coding tools: which are switched off (state), switched with Edit; Read shows them, Use gives them
 * to agents. Kept as the history's base (a test holds it as an older holder); its switches are the tools alone.
 */
export const CodingToolsKindV1 = toolsPlugin.thing("coding", {
	// No members of its own: implementing it at version 1 leaves the kind's contract as it was (a test pins it).
	implements: AgentToolsV1,
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: DisabledV1 },
	methods: {
		// One switch flipped in the store's commit, the others kept: two at once both hold. Answers `disabled` then.
		switchTool: method(obj({ tool: CodingTool, on: bool() }), DisabledV1),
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
	input: obj({ disabled: DisabledV1 }),
	seed: { name: "Coding tools", input: { disabled: [] } },
});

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
 * The coding tools, version 2: also the most output read and bash return (`maxLines`, `maxBytes`, read with Read),
 * changed with Edit (`configure`); a make may give them; and the switch `manage` beside the tools (`disabled`,
 * `switchTool`). Things made at version 1 read Durable's defaults (their rows take them as they migrate); version 1's
 * holders see neither the values nor `manage` (`server.ts` maps them).
 */
export const CodingToolsKind = CodingToolsKindV1.evolve(
	(e) =>
		e
			.state("disabled", Disabled)
			.method("switchTool", obj({ tool: CodingSwitch, on: bool() }), Disabled)
			.addState("maxLines", int())
			.addState("maxBytes", int())
			.addMethod("configure", CodingChange, CodingValues)
			.changeTick("read", { gives: ["disabled", "maxLines", "maxBytes"] })
			.changeTick("edit", { gives: ["read", "switchTool", "configure"] }),
	{ input: obj({ disabled: Disabled, ...CODING_CHANGE_FIELDS }) },
);

/** A coding tools thing's id. */
export type CodingToolsId = IdOf<typeof CodingToolsKind>;

/** A coding tools thing's id as a schema (see `CodingToolsKind`). */
export const CodingToolsId = str<CodingToolsId>();
