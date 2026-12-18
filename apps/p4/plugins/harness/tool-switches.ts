// Tool switches (target §6, §18): the declaration of an agent tools kind that only switches tools on and off, one switch
// per tool, for a plugin whose tools were always installed. The plugin declares its kind with it
// (`docsPlugin.thing("tools", toolSwitches(["list", "read"], "Docs"))`), seeds one in Pi, and serves, gives and draws it
// with the harness's helpers (`serveToolSwitches`, `switchedTools`, `switchesPage`): a place overrides Pi's, a switch
// flips one tool in the store's commit, and the nearest held with Use decides what the agents get. Data only: every
// facet imports it.

import { admin, arr, bool, editor, method, obj, oneOf, viewer } from "@earendil-works/p4/v1";
import { AgentToolsV1 } from "./agent-tools-interface.ts";
import { messages } from "./messages.ts";

/**
 * The declaration of a tool switches kind over `tools` (the switches, in the order Settings shows them), seeded in Pi
 * as `seed` with every tool on: state `disabled` (the tools switched off), `switchTool` (one switch, in the store's
 * commit), Read (Viewer), Use (the agents', Viewer: Read and the tools) and Edit (people at Editor, agents at Admin: it
 * changes what agents may do); made the same way (Override here).
 */
export function toolSwitches<const N extends string>(tools: readonly [N, ...N[]], seed: string) {
	const Tool = oneOf(...tools);
	const Disabled = arr(Tool);
	return {
		implements: AgentToolsV1,
		version: 1,
		make: { atLeast: { people: editor, agents: admin } },
		override: true,
		state: { disabled: Disabled },
		methods: { switchTool: method(obj({ tool: Tool, on: bool() }), Disabled) },
		ticks: {
			read: { label: messages.message("tickSwitchesRead"), gives: ["disabled"], atLeast: viewer },
			use: { label: messages.message("tickSwitchesUse"), for: "agents", gives: ["read"], atLeast: viewer },
			edit: {
				label: messages.message("tickSwitchesEdit"),
				gives: ["read", "switchTool"],
				atLeast: { people: editor, agents: admin },
			},
		},
		input: obj({ disabled: Disabled }),
		seed: { name: seed, input: { disabled: [] as N[] } },
	} as const;
}

/** A tool's switch: the last part of its name (`pi__docs__tools__list`'s is `list`). */
export function switchOf(tool: string): string {
	return tool.slice(tool.lastIndexOf("__") + 2);
}
