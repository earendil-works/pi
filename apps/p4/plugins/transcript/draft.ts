// A person's unsent message (words and chips) per draft key, with the composer's notices about it. One store per
// person and key (`DraftStore`) owns the draft. The store lives in page state, so a reload of this plugin finds it and
// two composers of one draft (one transcript in two panes) show one value; the value is also in localStorage, so a
// page load or a closed tab keeps it. A send refused after its composer went (a reload, a closed pane) still comes
// back into the draft, before what was written since. After a reload of the plugin, an open draft keeps the old code's
// store until the page loads again. Every change is written to localStorage at once: a 400 KB draft (a 5,000-line
// paste) takes 1 ms to write, 2 ms with the CPU four times slower (Chrome), well inside a frame, so no write is
// deferred and none is lost when the page goes. An emptied draft is removed from localStorage.
//
// p4 (Astra, round 2 and its recheck; p3 dropped a message at Send): a message sent but not yet gone out (waiting
// behind a model pick) stays in localStorage, under its own key (`<draft>.sending.<owner>.<time>.<id>`), until it is
// dispatched or refused. Its owner is this store, which holds a Web Lock of its own name while its page lives: a page
// that finds a waiting send whose owner's lock nobody holds (the page that sent it was reloaded or closed) puts it back
// in the draft; one still owned by a live page (another tab) is left alone. A send moves the stored draft to its key:
// the draft's key is removed before the send's is written, so the move needs no room for a second copy (if the write
// fails anyway, the draft is put back). Refused and recovered sends come back in the order they were sent, before what
// was written since.

import { checkValue } from "@earendil-works/p4/v1";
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
	 * current draft, on a line of its own, among the sends put back since the last edit in the order they were sent
	 * (`id`'s: its kept copy is given up; none: a send started elsewhere, before them all).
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
	const owner = crypto.randomUUID();
	const sendingPrefix = `${storageKey}.sending.`;
	let kept: Draft | undefined;
	let nextId = 1;
	/** Each waiting send's key, by id. */
	const keys = new Map<number, string>();
	/** Gives up send `id`'s kept copy. */
	const forget = (id: number) => {
		const key = keys.get(id);
		if (key === undefined) return;
		keys.delete(id);
		removeKey(key);
	};
	/** The sends put back since the last edit, in the order they were sent, before `rest` (the draft then). */
	let restored: { readonly order: number; readonly message: Message }[] = [];
	let rest: Message = EMPTY;
	const current = (): Draft => {
		if (kept === undefined) {
			kept = { value: storedDraft(storageKey) ?? EMPTY, unsaved: false, failure: undefined };
			// Held while this page lives: another page tells a send of a live owner from one whose page is gone.
			void navigator.locks.request(`${sendingPrefix}${owner}`, () => new Promise(() => {}));
			void recover();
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
	/** Puts `message` back among the sends put back since the last edit, at its place by `order`. */
	const restore = (message: Message, order: number): Message => {
		if (restored.length === 0) rest = current().value;
		const at = restored.findIndex((each) => each.order > order);
		restored.splice(at === -1 ? restored.length : at, 0, { order, message });
		let value = rest;
		for (let index = restored.length - 1; index >= 0; index--) value = lines(restored[index]!.message, value);
		return value;
	};
	/** Puts back the waiting sends of pages that are gone (their owner's lock is free), oldest first. */
	const recover = async () => {
		const held = new Set(((await navigator.locks.query()).held ?? []).map((lock) => lock.name));
		const left = waitingSends(sendingPrefix).filter((send) => !held.has(`${sendingPrefix}${send.owner}`));
		if (left.length === 0) return;
		let value = current().value;
		for (const [index, send] of left.entries()) {
			// Before this page's own sends (their ids start at 1), in the order they were sent.
			value = restore(send.message, index - left.length);
			removeKey(send.key);
		}
		change(withValue(value));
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
			if (value === current().value) return;
			restored = [];
			change(withValue(value));
		},
		sent: (message) => {
			const id = nextId++;
			restored = [];
			// The time orders the waiting sends of pages that are gone, when another page puts them back.
			const key = `${sendingPrefix}${owner}.${String(Date.now()).padStart(15, "0")}.${String(id).padStart(8, "0")}`;
			keys.set(id, key);
			const moved = moveDraft(storageKey, key, message);
			change({ ...current(), value: EMPTY, failure: undefined, unsaved: !moved });
			return id;
		},
		dispatched: forget,
		refused: (message, reason, id) => {
			if (id !== undefined) forget(id);
			change({ ...withValue(restore(message, id ?? 0)), failure: reason });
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

/**
 * Moves the stored draft at `draftKey` to `sendingKey` as `message` (a send's kept copy), in that order so the move
 * needs no room for a second copy; `false` (the draft put back) when localStorage refused the write.
 */
function moveDraft(draftKey: string, sendingKey: string, message: Message): boolean {
	let before: string | null = null;
	try {
		before = localStorage.getItem(draftKey);
		localStorage.removeItem(draftKey);
		localStorage.setItem(sendingKey, JSON.stringify(message));
		return true;
	} catch {
		// Storage full or refused (a private window): the draft's last copy stays where it was; the composer says so.
		try {
			if (before !== null) localStorage.setItem(draftKey, before);
		} catch {
			// Refused again: the page keeps it, as for any draft not saved.
		}
		return false;
	}
}

/** Removes `key` from localStorage (refused: nothing to do, the next page finds the send and puts it back). */
function removeKey(key: string): void {
	try {
		localStorage.removeItem(key);
	} catch {
		// Storage refused (a `SecurityError`).
	}
}

/** The waiting sends stored under `prefix` (`<owner>.<time>.<id>` after it), in the order they were sent. */
function waitingSends(prefix: string): { readonly key: string; readonly owner: string; readonly message: Message }[] {
	const sends: { key: string; owner: string; at: string; message: Message }[] = [];
	try {
		for (let index = 0; index < localStorage.length; index++) {
			const key = localStorage.key(index);
			if (key === null || !key.startsWith(prefix)) continue;
			const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
			// A trust boundary: what the browser's storage holds (another version's, a person's edit).
			if (checkValue(Message, value) !== undefined) continue;
			const [owner = "", at = ""] = key.slice(prefix.length).split(".");
			sends.push({ key, owner, at, message: value as Message });
		}
	} catch {
		// Storage refused (a `SecurityError`) or invalid JSON: none.
		return [];
	}
	// By the time each was sent (padded, so text order is time order), then by key (one owner's ids).
	return sends.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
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
