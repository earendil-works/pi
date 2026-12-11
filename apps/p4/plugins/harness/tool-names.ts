// The names the harness installs tools under (target §6, "Names"): each must be what a code-mode script calls, as it is
// (a fixed point of pi-codemode's `toCodemodeIdentifier`: `pi__x__y__a-b` would alias `pi__x__y__a_b`); a tool behind
// code mode that a part gives is named under its kind's or interface's agent form, one kebab-case verb after it, or,
// in a namespace of its own, under that namespace (`mcp__github__list_issues` in `mcp__github`): the one exception
// names.md makes, so such a namespace is an MCP server's, `mcp__<server>`, as pi names them; a kind's tool (`thingTools`) gives a kebab-case verb, which
// the harness installs under the kind's agent form. Direct tools (Durable's `read`, `bash`) and an always-installed
// extension's keep their names, checked by the first rule only. A tool that fails is left out of its extension,
// reported once.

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
		if (!own.startsWith(MCP_FORM))
			return `the namespace ${own} of a tool's own is no MCP server's (${MCP_FORM}<server>)`;
		if (name.startsWith(`${own}__`)) return undefined;
		return `the tool ${name} is not named under its own namespace ${own} (<namespace>__<tool>)`;
	}
	if (toolOfAgent(name)?.name === naming.name) return undefined;
	return `the tool ${name} is not named under ${naming.name}'s agent form (agentTool(name, verb))`;
}

/** The prefix of a namespace of a tool's own: an MCP server's, as pi names them. */
const MCP_FORM = "mcp__";

/**
 * Why `verb`, a kind's tool's name, is no verb of `kind`; `undefined`: it is (kebab case, starting with a letter: what
 * reads back from the tool's installed name, the agent form's grammar).
 */
export function verbRefusal(kind: string, verb: string): string | undefined {
	return toolOfAgent(agentTool(kind, verb))?.verb === verb ? undefined : `${verb} is no kebab-case verb`;
}
