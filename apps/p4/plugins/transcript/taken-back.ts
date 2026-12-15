// The reader's own queued messages a Stop withdrew, back into their draft (target §9, "Who sent an input"). A Stop
// records each person's withdrawn messages on the worker (the sessions plugin's `ReturnsDoc`); the composer asks for the
// reader's (`AgentConversation.returns`, answered at once) as it mounts, and again whenever the queue changes or the
// run ends, and takes each (`take`: one take wins, so of two composers or two devices one puts it back), its words and
// mentions back into the draft, in the order queued. Nothing waits: no call stays open, the worker isn't held.

import type { PersonId } from "@earendil-works/p4/v1";
import type { AgentConversation } from "@earendil-works/p4/v1/sessions";
import { type Access, useAction } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent } from "react";
import { saidValue } from "./chips.tsx";
import { useReaderDraft } from "./draft.ts";
import type { LiveStore } from "./live-store.ts";

/**
 * Takes the reader's withdrawn messages back into draft `draft` (see the file's head), following `live` with the
 * feed's Send (`send`); nothing while the reader (`person`) isn't known or Send isn't given.
 */
export function useTakenBack(
	live: LiveStore,
	send: Access<typeof AgentConversation, "send"> | undefined,
	person: PersonId | undefined,
	draft: string,
): void {
	const store = useReaderDraft(person, draft);
	const action = useAction(send);
	const call = useEffectEvent(action.overlap);
	useEffect(() => {
		if (send === undefined || store === undefined) return;
		// One ask at a time: a change while one is out asks once more after it.
		let asking = false;
		let again = false;
		const ask = () => {
			if (asking) {
				again = true;
				return;
			}
			asking = true;
			void call(async (ctx) => {
				for (const { item, said, mentions } of await send.returns({}, ctx))
					if (await send.take({ item }, ctx)) store.takenBack(saidValue(said, mentions));
				return null;
			}).finally(() => {
				asking = false;
				if (again) {
					again = false;
					ask();
				}
			});
		};
		ask();
		const stops = [live.subscribe("queued", ask), live.subscribe("busy", ask)];
		return () => {
			for (const stop of stops) stop();
		};
	}, [live, send, store]);
}
