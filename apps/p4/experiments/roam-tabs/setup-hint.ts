// The setup hint: a prompt section asking the agent to call `configure_session` first, in the session's main
// conversation only, while its session is unconfigured; a configured session's prompt carries nothing of it.

import type { HarnessSession, PromptSection } from "@earendil-works/p4/v1/worker";
import { ROOT_CONVERSATION_ID } from "@earendil-works/p4/v1/worker";
import { setupNow } from "./configure-tool.ts";

/** Session `session`'s setup hint (see the file's head). */
export function hintSection(session: HarnessSession): PromptSection {
	return {
		key: "session_setup",
		render: async ({ conversationId }, context) => {
			// Only the main conversation sets the session up; a subagent works inside it.
			if (conversationId !== ROOT_CONVERSATION_ID) return undefined;
			const setup = await setupNow(session, context);
			return setup.configured ? undefined : HINT;
		},
	};
}

/** What the setup hint says (fixed text: Durable sends a section again only when it changes). */
const HINT =
	"This session is not configured yet. Before you start on the request, call configure_session once: give it a " +
	"short title, say whether it is a chat or a piece of work, and set `cwd` to the folder the request is about. What " +
	"the person points at arrives as tags in their message: <workspace id name in folder/>, <session id title " +
	"workspace/>, <model id name provider/>, <machine id name/>. A <workspace> tag's `folder` is where its work " +
	"happens (its `in` is where it sits among the workspaces, not a path); a <model> tag's `id` is what " +
	"configure_session's `model` takes. Call it again whenever the work moves.";
