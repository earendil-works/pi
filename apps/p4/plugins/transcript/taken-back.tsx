// The reader's own queued messages a Stop withdrew, back into their draft (target §9, "Who sent an input"): each of
// the reader's queued messages, once it shows in the queue (also on a page loaded while it is queued), is followed to
// its end (`AgentConversation.settled`): withdrawn and not by the reader here (Edit, Cancel: `DraftStore.takes`), its
// words and mentions go back into the draft, as Edit puts one back; placed, nothing. Whoever pressed Stop, in this tab,
// another or as another person, the sender gets theirs back. A drawn input (a widget's send) has no words to put back.

import type { PersonId } from "@earendil-works/p4/v1";
import { drawnInput, inputAuthor } from "@earendil-works/p4/v1/harness";
import type { AgentConversation, QueueEnd } from "@earendil-works/p4/v1/sessions";
import { type Access, useAction } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent } from "react";
import { saidValue } from "./chips.tsx";
import { saidOf, textOf } from "./content.ts";
import { useDraftStore } from "./draft.ts";
import type { LiveStore } from "./live-store.ts";

/** What the take-back follows: the conversation's live queue, the feed's Send, the reader and their draft. */
export type TakenBackProps = {
	readonly live: LiveStore;
	readonly send: Access<typeof AgentConversation, "send">;
	readonly person: PersonId;
	readonly draft: string;
};

/** Follows the reader's queued messages and takes back those a Stop withdrew (see the file's head); draws nothing. */
export function TakenBack({ live, send, person, draft }: TakenBackProps) {
	const store = useDraftStore(person, draft);
	const action = useAction(send);
	const call = useEffectEvent(action.overlap);
	useEffect(() => {
		// Followed once each, for this feed's life here.
		const followed = new Set<number>();
		const look = () => {
			for (const item of live.get("queued")) {
				if (item.mode === "write" || followed.has(item.id)) continue;
				const author = inputAuthor(item.entry);
				if (author?.kind !== "person" || author.person !== person || drawnInput(item.entry) !== undefined) continue;
				followed.add(item.id);
				const { content, mentions } = saidOf(item.entry, item.content);
				const message = saidValue(textOf(content), mentions);
				void call((ctx) => send.settled({ submission: item.id }, ctx)).then((end) => {
					if (end.kind === "done" && withdrawnByOthers(end.value, store.taking(item.id))) store.takenBack(message);
				});
			}
		};
		look();
		return live.subscribe("queued", look);
	}, [live, send, person, store]);
	return null;
}

/** Whether an input that ended `end` goes back to its sender: withdrawn, and not by them here (`taking`). */
function withdrawnByOthers(end: QueueEnd, taking: boolean): boolean {
	return end === "withdrawn" && !taking;
}
