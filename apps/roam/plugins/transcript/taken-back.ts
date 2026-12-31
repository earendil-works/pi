// The reader's own queued messages a Stop withdrew, back into their draft (target §9, "Who sent an input"). A Stop
// records each person's withdrawn messages on the worker (the sessions plugin's `ReturnsDoc`), which the feed's
// `returned` follows for its reader, live; the composer takes them all at once (`take`: one commit takes every row the
// caller has returned, so two composers or two devices never split them between drafts), its words and mentions back
// into the draft, in the order queued. Nothing is asked or polled: a record written after the run ended arrives as any
// change of the feed does.

import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, type Returned } from "@earendil-works/pi-roam/v1/sessions";
import { type Access, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { saidValue } from "./chips.tsx";
import { type DraftStore, useDraftStore } from "./draft.ts";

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
	useEffect(() => {
		if (returned === undefined || store === undefined || returned.length === 0) return;
		drained(store, async () => {
			const taken = await call((ctx) => send.take({}, ctx));
			return taken.kind === "done" ? taken.value : [];
		});
	}, [returned, send, store]);
}

/** One draft's drain: whether a take is out, and whether another take was asked for while it ran. */
type Drain = { running: boolean; again: boolean };

/** Each draft's one drain, by its store: two composers of one draft share it. */
const drains = new WeakMap<DraftStore, Drain>();

/**
 * Takes the caller's returned messages into `store`'s draft, one take at a time: `take` gets all of the caller's rows
 * in one commit and their messages go into the draft in the order taken. A take asked for while one is out runs once
 * after it, so rows added meanwhile are not lost.
 */
function drained(store: DraftStore, take: () => Promise<readonly Returned[]>): void {
	let drain = drains.get(store);
	if (drain === undefined) {
		drain = { running: false, again: false };
		drains.set(store, drain);
	}
	if (drain.running) {
		drain.again = true;
		return;
	}
	void takeAll(store, drain, take);
}

/** Runs `take` until no take was asked for while one ran, putting each message taken back into `store`'s draft. */
async function takeAll(store: DraftStore, drain: Drain, take: () => Promise<readonly Returned[]>): Promise<void> {
	drain.running = true;
	try {
		do {
			drain.again = false;
			const rows = await take();
			for (const { said, mentions } of rows) store.takenBack(saidValue(said, mentions));
		} while (drain.again);
	} finally {
		drain.running = false;
	}
}
