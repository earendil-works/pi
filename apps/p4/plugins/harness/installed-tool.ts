// How the harness installs a kind part's tool (target §6, decision 149): behind code mode unless the part says
// `direct` (Durable's `deferred` and `callers: ["tools"]`: not in the model's tool list, nor declared in the `codemode`
// section, callable from scripts), and with `scope: "main"` refused in a subagent's conversation, whoever calls it
// (the model, or a script there: a nested call runs in its caller's conversation). The rest stays as the part gave it
// (`replay`, `structuredOutputSchema`, `parameters`, `cancel`).

import { forbidden } from "@earendil-works/p4/v1";
import type { Extension, HarnessTool } from "@earendil-works/p4/v1/worker";

/** A tool as Durable's registry takes it. */
type Installed = NonNullable<Extension["tools"]>[number];

/** `tool` as the harness installs it. */
export function installedTool(tool: HarnessTool): Installed {
	const scoped = tool.scope === "main" ? mainOnly(tool) : tool;
	return tool.direct === true ? scoped : { ...scoped, deferred: true, callers: ["tools"] };
}

/** `tool`, refusing a call in a conversation a task owns (a subagent's). */
function mainOnly(tool: HarnessTool): Installed {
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
