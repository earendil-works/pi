// The names the harness installs tools under (target §6, "Names").
// Each must be what a code-mode script calls, as it is: a fixed point of pi-codemode's `toCodemodeIdentifier`
// (`pi__x__y__a-b` would alias `pi__x__y__a_b`). A part's tool may have a namespace of its own, which names.md allows
// for an MCP server's (`mcp__<server>`) and for tools a tool switches kind gives under the names they had when always
// installed (`docs__list`): its tools are named under it. A tool that fails is left out of its extension, reported once.

import { agentTool, toolOfAgent } from "@earendil-works/p4/v1";
import { toCodemodeIdentifier } from "@earendil-works/p4/v1/worker";

/** Whom a tool's name is checked for: a direct or always-installed tool, a part's tool behind code mode under `name`. */
export type ToolNaming = { readonly kind: "free" } | { readonly kind: "under"; readonly name: string };

/** A tool as its name is checked: its name, and its own namespace's name when it has one. */
export type NamedTool = { readonly name: string; readonly namespace?: { readonly name: string } };

/** Why `tool` can't be installed as `naming` asks; `undefined`: it can. */
export function toolNameRefusal(tool: NamedTool, naming: ToolNaming): string | undefined {
	const { name } = tool;
	if (toCodemodeIdentifier(name) !== name) return `the tool name ${name} is no identifier a script can call as it is`;
	if (naming.kind === "free") return undefined;
	const own = tool.namespace?.name;
	if (own !== undefined) {
		if (toCodemodeIdentifier(own) !== own) return `the namespace ${own} is no identifier a script can call as it is`;
		if (name.startsWith(`${own}__`)) return undefined;
		return `the tool ${name} is not named under its own namespace ${own} (<namespace>__<tool>)`;
	}
	if (toolOfAgent(name)?.name === naming.name) return undefined;
	return `the tool ${name} is not named under ${naming.name}'s agent form (agentTool(name, verb))`;
}

/**
 * Why `verb`, a kind's tool's name, is no verb of `kind`; `undefined`: it is (kebab case, starting with a letter: what
 * reads back from the tool's installed name, the agent form's grammar).
 */
export function verbRefusal(kind: string, verb: string): string | undefined {
	return toolOfAgent(agentTool(kind, verb))?.verb === verb ? undefined : `${verb} is no kebab-case verb`;
}
