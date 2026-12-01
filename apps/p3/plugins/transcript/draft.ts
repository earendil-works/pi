// A person's unsent message, words and chips, by the draft's key (a session's id, or a key of the view that placed the
// composer), with what the composer says about it: one store per person and key (`DraftStore`), the draft's one
// owner. It is kept in page state, so a reload of this plugin finds it and two composers of one draft (one session's
// transcript in two panes) show one value; and its value in the browser's storage, so a page load and a closed tab
// keep it. A send refused after the composer that sent it went (a reload, a pane closed) comes back into the draft
// as it is then, before what was written since. A store is the code of the plugin that made it: after a reload of the
// plugin, an open draft keeps its store, and its behaviour, until the page loads again. Every change is written to the
// storage at once: a 400 KB draft (a 5,000-line paste) takes 1 ms to write, 2 ms with the CPU four times slower
// (Chrome), well inside a frame, so no write waits and none is lost when the page goes. An emptied draft leaves the
// storage.

import { checkValue } from "@earendil-works/p3/v1";
import { usePageState } from "@earendil-works/p3/v1/web";
import { useMemo } from "react";
import { Message } from "./chips.tsx";

/** A draft as the composer shows it. */
export type Draft = {
	readonly value: Message;
	/** The last write to this device's storage failed (full, or refused): the draft lives only as long as the page. */
	readonly unsaved: boolean;
	/** Why the last send or stop failed, until it is closed or the next send. */
	readonly failure: string | undefined;
};

/** One draft's store (see `Draft`), for `useSyncExternalStore`. */
export type DraftStore = {
	readonly read: () => Draft;
	readonly subscribe: (changed: () => void) => () => void;
	/** An edit: the value as it is now. */
	readonly edit: (value: Message) => void;
	/** A send: the draft emptied and the last failure gone. */
	readonly sent: () => void;
	/** A send refused for `reason`: `message` back before the draft as it is now, on a line of its own. */
	readonly refused: (message: Message, reason: string) => void;
	/** A stop failed, for `reason`. */
	readonly failed: (reason: string) => void;
	/** The failure read and closed. */
	readonly dismiss: () => void;
	/** Whether send `sent` is new to the draft (the first ask answers `true`): its refusal comes back once. */
	readonly take: (sent: Promise<unknown>) => boolean;
};

/** Person `person`'s draft `draft`. */
export function useDraftStore(person: string, draft: string): DraftStore {
	// One name for both: the page state's key, and with `p3.` before it the storage's.
	const key = `transcript.composer.${person}.${draft}`;
	// Made by each mount (cheap: the storage is read at the first `read`); the page state keeps the first one made.
	const made = useMemo(() => draftStore(`p3.${key}`), [key]);
	return usePageState(key, made)[0];
}

/** What a draft starts as: nothing written. */
const EMPTY: Message = [];

/**
 * A draft's store, starting as the draft the browser stored under `storageKey`, read at the first `read`: a store the
 * page state does not keep (a remount's) reads nothing.
 */
function draftStore(storageKey: string): DraftStore {
	let kept: Draft | undefined;
	const current = (): Draft => {
		kept ??= { value: storedDraft(storageKey) ?? EMPTY, unsaved: false, failure: undefined };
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
			if (value !== current().value) change(withValue(value));
		},
		sent: () => change({ ...withValue(EMPTY), failure: undefined }),
		refused: (message, reason) => {
			const now = current().value;
			// Elanor merges the adjacent words when it shows the value.
			change({ ...withValue(now.length === 0 ? message : [...message, "\n", ...now]), failure: reason });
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

/** Writes `value` to the storage under `key` (an empty one removed); `false` when the storage refused it. */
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

/** The draft stored under `key`, if a readable one is there. */
function storedDraft(key: string): Message | undefined {
	try {
		const text = localStorage.getItem(key);
		if (text === null) return undefined;
		const value: unknown = JSON.parse(text);
		// A trust boundary: what the browser's storage holds (another version's, a person's edit).
		return checkValue(Message, value) === undefined ? (value as Message) : undefined;
	} catch {
		// Storage refused (a `SecurityError`) or text that is no JSON: no draft to start from.
		return undefined;
	}
}
