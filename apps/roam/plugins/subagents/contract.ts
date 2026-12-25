// The subagent tools kind (`pi.subagents.tools`): whether the session's agents get the `subagent` tool.
// Its switch, `enabled`, says whether the tool is on (a thing never switched is on); Use (the agents', Viewer) gives it
// to them while it is on. Its switches off besides it, `disabled`, hold `manage` while the agents may not pick their
// own tools (the kind's `make`, `config` and `switch`; target §6). The plugin seeds one in Pi, so every session has it
// unless a place hides it or a nearer one overrides it (Override here, switched its own way). Pi's takes its switch from the files, where a lock fixes it
// everywhere (`server.ts`). No view: the subagents live on the session's agent thing. Switching off or losing Use only
// stops offering the tool: subagents already running go on, and messages already queued for one are still delivered.
// Data only (`@earendil-works/pi-roam/v1/subagents`): every facet imports it.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	method,
	nul,
	obj,
	oneOf,
	opt,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { subagentsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The subagent tools' switches off besides `enabled`: `manage` while the agents may not pick their own tools. */
export const SubagentToolsDisabled = arr(oneOf(MANAGE));

/**
 * The subagent tools: Read shows the switch (`enabled`) and the switches off besides it (`disabled`), Use (the
 * agents') gives Read and the `subagent` tool while it is on, Edit switches it (`set`) and `manage` (`switchTool`,
 * answering the switches off now). Edit and making one (Override here) are people's at Editor and agents' at Admin: it
 * changes what agents may do, so a session's own agents (Editor of it) don't, a setup agent does.
 */
export const SubagentToolsKind = subagentsPlugin.thing("tools", {
	// One of the agent tools, under their heading in Settings.
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
	override: true,
	state: { enabled: bool(), disabled: SubagentToolsDisabled },
	methods: {
		set: method(obj({ enabled: bool() }), nul()),
		switchTool: method(obj({ tool: oneOf(MANAGE), on: bool() }), SubagentToolsDisabled),
	},
	ticks: {
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		read: { label: messages.message("tickRead"), gives: ["enabled", "disabled"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "set", "switchTool"],
			atLeast: { people: editor, agents: admin },
		},
	},
	// The switch, left out on; the switches off besides it, left out none.
	input: obj({ enabled: opt(bool()), disabled: opt(SubagentToolsDisabled) }),
	seed: { name: "Subagents", input: {} },
});

/** A subagent tools thing's id. */
export type SubagentToolsId = IdOf<typeof SubagentToolsKind>;

/** A subagent tools thing's id as a schema (see `SubagentToolsKind`). */
export const SubagentToolsId = str<SubagentToolsId>();
