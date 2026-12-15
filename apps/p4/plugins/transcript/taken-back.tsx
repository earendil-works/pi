// The reader's own queued messages a Stop withdrew, back into their draft (target §9, "Who sent an input"): the page
// follows the conversation's queue live; when one of the reader's own queued messages leaves it (also one queued before
// this page loaded), it asks where that input stands (`AgentConversation.end`, answered at once): withdrawn and not by
// the reader here (Edit, Cancel: `DraftStore.takes`), its words and mentions go back into the draft, as Edit puts one
// back; placed, nothing. Whoever pressed Stop, in this tab, another or as another person, the sender gets theirs back,
// while a page of theirs shows the conversation. A drawn input (a widget's send) has no words to put back.

import type { PersonId } from "@earendil-works/p4/v1";
import { drawnInput, inputAuthor } from "@earendil-works/p4/v1/harness";
import type { AgentConversation } from "@earendil-works/p4/v1/sessions";
import { type Access, useAction } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent } from "react";
import type { Message } from "./chips.tsx";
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
		// The reader's queued messages as last seen, by item, with what each said: an item gone since left the queue.
		let queued = new Map<number, Message>();
		const look = () => {
			const now = new Map<number, Message>();
			for (const item of live.get("queued")) {
				if (item.mode === "write") continue;
				const author = inputAuthor(item.entry);
				if (author?.kind !== "person" || author.person !== person || drawnInput(item.entry) !== undefined) continue;
				const { content, mentions } = saidOf(item.entry, item.content);
				now.set(item.id, queued.get(item.id) ?? saidValue(textOf(content), mentions));
			}
			const left = [...queued].filter(([item]) => !now.has(item) && !store.taking(item));
			queued = now;
			if (left.length === 0) return;
			// One after another, so several withdrawn together come back in the order they were queued.
			void call(async (ctx) => {
				for (const [item, message] of left)
					if ((await send.end({ submission: item }, ctx)) === "withdrawn") store.takenBack(message);
				return null;
			});
		};
		look();
		return live.subscribe("queued", look);
	}, [live, send, person, store]);
	return null;
}
