// A person's unsent message (words and chips) per draft key, with the composer's notices about it. One store per
// person and key (`DraftStore`) owns the draft. The store lives in page state, so a reload of this plugin finds it and
// two composers of one draft (one transcript in two panes) show one value; the value is also in localStorage, so a
// page load or a closed tab keeps it. A send refused after its composer went (a reload, a closed pane) still comes
// back into the draft, before what was written since. After a reload of the plugin, an open draft keeps the old code's
// store until the page loads again. Every change is written to localStorage at once: a 400 KB draft (a 5,000-line
// paste) takes 1 ms to write, 2 ms with the CPU four times slower (Chrome), well inside a frame, so no write is
// deferred and none is lost when the page goes. An emptied draft is removed from localStorage; an upload's chip is
// never written (`uploads.ts`: a page load ends the upload).
//
// p4 (Astra, round 2): refused sends come back in the order they were sent, also when answered out of order or with an
// edit between them. A send not yet answered lives only in this page's memory: a page closed or loaded before it was
// answered loses it, as p2 does.

import { checkValue, type PersonId, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { usePageState } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { Message } from "./chips.tsx";
import { transcriptPlugin } from "./plugin.ts";

/** A draft as the composer shows it. */
export type Draft = {
	readonly value: Message;
	/** The last write to localStorage failed (full or refused): the draft lasts only as long as the page. */
	readonly unsaved: boolean;
	/** Why the last send or stop failed, until it is closed or the next send. */
	readonly failure: string | undefined;
};

/** One draft's store (see `Draft`), for `useSyncExternalStore`. */
export type DraftStore = {
	readonly read: () => Draft;
	readonly subscribe: (changed: () => void) => () => void;
	readonly edit: (value: Message) => void;
	/** After a send: empties the draft and clears the failure; answers the send's number, for `refused`. */
	readonly sent: () => number;
	/**
	 * A send refused for `reason`: puts `message` back before the current draft, on a line of its own, among the
	 * refused sends still whole at its start in the order they were sent (`send`: the number `sent` answered; none: a
	 * send started elsewhere, before them all).
	 */
	readonly refused: (message: Message, reason: string, send?: number) => void;
	/**
	 * A queued message taken back to edit: puts `message` back before the current draft, as a refused send started
	 * elsewhere comes back, with no failure, and asks the composer showing the draft for the focus.
	 */
	readonly takenBack: (message: Message) => void;
	/** Calls `focus` when a message is taken back into the draft (`takenBack`); answers how to stop. */
	readonly onTakenBack: (focus: () => void) => () => void;
	/** A stop or a withdrawal failed for `reason`. */
	readonly failed: (reason: string) => void;
	/** Closes the failure's notice. */
	readonly dismiss: () => void;
	/** `true` only the first time `sent` is asked about, so its refusal comes back once. */
	readonly take: (sent: Promise<unknown>) => boolean;
};

/** The draft key of `session`'s `conversation` in `SessionComposer`: where a queued message taken back goes. */
export function conversationDraft(session: SessionId, conversation: ConversationKey): string {
	return `${session}/${conversation}`;
}

/** The store of `person`'s draft `draft`. */
export function useDraftStore(person: PersonId, draft: string): DraftStore {
	const key = draftKey(person, draft);
	// Each mount makes one (cheap: localStorage is read at the first `read`); page state keeps the first.
	const made = useMemo(() => draftStore(key), [key]);
	return usePageState(key, made)[0];
}

const COMPOSER = transcriptPlugin.id("composer");

/**
 * The key of `person`'s draft `draft`, in page state and in localStorage, both shared by every plugin (of the page,
 * of the origin), so it starts with the plugin's name. A person's id (a UUID) holds no `:`; the draft's key, the
 * placing view's text, comes last, so whatever it holds the key stays one person's.
 */
function draftKey(person: PersonId, draft: string): string {
	return `${COMPOSER}:${person}:${draft}`;
}

const EMPTY: Message = [];

/** A refused send or a message taken back, put back: its send's number (0: sent elsewhere) and its message. */
type Restored = { readonly send: number; readonly message: Message };

/**
 * A draft's store, starting from the draft stored under `storageKey`. localStorage is read at the first `read`, so a
 * store that page state does not keep (a remount's) never reads it.
 */
function draftStore(storageKey: string): DraftStore {
	let kept: Draft | undefined;
	let sends = 0;
	/** What was put back since the last send (refused sends, messages taken back), in the order sent: the start. */
	let restored: Restored[] = [];
	const current = (): Draft => {
		kept ??= { value: storedDraft(storageKey) ?? EMPTY, unsaved: false, failure: undefined };
		return kept;
	};
	const subscribers = new Set<() => void>();
	const focusers = new Set<() => void>();
	const taken = new WeakSet<Promise<unknown>>();
	const change = (next: Draft) => {
		kept = next;
		for (const changed of subscribers) changed();
	};
	const withValue = (value: Message): Draft => ({ ...current(), value, unsaved: !stored(storageKey, value) });
	/**
	 * The draft with `message` put back at its start, among the messages put back still whole there in the order they
	 * were sent (`send`: the number `sent` answered; 0: sent elsewhere, before them all).
	 */
	const putBack = (message: Message, send: number): Message => {
		// The messages put back before are kept in place while the draft still starts with them whole; an edit that
		// changed them made them the person's own text.
		const after = afterLines(current().value, restored);
		if (after === undefined) restored = [];
		const rest = after ?? current().value;
		const at = restored.findIndex((each) => each.send > send);
		restored.splice(at === -1 ? restored.length : at, 0, { send, message });
		return restored.reduceRight((below, each) => lines(each.message, below), rest);
	};
	return {
		read: current,
		subscribe: (changed) => {
			subscribers.add(changed);
			return () => {
				subscribers.delete(changed);
			};
		},
		edit: (value) => {
			if (value !== current().value) change(withValue(value));
		},
		sent: () => {
			restored = [];
			change({ ...withValue(EMPTY), failure: undefined });
			return ++sends;
		},
		refused: (message, reason, send = 0) => change({ ...withValue(putBack(message, send)), failure: reason }),
		takenBack: (message) => {
			change(withValue(putBack(message, 0)));
			for (const focus of focusers) focus();
		},
		onTakenBack: (focus) => {
			focusers.add(focus);
			return () => {
				focusers.delete(focus);
			};
		},
		failed: (reason) => change({ ...current(), failure: reason }),
		dismiss: () => {
			if (current().failure !== undefined) change({ ...current(), failure: undefined });
		},
		take: (sent) => {
			if (taken.has(sent)) return false;
			taken.add(sent);
			return true;
		},
	};
}

/** `first` and `second` on lines of their own (either may be empty). */
function lines(first: Message, second: Message): Message {
	if (first.length === 0) return second;
	// Adjacent words are not merged here: Elanor merges them when it shows the value.
	return second.length === 0 ? first : [...first, "\n", ...second];
}

/**
 * What follows `value`'s start when it is `restored`'s messages, each on a line of its own, else `undefined`. Words are
 * compared unit by unit (Elanor merges adjacent words), chips by identity (the editor keeps the objects it
 * was given).
 */
function afterLines(value: Message, restored: readonly Restored[]): Message | undefined {
	if (restored.length === 0) return value;
	let item = 0;
	let offset = 0;
	/** Whether `value` has `char` (one UTF-16 unit) at the cursor; moves past it if so. */
	const word = (char: string): boolean => {
		const at = value[item];
		if (typeof at !== "string" || at[offset] !== char) return false;
		offset++;
		if (offset === at.length) [item, offset] = [item + 1, 0];
		return true;
	};
	for (const [index, each] of restored.entries()) {
		if (index > 0 && !word("\n")) return undefined;
		for (const segment of each.message) {
			if (typeof segment !== "string") {
				if (offset > 0 || value[item] !== segment) return undefined;
				item++;
			} else {
				// UTF-16 units, as `word` reads them: a code point outside the BMP (an emoji) is two.
				for (let index = 0; index < segment.length; index++) if (!word(segment.charAt(index))) return undefined;
			}
		}
	}
	if (item === value.length) return EMPTY;
	if (!word("\n")) return undefined;
	if (offset === 0) return value.slice(item);
	// Inside a word: only a word moves the cursor within an item.
	return [(value[item] as string).slice(offset), ...value.slice(item + 1)];
}

/**
 * Writes `value` to localStorage under `key`, its uploads left out (an upload not landed is discarded by a page load);
 * an empty one removed. `false` when localStorage refused it.
 */
function stored(key: string, value: Message): boolean {
	const kept = value.some(isUpload) ? value.filter((segment) => !isUpload(segment)) : value;
	try {
		if (kept.length === 0) localStorage.removeItem(key);
		else localStorage.setItem(key, JSON.stringify(kept));
		return true;
	} catch {
		// Storage full or refused (a private window): the composer says so.
		return false;
	}
}

function isUpload(segment: Message[number]): boolean {
	return typeof segment !== "string" && segment.kind === "upload";
}

/** The draft stored under `key`, if a readable one is there. */
function storedDraft(key: string): Message | undefined {
	try {
		const text = localStorage.getItem(key);
		if (text === null) return undefined;
		const value: unknown = JSON.parse(text);
		// A trust boundary: what the browser's storage holds (another version's, a person's edit).
		return checkValue(Message, value) === undefined ? (value as Message) : undefined;
	} catch {
		// Storage refused (a `SecurityError`) or invalid JSON: start empty.
		return undefined;
	}
}
