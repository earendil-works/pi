// A chip in every coding session's header (the coding app's `CodingSessionParts`, slot `header`).
import { Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The chip for session `session`: the team plugin's mark on it. */
export function SessionChip({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	return <Text data-team-chip={session}>{t("chip")}</Text>;
}
