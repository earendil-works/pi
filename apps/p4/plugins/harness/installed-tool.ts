// How the harness installs a tool, a kind part's or an always-installed extension's (target §6).
// Behind code mode (Durable's `deferred` and `callers: ["tools"]`) unless it says `direct`.
// A `scope: "main"` tool is refused in a subagent's conversation whoever calls it: a script's nested call runs in its
// caller's conversation. The harness owns `deferred` and `callers` for every tool, so a direct tool given either (one
// made without `defineTool`) loses it and is offered to the model.

import { forbidden } from "@earendil-works/p4/v1";
import { type Extension, withRequestInvocation } from "@earendil-works/p4/v1/worker";
import { topLevel } from "./contract.worker.ts";

/** A tool as Durable's registry takes it. */
type Installed = NonNullable<Extension["tools"]>[number];

/**
 * A tool the harness installs: a part's or an always-installed extension's, `defineTool`'s (`HarnessTool`) or Durable's
 * own (`createCodingTools`), read for `direct` and `scope`.
 */
type Given = Installed & { readonly direct?: true; readonly scope?: "main" };

/** `tool` as the harness installs it. */
export function installedTool(tool: Given): Installed {
	const { deferred: _deferred, callers: _callers, ...given } = tool.scope === "main" ? mainOnly(tool) : tool;
	const bound: Installed = {
		...given,
		execute: (args, api, context) => given.execute(args, api, withRequestInvocation(api, context)),
	};
	return tool.direct === true ? bound : { ...bound, deferred: true, callers: ["tools"] };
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
