// The subagent tools kind (`pi.subagents.tools`): whether the session's agents get the `subagent` tool.
// Its switch, `enabled`, says whether the tool is on (a thing never switched is on); Use (the agents', Viewer) gives it
// to them while it is on. Its switches off besides it, `disabled`, hold `manage` while the agents may not pick their
// own tools (the kind's `make`, `config` and `switch`; target §6). The plugin seeds one in Pi, so every session has it
// unless a place hides it or a nearer one overrides it (Override here, switched its own way). Pi's takes its switch from the files, where a lock fixes it
// everywhere (`server.ts`). No view: the subagents live on the session's agent thing. Switching off or losing Use only
// stops offering the tool: subagents already running go on, and messages already queued for one are still delivered.
// Data only (`@earendil-works/pi-roam/v1/subagents`): every facet imports it.

import { admin, arr, bool, editor, type IdOf, nul, obj, oneOf, opt, str, viewer } from "@earendil-works/pi-roam/v1";
import { AgentToolsV1, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { subagentsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The subagent tools as first shipped: Use gives the agents the `subagent` tool; no switch, no make. */
const SubagentToolsKindV1 = subagentsPlugin.thing("tools", {
	// One of the agent tools, under their heading in Settings. No members of its own: implementing it at version 1
	// leaves the kind's contract as it was.
	implements: AgentToolsV1,
	version: 1,
	override: true,
	state: {},
	ticks: {
		use: { label: messages.message("tickUse"), for: "agents", atLeast: viewer },
	},
	input: obj({}),
	seed: { name: "Subagents", input: {} },
});

/** The subagent tools' switches off besides `enabled`: `manage` while the agents may not pick their own tools. */
export const SubagentToolsDisabled = arr(oneOf(MANAGE));

/**
 * The subagent tools: Read shows the switch (`enabled`) and the switches off besides it (`disabled`), Use (the
 * agents') gives Read and the `subagent` tool while it is on, Edit switches it (`set`) and `manage` (`switchTool`,
 * answering the switches off now; widened at version 2). Edit and making one (Override here) are people's at Editor
 * and agents' at Admin: it changes what agents may do, so a session's own agents (Editor of it) don't, a setup agent
 * does.
 */
export const SubagentToolsKind = SubagentToolsKindV1.evolve(
	(e) =>
		e
			.addState("enabled", bool())
			.addState("disabled", SubagentToolsDisabled)
			.addMethod("set", obj({ enabled: bool() }), nul())
			.addMethod("switchTool", obj({ tool: oneOf(MANAGE), on: bool() }), SubagentToolsDisabled)
			.addTick("read", { label: messages.message("tickRead"), gives: ["enabled", "disabled"] })
			.addTick("edit", { label: messages.message("tickEdit"), gives: ["read", "set", "switchTool"] })
			.changeTick("use", { gives: ["read"] }),
	{
		make: { atLeast: { people: editor, agents: admin } },
		atLeast: { read: viewer, edit: { people: editor, agents: admin } },
		// The switch, left out on; the switches off besides it, left out none.
		input: obj({ enabled: opt(bool()), disabled: opt(SubagentToolsDisabled) }),
	},
);

/** A subagent tools thing's id. */
export type SubagentToolsId = IdOf<typeof SubagentToolsKind>;

/** A subagent tools thing's id as a schema (see `SubagentToolsKind`). */
export const SubagentToolsId = str<SubagentToolsId>();
