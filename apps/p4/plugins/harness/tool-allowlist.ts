// A conversation's tools allowlist in Durable (target §9, "Subagents"): the main agent gives a subagent direct tools by
// name (`read`, `bash`), code mode by its tool's name (`codemode`) and code-mode namespaces by name, whole
// (`pi__notes__notes`; a member's own name grants nothing); the harness makes that Durable's tools filter of the conversation (an array: exactly these
// tools), from the tools installed now, so a namespace's tools installed later reach it at the next follow. `subagent`
// is never counted: every subagent keeps it, so it can always message the main agent and its siblings, nor a one-shot
// subagent's `reply`. Code mode (its tool and its section) only when named, or when a namespace it serves is named
// (`["read", "pi__notes__notes"]`: read, subagent, codemode); direct tools alone get none of it, so `[]` leaves only
// `subagent` (the conversation's selection leaves its extension out: `settings.ts`). `null`: none of its own, the
// filter cleared (everything the main agent has).

import type { ToolsAllowlist } from "@earendil-works/p4/v1";
import { CODEMODE_TOOL_NAME, type Extension, namespacesOf } from "@earendil-works/p4/v1/worker";
import type { RegistrySnapshot } from "@earendil-works/pi-durable";
import { REPLY_TOOL } from "./reply.ts";

/** The tool every subagent keeps, whatever its allowlist (the subagents plugin's). */
const SUBAGENT_TOOL = "subagent";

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
		names.has(CODEMODE_TOOL_NAME) || [...namespaces.values()].some((namespace) => names.has(namespace.name));
	const kept: NonNullable<Extension["tools"]>[number][] = [];
	const taken = new Set<string>();
	for (const { extension, tool } of installed.tools()) {
		// A later tool of the same name replaces an earlier one in place: one entry per name.
		if (taken.has(tool.name)) continue;
		const namespace = namespaces.get(tool.name)?.name;
		const given =
			tool.name === SUBAGENT_TOOL ||
			tool.name === REPLY_TOOL ||
			// An exact name grants only a tool the model calls (a namespace's member is granted by its namespace alone).
			(names.has(tool.name) && direct(tool)) ||
			(namespace !== undefined && names.has(namespace)) ||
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
