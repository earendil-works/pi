// Where a session's conversation works, on the page (`useConversationLocation`, `/v1/web`), from the session's agent
// thing (`useSessionAgent`, the hold the composer shares): its chosen location (its own, else the session's for the main
// conversation, else the main conversation's for a subagent, which follows it; an own `null`: nowhere) and where its
// run under way works (the worker's report, while it is busy). An archived subagent's too: it reads A's choices, not
// its lists' rows.

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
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

/** What a conversation's location reads of A: the choices, the reports, the session's location, the main one. */
const LOCATION_READ = ["settings", "conversations", "location", "main"] as const;

/**
 * Where `session`'s conversation `conversation` works, its main one without (see the file's head); `undefined` while
 * A's choices load.
 */
export function useConversationLocation(
	session: SessionId,
	conversation: ConversationKey | undefined,
): ConversationLocation | undefined {
	const agent = useSessionAgent(session, LOCATION_READ);
	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const settings = data?.settings;
	const conversations = data?.conversations;
	const own = data?.location;
	// The main conversation: a switch of the session's tree moves it; `null` until A's row is read.
	const main = data?.main ?? undefined;
	const found = useMemo(() => {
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
	// One answer while it says the same, made of its fields: any conversation's activity changes `conversations` (new
	// row objects each time), and only this one's running location shows.
	const key = found?.key;
	const chosenMachine = found?.chosen?.machine;
	const chosenFolder = found?.chosen?.folder;
	const runningMachine = found?.running?.machine;
	const runningFolder = found?.running?.folder;
	return useMemo(
		() =>
			key === undefined
				? undefined
				: {
						key,
						chosen: whereOf(chosenMachine, chosenFolder) ?? null,
						running: whereOf(runningMachine, runningFolder),
					},
		[key, chosenMachine, chosenFolder, runningMachine, runningFolder],
	);
}

/** The location on `machine` at `folder`; none without a machine. */
function whereOf(
	machine: Location["machine"] | undefined,
	folder: Location["folder"] | undefined,
): Location | undefined {
	return machine === undefined || folder === undefined ? undefined : { machine, folder };
}
