// A person's unsent message (words and chips) per draft key, with the composer's notices about it. One store per
// person and key (`DraftStore`) owns the draft. The store lives in page state, so a reload of this plugin finds it and
// two composers of one draft (one transcript in two panes) show one value; the value is also in localStorage, so a
// page load or a closed tab keeps it. A send refused after its composer went (a reload, a closed pane) still comes
// back into the draft, before what was written since. After a reload of the plugin, an open draft keeps the old code's
// store until the page loads again. Every change is written to localStorage at once: a 400 KB draft (a 5,000-line
// paste) takes 1 ms to write, 2 ms with the CPU four times slower (Chrome), well inside a frame, so no write is
// deferred and none is lost when the page goes. An emptied draft is removed from localStorage. A message sent but not
// yet gone out (waiting behind a model pick) stays in localStorage too, until it is dispatched: a page load before
// then finds it back in the draft (Astra, round 2; p3 dropped it at Send). Refused sends come back in the order they
// were sent, before what was written since.

import { arr, checkValue } from "@earendil-works/p4/v1";
import { usePageState } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { Message } from "./chips.tsx";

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
	/**
	 * After a send of `message`: empties the draft and clears the failure; `message` is kept until `dispatched` (or
	 * `refused`) with the id this answers, so a page load before it goes out finds it back.
	 */
	readonly sent: (message: Message) => number;
	/** Send `id` went out (or was taken): it is no longer kept. */
	readonly dispatched: (id: number) => void;
	/**
	 * A send refused for `reason` (`undefined`: the placing view's notice says why): puts `message` back before the
	 * current draft, on a line of its own, after the refused sends put back before it since the last edit (so they
	 * come back in the order they were sent). With `id`, the kept send of that id is given up.
	 */
	readonly refused: (message: Message, reason: string | undefined, id?: number) => void;
	/** A stop failed for `reason`. */
	readonly failed: (reason: string) => void;
	/** Closes the failure's notice. */
	readonly dismiss: () => void;
	/** `true` only the first time `sent` is asked about, so its refusal comes back once. */
	readonly take: (sent: Promise<unknown>) => boolean;
};

/** The store of `person`'s draft `draft`. */
export function useDraftStore(person: string, draft: string): DraftStore {
	const key = `transcript.composer.${person}.${draft}`;
	// Each mount makes one (cheap: localStorage is read at the first `read`); page state keeps the first.
	const made = useMemo(() => draftStore(`p4.${key}`), [key]);
	return usePageState(key, made)[0];
}

const EMPTY: Message = [];

/**
 * A draft's store, starting from the draft stored under `storageKey`. localStorage is read at the first `read`, so a
 * store that page state does not keep (a remount's) never reads it.
 */
function draftStore(storageKey: string): DraftStore {
	const sendingKey = `${storageKey}.sending`;
	let kept: Draft | undefined;
	/** The sends not gone out yet, by id, in the order they were sent. */
	const sending = new Map<number, Message>();
	let nextId = 1;
	/** Where the next refused send goes back: after those put back since the last edit. */
	let restoreAt = 0;
	const current = (): Draft => {
		if (kept === undefined) {
			// Sends a page load interrupted before they went out come back first, in the order they were sent.
			const left = storedSending(sendingKey);
			let value = storedDraft(storageKey) ?? EMPTY;
			for (const message of [...left].reverse()) value = lines(message, value);
			kept = { value, unsaved: left.length > 0 && !stored(storageKey, value), failure: undefined };
			if (left.length > 0) storeSending(sendingKey, sending);
		}
		return kept;
	};
	const subscribers = new Set<() => void>();
	const taken = new WeakSet<Promise<unknown>>();
	const change = (next: Draft) => {
		kept = next;
		for (const changed of subscribers) changed();
	};
	const withValue = (value: Message): Draft => ({ ...current(), value, unsaved: !stored(storageKey, value) });
	return {
		read: current,
		subscribe: (changed) => {
			subscribers.add(changed);
			return () => {
				subscribers.delete(changed);
			};
		},
		edit: (value) => {
			if (value === current().value) return;
			restoreAt = 0;
			change(withValue(value));
		},
		sent: (message) => {
			const id = nextId++;
			sending.set(id, message);
			const saved = storeSending(sendingKey, sending);
			restoreAt = 0;
			const draft = withValue(EMPTY);
			change({ ...draft, failure: undefined, unsaved: draft.unsaved || !saved });
			return id;
		},
		dispatched: (id) => {
			if (sending.delete(id)) storeSending(sendingKey, sending);
		},
		refused: (message, reason, id) => {
			if (id !== undefined && sending.delete(id)) storeSending(sendingKey, sending);
			const now = current().value;
			// Adjacent words are not merged here: Elanor merges them when it shows the value. The sends put back since the
			// last edit end at `restoreAt` (the line break after them, if any, starts the rest).
			const lead = lines(now.slice(0, restoreAt), message);
			const value = restoreAt === 0 ? lines(lead, now) : [...lead, ...now.slice(restoreAt)];
			restoreAt = lead.length;
			change({ ...withValue(value), failure: reason });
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

/** Writes `value` to localStorage under `key` (an empty one removed); `false` when localStorage refused it. */
function stored(key: string, value: Message): boolean {
	try {
		if (value.length === 0) localStorage.removeItem(key);
		else localStorage.setItem(key, JSON.stringify(value));
		return true;
	} catch {
		// Storage full or refused (a private window): the composer says so.
		return false;
	}
}

/** `first` and `second` on lines of their own (either may be empty). */
function lines(first: Message, second: Message): Message {
	if (first.length === 0) return second;
	return second.length === 0 ? first : [...first, "\n", ...second];
}

/** Writes the sends not gone out yet under `key` (none: removed); `false` when localStorage refused it. */
function storeSending(key: string, sending: ReadonlyMap<number, Message>): boolean {
	try {
		if (sending.size === 0) localStorage.removeItem(key);
		else localStorage.setItem(key, JSON.stringify([...sending.values()]));
		return true;
	} catch {
		// Storage full or refused (a private window): the composer says so.
		return false;
	}
}

/** The sends a page load interrupted before they went out, stored under `key`, if readable ones are there. */
function storedSending(key: string): readonly Message[] {
	try {
		const text = localStorage.getItem(key);
		if (text === null) return [];
		const value: unknown = JSON.parse(text);
		// A trust boundary: what the browser's storage holds (another version's, a person's edit).
		return checkValue(arr(Message), value) === undefined ? (value as Message[]) : [];
	} catch {
		// Storage refused (a `SecurityError`) or invalid JSON: none.
		return [];
	}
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
