// Who speaks, above each run of the agent: Pi in the session's main conversation, a subagent by its name in its own.
import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { usePaneConversations } from "@earendil-works/pi-roam/v1/web/sessions";
import type { RunHeadProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/**
 * The name of the agent whose conversation this is; nothing (and no gap) while it loads. "Agent" for one whose name the
 * reader can't have (an archived subagent, a refused or failed hold): the same failure above every run would say less.
 */
export function Speaker({ session, conversation }: RunHeadProps) {
	const { t } = useMessages(messages);
	const listed = usePaneConversations(session); // one hold of the session's agents, shared by every run's head
	if (listed.kind === "loading") return null;
	const speaker =
		listed.kind === "ready" ? listed.conversations.find((each) => each.conversation === conversation) : undefined;
	const name = speaker === undefined ? t("other") : speaker.kind === "main" ? t("main") : speaker.name;
	return <Text data-runs-speaker="">{name}</Text>;
}
