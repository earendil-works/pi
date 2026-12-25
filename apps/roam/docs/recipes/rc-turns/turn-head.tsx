// Who speaks, above each of the agent's turns: Pi in the session's main conversation, a subagent by its name in its own.
import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { usePaneConversations } from "@earendil-works/pi-roam/v1/web/sessions";
import type { TurnHeadProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** The name of the agent whose conversation this is; nothing (and no gap) until it is known. */
export function Speaker({ session, conversation }: TurnHeadProps) {
	const { t } = useMessages(messages);
	const listed = usePaneConversations(session); // one hold of the session's agents, shared by every turn's head
	if (listed.kind !== "ready") return null;
	const speaker = listed.conversations.find((each) => each.conversation === conversation);
	if (speaker === undefined) return <Text data-turns-speaker="">{t("archived")}</Text>;
	return <Text data-turns-speaker="">{speaker.kind === "main" ? t("main") : speaker.name}</Text>;
}
