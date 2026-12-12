// Where a session's conversation works, on the page (`useConversationLocation`, `/v1/web`), from the session's agent
// thing (`useSessionAgent`, the hold the composer shares): its chosen location (its own, else the session's for the main
// conversation, else the main conversation's for a subagent, which follows it; an own `null`: nowhere) and where its
// run under way works (the worker's report, while it is busy). An archived subagent's too: it reads A's choices, not
// its lists' rows.

import { type SessionId, withTicks } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { useWatch } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { useSessionAgent } from "./session-agent.ts";

/** Where a conversation works (see the file's head). */
type ConversationLocation = {
	/** The conversation: the one asked for, else the session's main one. */
	readonly key: ConversationKey;
	/** Its chosen location; `null`: nowhere. */
	readonly chosen: Location | null;
	/** Where its run under way works; `undefined` while it is idle (or not reported). */
	readonly running: Location | undefined;
};

/**
 * Where `session`'s conversation `conversation` works, its main one without (see the file's head); `undefined` while
 * A's choices load.
 */
export function useConversationLocation(
	session: SessionId,
	conversation: ConversationKey | undefined,
): ConversationLocation | undefined {
	const read = withTicks(useSessionAgent(session), "read");
	const settings = useWatch(read?.settings);
	const conversations = useWatch(read?.conversations);
	const own = useWatch(read?.location);
	// The main conversation: a switch of the session's tree moves it.
	const main = useWatch(read?.main) ?? undefined;
	// One answer while what it is read from stays (each the hold's own value per change).
	return useMemo(() => {
		if (settings === undefined || conversations === undefined || own === undefined || main === undefined)
			return undefined;
		const key = conversation ?? main;
		// A row's location: absent, none of its own; `null`, nowhere (a set choice).
		const ownOf = (of: ConversationKey) => settings.rows.find((row) => row.conversation === of)?.location;
		const mainOwn = ownOf(main);
		const sessions = mainOwn === undefined ? own : mainOwn;
		const keyOwn = key === main ? undefined : ownOf(key);
		const shown = conversations.rows.find((row) => row.conversation === key);
		return {
			key,
			chosen: keyOwn === undefined ? sessions : keyOwn,
			running: shown?.run.kind === "busy" ? (shown.location ?? undefined) : undefined,
		};
	}, [settings, conversations, own, main, conversation]);
}
