// A page with Deploy fix's subagents for the list, summary and commands: the session worker reports their activity.

import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import { worldPage } from "../../../test/world-page.tsx";

/** Names agent-1 to agent-`count` for the list. */
export function numbered(count: number) {
	return Array.from({ length: count }, (_, i) => `agent-${i + 1}`);
}

/** Deploy fix with the named subagents, the first with the oldest answer. */
export async function agentsPage(names: readonly string[]) {
	const { page, session } = await worldPage(
		{ builtIns: ["commands", "things", "mentions", "sessions", "transcript", "preferences", "subagents"] },
		async ({ team, place }) => ({ session: sessionOf(await place("Deploy fix", team, SessionWorkspace)) }),
	);
	const writer = await written(page, session);
	const agents: ConversationKey[] = [];
	for (const name of names) {
		const conversation = await writer.branch({}, context);
		await asAgent(session, "addAgent", { conversation, name });
		agents.push(conversation);
		await writer.answer({ text: "Done", at: agents.length, conversation }, context);
	}
	return { page, session, agents, writer };
}
