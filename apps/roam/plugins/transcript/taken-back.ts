// The reader's own queued messages a Stop withdrew, back into their draft (target §9, "Who sent an input"). A Stop
// records each person's withdrawn messages on the worker (the sessions plugin's `ReturnsDoc`), which the feed's
// `returned` follows for its reader, live; the composer takes each one as it arrives (`take`: one take wins, so of two
// composers or two devices one puts it back), its words and mentions back into the draft, in the order queued: one
// drain per draft takes them one at a time, so one arriving while a take waits goes after it. Nothing is asked or
// polled: a record written after the run ended arrives as any change of the feed does.

import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, type Returned } from "@earendil-works/pi-roam/v1/sessions";
import { type Access, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { type Message, saidValue } from "./chips.tsx";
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
		if (returned === undefined || store === undefined) return;
		drained(store, returned, ({ item, said, mentions }) => ({
			item,
			message: saidValue(said, mentions),
			take: async () => {
				const taken = await call((ctx) => send.take({ item }, ctx));
				return taken.kind === "done" && taken.value;
			},
		}));
	}, [returned, send, store]);
}

/** A message to take back into a draft: its item, its words and mentions, and its take (true: this one won it). */
type Taking = { readonly item: number; readonly message: Message; readonly take: () => Promise<boolean> };

/**
 * One draft's drain: the items queued or being taken (each taken once, however often the value changes meanwhile; a
 * take answered is gone from `returned` by then, as the worker's change reaches the page before the call's answer), the
 * ones waiting, in the order they came, and whether it runs.
 */
type Drain = { readonly queued: Set<number>; readonly waiting: Taking[]; running: boolean };

/** Each draft's one drain, by its store: two composers of one draft take into it in one order. */
const drains = new WeakMap<DraftStore, Drain>();

/**
 * Queues on `store`'s drain the rows of `returned` not queued yet (each made a `Taking` by `takingOf` only then: its
 * message and its take once), after what waits there, and runs the drain if it isn't running.
 */
function drained(store: DraftStore, returned: readonly Returned[], takingOf: (row: Returned) => Taking): void {
	let drain = drains.get(store);
	if (drain === undefined) {
		drain = { queued: new Set(), waiting: [], running: false };
		drains.set(store, drain);
	}
	for (const row of returned) {
		if (drain.queued.has(row.item)) continue;
		drain.queued.add(row.item);
		drain.waiting.push(takingOf(row));
	}
	if (!drain.running) void takeAll(store, drain);
}

/** Takes what waits on `drain` one at a time, in order, each one won into `store`'s draft, until none waits. */
async function takeAll(store: DraftStore, drain: Drain): Promise<void> {
	drain.running = true;
	for (let next = drain.waiting.shift(); next !== undefined; next = drain.waiting.shift()) {
		if (await next.take()) store.takenBack(next.message);
		drain.queued.delete(next.item);
	}
	drain.running = false;
}
