// When the Changes pane reads the repository again on its own: at each end of the agent's turn (`useTurnEnds`), the
// conversation's run going from busy to anything else. The pane reads it as it opens and on Refresh too; nothing
// watches the files, so a change made in a terminal shows at the next turn's end or Refresh.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";

/** What the count reads of the session's agent thing: its conversations and their runs. */
const CONVERSATIONS = ["conversations"] as const;

/** How many turns of `session`'s conversation `conversation` ended since the caller mounted. */
export function useTurnEnds(session: SessionId, conversation: ConversationKey): number {
	const agent = useSessionAgent(session, CONVERSATIONS);
	const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
	const busy = rows?.find((row) => row.conversation === conversation)?.run.kind === "busy";
	const [ends, setEnds] = useState(0);
	const was = useRef(busy);
	useEffect(() => {
		if (was.current && !busy) setEnds((count) => count + 1);
		was.current = busy;
	}, [busy]);
	return ends;
}
