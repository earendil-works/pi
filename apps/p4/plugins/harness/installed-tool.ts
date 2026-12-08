// How the harness installs a tool, a kind part's or an always-installed extension's (target §6, decision 149): behind
// code mode unless it says `direct` (Durable's `deferred` and `callers: ["tools"]`: not in the model's tool list, nor
// declared in the `codemode` section, callable from scripts), and with `scope: "main"` refused in a subagent's
// conversation, whoever calls it (the model, or a script there: a nested call runs in its caller's conversation). The
// harness owns `deferred` and `callers` for every tool, so a direct tool given either (one made without `defineTool`)
// loses it and is offered to the model. The rest stays as it was given (`replay`, `structuredOutputSchema`,
// `parameters`, `cancel`).

import { forbidden } from "@earendil-works/p4/v1";
import type { Extension } from "@earendil-works/p4/v1/worker";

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
	return tool.direct === true ? given : { ...given, deferred: true, callers: ["tools"] };
}

/** `tool`, refusing a call in a conversation a task owns (a subagent's). */
function mainOnly(tool: Given): Installed {
	return {
		...tool,
		execute: async (args, api, context) => {
			// Only the conversation's record says whether a task owns it: a session has several top-level conversations,
			// so its id (`MAIN_CONVERSATION` among them) can't tell. The commit writes nothing and never reaches storage.
			const record = await api.commit((tx) => tx.conversation(api.conversationId), context);
			if (record?.owner !== undefined) {
				throw forbidden(`harness: ${tool.name} is for the session's top-level conversations, not a subagent's`);
			}
			return tool.execute(args, api, context);
		},
	};
}
