// A shown conversation's mentions known by label, live (`KnownLabels`: the session's people and the inputs' mentions),
// for its answers (`answer-mentions.ts`). A store the answers' parts follow with `useSyncExternalStore`, one per shown
// conversation and the same object for its life, so a change of the labels (the people list arriving, an input with a
// new mention) draws again only the parts that may name a mention by label (a text with an `@`, a code span:
// `answer-markdown.tsx`), never every answer.

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import { type TranscriptItem, usePeople } from "@earendil-works/p4/v1/web";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
	type Known,
	type KnownLabels,
	knownLabels,
	mentionsAfter,
	NO_LABELS,
	type Person,
	sameMentions,
} from "./answer-mentions.ts";

/** A shown conversation's mentions known by label (see the file's head). */
export class KnownMentions {
	/** Where the conversation shows: its chips open from there. */
	readonly where: MentionWhere;
	#labels: KnownLabels = NO_LABELS;
	#people: readonly Person[] = [];
	#mentions: readonly Known[] = [];
	readonly #followers = new Set<() => void>();

	constructor(where: MentionWhere) {
		this.where = where;
	}

	/** The labels now: the same object until they change. */
	readonly labels = (): KnownLabels => this.#labels;

	/** Calls `changed` when the labels change, until the returned function is called. */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#followers.add(changed);
		return () => this.#followers.delete(changed);
	};

	/** Takes the session's `people` and the inputs' `mentions`: new labels, told to the followers, only if either changed. */
	update(people: readonly Person[], mentions: readonly Known[]): void {
		if (people === this.#people && sameMentions(mentions, this.#mentions)) return;
		this.#people = people;
		this.#mentions = mentions;
		const before = this.#labels;
		// None known stays the one empty value: a conversation with no people and no mentions yet draws nothing again.
		this.#labels = people.length === 0 && mentions.length === 0 ? NO_LABELS : knownLabels(people, mentions);
		if (this.#labels !== before) for (const changed of this.#followers) changed();
	}
}

/** No items read yet. */
const NO_MENTIONS: { readonly items: readonly TranscriptItem[]; readonly mentions: readonly Known[] } = {
	items: [],
	mentions: [],
};

/**
 * The mentions known in session `session`'s `conversation`, whose entries are `items`: its people (the page's one hold
 * of the session's list) and its inputs' mentions, taken after each render that changed either.
 */
export function useKnownMentions(
	session: SessionId,
	conversation: ConversationKey,
	items: readonly TranscriptItem[],
): KnownMentions {
	const known = useMemo(
		() => new KnownMentions({ workspace: session, session, conversation }),
		[session, conversation],
	);
	const list = usePeople(session);
	// By the rows' identity: the hold's answer is a new object at each render, its rows the same until the list changes.
	const rows = list.kind === "ready" ? list.rows : undefined;
	const people = useMemo(
		() =>
			(rows ?? []).flatMap((row): Person[] =>
				row.party.kind === "person" && row.name !== "" ? [{ person: row.party.person, name: row.name }] : [],
			),
		[rows],
	);
	// The last items and their mentions: a commit reads only the items it added.
	const kept = useRef<{ readonly items: readonly TranscriptItem[]; readonly mentions: readonly Known[] }>(NO_MENTIONS);
	const mentions = useMemo(() => {
		const next = mentionsAfter(items, kept.current.items, kept.current.mentions);
		kept.current = { items, mentions: next };
		return next;
	}, [items]);
	useLayoutEffect(() => known.update(people, mentions), [known, people, mentions]);
	return known;
}
