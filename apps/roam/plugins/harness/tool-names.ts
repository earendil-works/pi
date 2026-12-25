// The names the harness installs tools under (target §6, "Names").
// Each must be what a code-mode script calls, as it is: a fixed point of pi-codemode's `toCodemodeIdentifier`
// (`pi__x__y__a-b` would alias `pi__x__y__a_b`). A part's tool may have a namespace of its own only as an MCP server's
// (`mcp__<server>`) or as the one its part declares (`ownNamespace`: tools that kept their names when a kind came to
// give them, `pi__things__workspace`): its tools are named under it. A tool that fails is left out of its extension,
// reported once.

import { agentKind, agentTool, toolOfAgent } from "@earendil-works/pi-roam/v1";
import { toCodemodeIdentifier } from "@earendil-works/pi-roam/v1/worker";
import { MANAGE } from "./tool-switches.ts";

/**
 * Whom a tool's name is checked for: a direct or always-installed tool, a part's tool behind code mode under `name`
 * (the part's declared namespace of its own `own`, if it declares one).
 */
export type ToolNaming =
	| { readonly kind: "free" }
	| { readonly kind: "under"; readonly name: string; readonly own?: string };

/** A tool as its name is checked: its name, and its own namespace's name when it has one. */
export type NamedTool = { readonly name: string; readonly namespace?: { readonly name: string } };

/** Why `tool` can't be installed as `naming` asks; `undefined`: it can. */
export function toolNameRefusal(tool: NamedTool, naming: ToolNaming): string | undefined {
	const { name } = tool;
	const own = tool.namespace?.name;
	if (naming.kind === "under" && !name.includes("__")) return bareName(name, own, naming.name);
	const callable = toCodemodeIdentifier(name);
	if (callable !== name)
		return `the tool name ${name} is no identifier a script can call as it is: write ${callable}. ${LEFT_OUT}`;
	if (naming.kind === "free") return undefined;
	if (own !== undefined) {
		if (!own.startsWith(MCP_FORM) && own !== naming.own)
			return `the namespace ${own} of a tool's own is no MCP server's (${MCP_FORM}<server>), nor its part's own`;
		if (name.startsWith(`${own}__`)) return undefined;
		return `the tool ${name} is not named under its own namespace ${own} (<namespace>__<tool>)`;
	}
	if (toolOfAgent(name)?.name === naming.name) return undefined;
	return `the tool ${name} is not named under ${naming.name}'s agent form (agentTool(name, verb))`;
}

/**
 * What a tool named by its verb alone is told: its whole name, in its own namespace or under its kind, as a script calls
 * it; another verb for one of the set's own (`manage`, its switch, in any namespace).
 */
function bareName(name: string, namespace: string | undefined, kind: string): string {
	const verb = toCodemodeIdentifier(name);
	const other = namespace === undefined || verb === MANAGE ? OTHERWISE[verb] : undefined;
	const taken = other === undefined ? "" : `, and ${verb} is the set's own`;
	const whole =
		namespace === undefined
			? `${agentKind(kind)}__${other ?? verb} (agentTool(<the kind>.name, "${(other ?? verb).replaceAll("_", "-")}"))`
			: `${namespace}__${other ?? verb}`;
	return `the tool name ${name} is only the last part of one${taken}: write ${whole}. ${LEFT_OUT}`;
}

/** What a tool whose name a kind's own tool has is told (a set's `make`, `config`, `switch`): both can't have it. */
export function takenName(name: string): string {
	const at = name.lastIndexOf("__") + 2;
	const verb = name.slice(at);
	const other = OTHERWISE[verb];
	const example = other === undefined ? "" : `, for example ${name.slice(0, at)}${other}`;
	return `the tool name ${name} is taken by the set's own ${verb} tool: name yours otherwise${example}. ${LEFT_OUT}`;
}

/** What a tool with `manage` as its last part is told: that is the switch of a set's own tools. */
export function takenSwitch(name: string): string {
	const other = `${name.slice(0, name.lastIndexOf("__") + 2)}${OTHERWISE.manage}`;
	return (
		`the tool name ${name} ends in manage, the switch of the set's own tools ("Agents in here can change this"): ` +
		`name it and its switch otherwise, for example ${other}. ${LEFT_OUT}`
	);
}

/** What a refusal ends with. */
const LEFT_OUT = "The agents don't get this tool until then";

/** Another verb for each that belongs to a set, as an example. */
const OTHERWISE: Readonly<Record<string, string>> = {
	make: "create",
	config: "status",
	configure: "set",
	switch: "select",
	manage: "organize",
};

/** The prefix of a namespace of a tool's own: an MCP server's, as pi names them. */
const MCP_FORM = "mcp__";

/**
 * Why `verb`, a kind's tool's name, is no verb of `kind`; `undefined`: it is (kebab case, starting with a letter: what
 * reads back from the tool's installed name, the agent form's grammar).
 */
export function verbRefusal(kind: string, verb: string): string | undefined {
	return toolOfAgent(agentTool(kind, verb))?.verb === verb ? undefined : `${verb} is no kebab-case verb`;
}
