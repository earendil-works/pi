// A conversation's tools allowlist in Durable (target §9, "Subagents"): the tools the main agent gives a subagent.
// It is made from the tools installed now, so a namespace's tools installed later reach it at the next follow.
// Namespaces are granted whole, their tools behind code mode: a member's own name grants nothing, and a direct tool comes
// only by its own name. Code mode comes when named, when a namespace it serves is named, or with the subagent tools
// below. `null` clears the filter (everything the main agent has).
// The subagent tools a subagent uses (send, answer, list) are never counted: every subagent keeps them, with code mode
// for its scripts, so it can always message the main agent and its siblings. Not their whole namespace: the main
// agent's spawn, configure and stop (refused in a subagent anyway, `scope: "main"`) and the kind's own make, config
// and switch come only with it named.

import { CODEMODE_TOOL_NAME, type Extension, namespacesOf } from "@earendil-works/p4/v1/worker";
import type { RegistrySnapshot } from "@earendil-works/pi-durable";
import type { ToolsAllowlist } from "./contract.ts";
import { REPLY_TOOL } from "./reply.ts";

/** The tools every subagent keeps, whatever its allowlist: the subagents plugin's subagent tools it may call. */
const KEPT = new Set(["pi__subagents__tools__send", "pi__subagents__tools__answer", "pi__subagents__tools__list"]);

/**
 * Durable's tools filter for allowlist `allowed` over the tools `installed` holds (`codemode`: the harness's code-mode
 * extension, whose tools come when `codemode` or a namespace is named; `null`: the filter cleared), and whether code
 * mode stays selected.
 */
export function allowedTools(
	allowed: ToolsAllowlist | null,
	installed: RegistrySnapshot,
	codemode: Extension,
): { readonly tools: NonNullable<Extension["tools"]>[number][] | null; readonly codemode: boolean } {
	if (allowed === null) return CLEARED;
	const names = new Set(allowed);
	const namespaces = namespacesOf(installed.installed());
	const withCodemode =
		names.has(CODEMODE_TOOL_NAME) ||
		[...namespaces.values()].some((namespace) => names.has(namespace.name)) ||
		installed.tools().some(({ tool }) => KEPT.has(tool.name));
	const kept: NonNullable<Extension["tools"]>[number][] = [];
	const taken = new Set<string>();
	for (const { extension, tool } of installed.tools()) {
		// A later tool of the same name replaces an earlier one in place: one entry per name.
		if (taken.has(tool.name)) continue;
		const namespace = namespaces.get(tool.name)?.name;
		const given =
			tool.name === REPLY_TOOL ||
			KEPT.has(tool.name) ||
			// An exact name grants only a tool the model calls (a namespace's member is granted by its namespace alone).
			(names.has(tool.name) && direct(tool)) ||
			// A namespace grants the tools behind code mode in it, never a direct tool its extension also gives (`handoff` beside
			// the context tools' search): that one only by its own name.
			(namespace !== undefined && names.has(namespace) && !direct(tool)) ||
			(withCodemode && (extension.name === codemode.name || tool.name === CODEMODE_TOOL_NAME));
		if (!given) continue;
		taken.add(tool.name);
		kept.push(tool);
	}
	return { tools: kept, codemode: withCodemode };
}

/** Whether the model calls `tool` itself (Durable's `callers` left out or naming it), not scripts alone. */
function direct(tool: NonNullable<Extension["tools"]>[number]): boolean {
	return tool.callers === undefined || tool.callers.includes("model");
}

/** No allowlist: Durable's filter cleared, code mode selected. */
const CLEARED = { tools: null, codemode: true } as const;
