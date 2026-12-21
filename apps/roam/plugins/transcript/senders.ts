// Who sent a message, as a transcript's reader sees it (target §6, §18): from the input entry's author, never its text.
// The names come from the session's people list, held once per page and looked up by id, so a renamed person shows
// their new name; a person not in the list (gone, or a list the reader may not see) keeps the name the entry stored.
// Every reader sees the names.

import type { PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { useMe, usePeople } from "@earendil-works/pi-roam/v1/web";
import { createContext, useMemo } from "react";
import type { MessageSender } from "./contract.web.ts";

/** Who reads the transcript and the people's names now, for the rows' sender lines. */
export type Senders = {
	/** The reader's person id; `undefined` while the page doesn't know its reader (every person's message is theirs). */
	readonly reader: PersonId | undefined;
	/** A person's name now by their id; `undefined` for one the page doesn't know. */
	readonly nameOf: (person: PersonId) => string | undefined;
};

/**
 * A transcript's `Senders`, provided around its rows. A context, so new names re-render the messages and no other row;
 * outside a transcript (a row rendered alone) every person's message is the reader's.
 */
export const SendersContext = createContext<Senders>({ reader: undefined, nameOf: () => undefined });

/**
 * The `Senders` of session `session`'s transcript: the reader from `useMe`, the names from the session's people list
 * (`usePeople`, the page's one hold of it), a new value only when either changes.
 */
export function useSenders(session: WorkspaceId): Senders {
	const me = useMe();
	const people = usePeople(session);
	const reader = me?.kind === "person" ? me.person : undefined;
	// By the rows' identity: the hold's answer is a new object at each render, its rows the same until the list changes
	// (else every message would render again with each new entry).
	const rows = people.kind === "ready" ? people.rows : undefined;
	return useMemo(() => {
		const names = new Map<PersonId, string>();
		for (const { party, name } of rows ?? [])
			if (party.kind === "person" && name !== "") names.set(party.person, name);
		return { reader, nameOf: (person) => names.get(person) };
	}, [reader, rows]);
}

/** Who sent a message, as its reader sees it: the reader, or someone its sender line names. */
export type Sender = { readonly kind: "reader" } | MessageSender;

/** The reader. */
const READER: Sender = { kind: "reader" };

/**
 * Who sent another plugin's message (an entry kind of its own with a model message), which the transcript can't read:
 * a person it doesn't know ("Someone"), committed or queued.
 */
export const SOMEONE: MessageSender = { kind: "person", name: undefined };

/** This session's own agent (a `pi.user` entry is Durable's own: a hook's continuation), unnamed: "Agent". */
const OWN_AGENT: Sender = { kind: "agent", title: undefined };

/** The sender of an input by `author` (`undefined`: Durable's own `pi.user`), as `senders.reader` sees it. */
export function senderOf(author: InputAuthor | undefined, senders: Senders): Sender {
	switch (author?.kind) {
		case undefined:
			return OWN_AGENT;
		case "person":
			return senders.reader === undefined || author.person === senders.reader
				? READER
				: { kind: "person", name: senders.nameOf(author.person) ?? author.name };
		case "agent":
			return { kind: "agent", title: author.name };
		case "subagent":
			return { kind: "subagent", name: author.name, conversation: author.conversation, outcome: author.outcome };
		case "conversation":
			return { kind: "subagent", name: author.name, conversation: author.conversation };
		case "plugin":
			return { kind: "plugin", name: author.name };
	}
}

/**
 * Whether two inputs are one sender's: a person by id, an agent by its session, a subagent's report or an agent of the
 * session's message by its conversation, a plugin's by the plugin and the name it signs with.
 */
export function sameAuthor(one: InputAuthor | undefined, other: InputAuthor | undefined): boolean {
	switch (one?.kind) {
		case undefined:
			return other === undefined;
		case "person":
			return other?.kind === "person" && other.person === one.person;
		case "agent":
			return other?.kind === "agent" && other.session === one.session;
		case "subagent":
		case "conversation":
			return other?.kind === one.kind && other.conversation === one.conversation;
		case "plugin":
			return other?.kind === "plugin" && other.plugin === one.plugin && other.name === one.name;
	}
}
