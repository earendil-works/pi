// How the harness installs a tool, a kind part's or an always-installed extension's (target §6).
// Behind code mode (Durable's `deferred` and `callers: ["tools"]`) unless it says `direct`.
// A `scope: "main"` tool is refused in a subagent's conversation whoever calls it: a script's nested call runs in its
// caller's conversation. The harness owns `deferred` for every tool, and `callers` for a tool behind code mode; a direct
// tool keeps its own `callers` (`["model"]`: the model alone calls it, never a script, as `handoff`), and loses a
// `deferred` it was given (one made without `defineTool`): it is offered to the model.

import { forbidden } from "@earendil-works/pi-roam/v1";
import { type Extension, withRequestInvocation } from "@earendil-works/pi-roam/v1/worker";
import { topLevel } from "./contract.worker.ts";

/** A tool as Durable's registry takes it. */
type Installed = NonNullable<Extension["tools"]>[number];

/**
 * A tool the harness installs: a part's or an always-installed extension's, `defineTool`'s (`HarnessTool`) or Durable's
 * own (`createCodingTools`), read for `direct` and `scope`.
 */
type Given = Installed & { readonly direct?: true; readonly scope?: "main" };

/**
 * Whether installed `tool` is the main conversation's only (`scope: "main"`): the harness installs the field with it
 * (`installedTool` keeps every field it was given). A subagent's allowlist never grants one, and a main agent never
 * offers a namespace of such tools alone.
 */
export function mainOnlyTool(tool: Installed): boolean {
	// Cast: Durable's registration type names no `scope`, which the harness installs with the tool (`installedTool`).
	return (tool as Given).scope === "main";
}

/** `tool` as the harness installs it. */
export function installedTool(tool: Given): Installed {
	const { deferred: _deferred, callers, ...given } = tool.scope === "main" ? mainOnly(tool) : tool;
	const bound: Installed = {
		...given,
		execute: (args, api, context) => given.execute(args, api, withRequestInvocation(api, context)),
	};
	if (tool.direct !== true) return { ...bound, deferred: true, callers: ["tools"] };
	return callers === undefined ? bound : { ...bound, callers };
}

/** `tool`, refusing a call in a conversation a task owns (a subagent's). */
function mainOnly(tool: Given): Installed {
	return {
		...tool,
		execute: async (args, api, context) => {
			if (!(await topLevel(api, context))) {
				throw forbidden(`harness: ${tool.name} is for the session's top-level conversations, not a subagent's`);
			}
			return tool.execute(args, api, context);
		},
	};
}
