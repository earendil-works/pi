// The reader's own queued messages a Stop withdrew, back into their draft (target §9, "Who sent an input"). A Stop
// records each person's withdrawn messages on the worker (the sessions plugin's `ReturnsDoc`), which the feed's
// `returned` follows for its reader, live; the composer takes each one as it arrives (`take`: one take wins, so of two
// composers or two devices one puts it back), its words and mentions back into the draft, in the order queued. Nothing
// is asked or polled: a record written after the run ended arrives as any change of the feed does.

import type { PersonId, SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import { type Access, useAction, useHeld } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useRef } from "react";
import { saidValue } from "./chips.tsx";
import { useDraftStore } from "./draft.ts";

/** What the hook reads of the feed: the reader's withdrawn messages. */
const RETURNED = ["returned"] as const;

/**
 * Takes the reader's withdrawn messages in `session`'s `conversation` back into draft `draft` (see the file's head)
 * with the feed's Send (`send`); nothing while the reader (`person`) isn't known.
 */
export function useTakenBack(
	session: SessionId,
	conversation: ConversationKey,
	send: Access<typeof AgentConversation, "send">,
	person: PersonId | undefined,
	draft: string,
): void {
	const store = useDraftStore(person, draft);
	const hold = useHeld(AgentConversation, { session, conversation }, RETURNED);
	const returned = hold.kind === "ready" ? hold.held.data.returned : undefined;
	const action = useAction(send);
	const call = useEffectEvent(action.overlap);
	// The items whose take is out: each is taken once, however often the value changes meanwhile; a take answered is
	// gone from `returned` by then (the worker's change reaches the page before the call's answer).
	const taking = useRef(new Set<number>());
	useEffect(() => {
		if (returned === undefined || store === undefined) return;
		const fresh = returned.filter(({ item }) => !taking.current.has(item));
		if (fresh.length === 0) return;
		for (const { item } of fresh) taking.current.add(item);
		// One after another: the draft gets them in the order queued.
		void call(async (ctx) => {
			for (const { item, said, mentions } of fresh)
				if (await send.take({ item }, ctx)) store.takenBack(saidValue(said, mentions));
			return null;
		}).finally(() => {
			for (const { item } of fresh) taking.current.delete(item);
		});
	}, [returned, send, store]);
}
