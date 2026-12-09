// The names the harness installs tools under (target §6, "Names"): each must be what a code-mode script calls, as it is
// (a fixed point of pi-codemode's `toCodemodeIdentifier`: `pi__x__y__a-b` would alias `pi__x__y__a_b`); a tool behind
// code mode that a part gives is named under its kind's or interface's agent form, one kebab-case verb after it; a
// kind's tool (`thingTools`) gives a kebab-case verb, which the harness installs under the kind's agent form. Direct
// tools (Durable's `read`, `bash`) and an always-installed extension's keep their names, checked by the first rule
// only. A tool that fails is left out of its extension, reported once.

import { agentTool, toolOfAgent } from "@earendil-works/p4/v1";
import { toCodemodeIdentifier } from "@earendil-works/p4/v1/worker";

/** Whom a tool's name is checked for: a direct or always-installed tool, a part's tool behind code mode under `name`. */
export type ToolNaming = { readonly kind: "free" } | { readonly kind: "under"; readonly name: string };

/** Why tool `tool` can't be installed as `naming` asks; `undefined`: it can. */
export function toolNameRefusal(tool: string, naming: ToolNaming): string | undefined {
	if (toCodemodeIdentifier(tool) !== tool) return `the tool name ${tool} is no identifier a script can call as it is`;
	if (naming.kind === "free" || toolOfAgent(tool)?.name === naming.name) return undefined;
	return `the tool ${tool} is not named under ${naming.name}'s agent form (agentTool(name, verb))`;
}

/**
 * Why `verb`, a kind's tool's name, is no verb of `kind`; `undefined`: it is (kebab case, starting with a letter: what
 * reads back from the tool's installed name, the agent form's grammar).
 */
export function verbRefusal(kind: string, verb: string): string | undefined {
	return toolOfAgent(agentTool(kind, verb))?.verb === verb ? undefined : `${verb} is no kebab-case verb`;
}
