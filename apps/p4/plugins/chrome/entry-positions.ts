// Scroll positions per history entry (`entry-scroll.ts`: the main area's, and the scrollers' inside it, `scrollers.ts`),
// kept in the tab's session storage so a reload or an apply of the chrome finds them. One record for the tab and kind, read and written whole at each step: the frames of one
// origin in the tab (two p4 frames in a framing shell) share it, each writing its own entries into what is there. It
// keeps the latest positions only, as a browser keeps a tab's latest entries; it is never pruned to the entries the
// page sees, since a document sees only its own run of the tab's history (an entry before another origin's is still
// reachable by Back). Where storage refuses or is full, a position lives in the frame's memory instead, lost to a
// reload or an apply of the chrome.

import { chromePlugin } from "./plugin.ts";

/** Where a scroller is scrolled to: its top and its left. */
export type Position = readonly [top: number, left: number];

/** The storage the positions are kept in: the tab's session storage, or none where reading it throws. */
export type EntryStorage = Pick<Storage, "getItem" | "setItem">;

/** The session storage record of the main area's positions: an entry's id to its `[top, left]`, the latest last. */
const RECORD = chromePlugin.id("scroll");

/** The most entries a record keeps: twice the 50 entries a browser keeps of a tab's history. */
const KEPT = 100;

/**
 * What a history entry keeps, by the entry's Navigation API `id`, in the session storage record `name`; `read` takes an
 * entry's stored value back, or none where it is broken.
 */
export class EntryRecord<V> {
	readonly #storage: EntryStorage | undefined;
	readonly #name: string;
	readonly #read: (value: unknown) => V | undefined;
	/** The values storage did not take (refused, or full), this frame's only. */
	readonly #pageOnly = new Map<string, V>();

	constructor(storage: EntryStorage | undefined, name: string, read: (value: unknown) => V | undefined) {
		this.#storage = storage;
		this.#name = name;
		this.#read = read;
	}

	/** Entry `id`'s value, where one was kept. */
	get(id: string): V | undefined {
		return this.#pageOnly.get(id) ?? this.#stored()?.get(id);
	}

	/** Keeps `value` as entry `id`'s, the latest; the record drops its oldest beyond `KEPT`, and so do the frame's. */
	set(id: string, value: V): void {
		this.#keep(this.#stored() ?? new Map<string, V>(), id, value);
	}

	/** Moves entry `from`'s value, where one is kept, to entry `to`, which a replace put in its place: one write. */
	move(from: string, to: string): void {
		const record = this.#stored() ?? new Map<string, V>();
		const value = this.#pageOnly.get(from) ?? record.get(from);
		if (value === undefined) return;
		this.#pageOnly.delete(from);
		record.delete(from);
		this.#keep(record, to, value);
	}

	/** Keeps `value` as entry `id`'s, the latest, in `record` as stored, or else the frame's own. */
	#keep(record: Map<string, V>, id: string, value: V): void {
		latest(record, id, value);
		if (this.#written(record)) this.#pageOnly.delete(id);
		else latest(this.#pageOnly, id, value);
	}

	/** Writes `record` whole: whether storage took it (not where it is full or refuses). */
	#written(record: ReadonlyMap<string, V>): boolean {
		if (this.#storage === undefined) return false;
		try {
			this.#storage.setItem(this.#name, JSON.stringify(Object.fromEntries(record)));
			return true;
		} catch {
			return false;
		}
	}

	/** The record as stored, oldest first (`undefined`: none, refused, or no JSON object). */
	#stored(): Map<string, V> | undefined {
		try {
			const text = this.#storage?.getItem(this.#name);
			// Storage holds whatever any page code wrote: a trust boundary.
			const record: unknown = text === null || text === undefined ? undefined : JSON.parse(text);
			if (typeof record !== "object" || record === null) return undefined;
			const values = new Map<string, V>();
			for (const [id, stored] of Object.entries(record)) {
				const value = this.#read(stored);
				if (value !== undefined) values.set(id, value);
			}
			return values;
		} catch {
			return undefined;
		}
	}
}

/** The main area's positions of the tab's history entries. */
export class EntryPositions extends EntryRecord<Position> {
	constructor(storage: EntryStorage | undefined) {
		super(storage, RECORD, readPosition);
	}
}

/** A stored position: two finite numbers (none for anything else). */
function readPosition(value: unknown): Position | undefined {
	return Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1])
		? [value[0], value[1]]
		: undefined;
}

/** The tab's session storage, or none where the page may not use it (reading `sessionStorage` throws then). */
export function tabStorage(): EntryStorage | undefined {
	try {
		return sessionStorage;
	} catch {
		return undefined;
	}
}

/** Puts `value` as `id`'s into `values`, the latest, and drops the oldest beyond `KEPT`. */
function latest<V>(values: Map<string, V>, id: string, value: V): void {
	values.delete(id);
	values.set(id, value);
	for (const old of values.keys()) {
		if (values.size <= KEPT) break;
		values.delete(old);
	}
}
