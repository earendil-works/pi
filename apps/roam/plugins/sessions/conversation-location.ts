// Where a session's conversation works, on the page (`useConversationLocation`), from the session's agent thing.
// It reads A's choices, not its lists' rows, so it answers for an archived subagent too.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { useMemo } from "react";
import { type NotReady, useSessionAgent } from "./session-agent.ts";

/** Where a conversation works (see the file's head), once A's choices are in. */
type ConversationLocation = {
	readonly kind: "ready";
	/** The conversation: the one asked for, else the session's main one. */
	readonly key: ConversationKey;
	/** Its chosen location, where it works (a move applies from its next request or tool call); `null`: nowhere. */
	readonly chosen: Location | null;
};

/** What a conversation's location reads of A: the choices, the session's location, the main one. */
const LOCATION_READ = ["settings", "location", "main"] as const;

/** A's `main` before A's row is read. */
const LOADING = { kind: "loading" } as const;

/**
 * Where `session`'s conversation `conversation` works, its main one without (see the file's head); A's hold's state
 * while its choices aren't in (loading, unavailable, failed).
 */
export function useConversationLocation(
	session: SessionId,
	conversation: ConversationKey | undefined,
): NotReady | ConversationLocation {
	const agent = useSessionAgent(session, LOCATION_READ);
	const notReady = agent.kind === "ready" ? undefined : agent;
	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const settings = data?.settings;
	const own = data?.location;
	// The main conversation: a switch of the session's tree moves it; `null` until A's row is read.
	const main = data?.main ?? undefined;
	const found = useMemo(() => {
		if (settings === undefined || own === undefined || main === undefined) return undefined;
		const key = conversation ?? main;
		// A row's location: absent, none of its own; `null`, nowhere (a set choice).
		const ownOf = (of: ConversationKey) => settings.rows.find((row) => row.conversation === of)?.location;
		const mainOwn = ownOf(main);
		const sessions = mainOwn === undefined ? own : mainOwn;
		const keyOwn = key === main ? undefined : ownOf(key);
		return { key, chosen: keyOwn === undefined ? sessions : keyOwn };
	}, [settings, own, main, conversation]);
	// One answer while it says the same, made of its fields: any change of the choices makes new row objects.
	const key = found?.key;
	const chosenMachine = found?.chosen?.machine;
	const chosenFolder = found?.chosen?.folder;
	return useMemo(() => {
		if (notReady !== undefined) return notReady;
		if (key === undefined) return LOADING;
		return { kind: "ready", key, chosen: whereOf(chosenMachine, chosenFolder) ?? null };
	}, [notReady, key, chosenMachine, chosenFolder]);
}

/** The location on `machine` at `folder`; none without a machine. */
function whereOf(
	machine: Location["machine"] | undefined,
	folder: Location["folder"] | undefined,
): Location | undefined {
	return machine === undefined || folder === undefined ? undefined : { machine, folder };
}
