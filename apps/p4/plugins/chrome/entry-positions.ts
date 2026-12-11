// The main area's scroll positions per history entry (`entry-scroll.ts`), kept in the tab's session storage so a reload
// or an apply of the chrome finds them. One record for the tab, read and written whole at each step: the frames of one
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

/** The session storage record of the positions: an entry's id to its `[top, left]`, the latest last. */
const RECORD = chromePlugin.id("scroll");

/** The most positions the record keeps: twice the 50 entries a browser keeps of a tab's history. */
const KEPT = 100;

/** The positions of the tab's history entries, by the entry's Navigation API `id`. */
export class EntryPositions {
	readonly #storage: EntryStorage | undefined;
	/** The positions storage did not take (refused, or full), this frame's only. */
	readonly #pageOnly = new Map<string, Position>();

	constructor(storage: EntryStorage | undefined) {
		this.#storage = storage;
	}

	/** Entry `id`'s position, where one was kept. */
	get(id: string): Position | undefined {
		return this.#pageOnly.get(id) ?? this.#stored()?.get(id);
	}

	/** Keeps `position` as entry `id`'s, the latest; the record drops its oldest beyond `KEPT`, and so do the frame's. */
	set(id: string, position: Position): void {
		this.#keep(this.#stored() ?? new Map<string, Position>(), id, position);
	}

	/** Moves entry `from`'s position, where one is kept, to entry `to`, which a replace put in its place: one write. */
	move(from: string, to: string): void {
		const record = this.#stored() ?? new Map<string, Position>();
		const position = this.#pageOnly.get(from) ?? record.get(from);
		if (position === undefined) return;
		this.#pageOnly.delete(from);
		record.delete(from);
		this.#keep(record, to, position);
	}

	/** Keeps `position` as entry `id`'s, the latest, in `record` as stored, or else the frame's own. */
	#keep(record: Map<string, Position>, id: string, position: Position): void {
		latest(record, id, position);
		if (this.#written(record)) this.#pageOnly.delete(id);
		else latest(this.#pageOnly, id, position);
	}

	/** Writes `record` whole: whether storage took it (not where it is full or refuses). */
	#written(record: ReadonlyMap<string, Position>): boolean {
		if (this.#storage === undefined) return false;
		try {
			this.#storage.setItem(RECORD, JSON.stringify(Object.fromEntries(record)));
			return true;
		} catch {
			return false;
		}
	}

	/** The record as stored, oldest first (`undefined`: none, refused, or no JSON object). */
	#stored(): Map<string, Position> | undefined {
		try {
			const text = this.#storage?.getItem(RECORD);
			// Storage holds whatever any page code wrote: a trust boundary.
			const record: unknown = text === null || text === undefined ? undefined : JSON.parse(text);
			if (typeof record !== "object" || record === null) return undefined;
			const positions = new Map<string, Position>();
			for (const [id, value] of Object.entries(record))
				if (Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1]))
					positions.set(id, [value[0], value[1]]);
			return positions;
		} catch {
			return undefined;
		}
	}
}

/** The tab's session storage, or none where the page may not use it (reading `sessionStorage` throws then). */
export function tabStorage(): EntryStorage | undefined {
	try {
		return sessionStorage;
	} catch {
		return undefined;
	}
}

/** Puts `position` as `id`'s into `positions`, the latest, and drops the oldest beyond `KEPT`. */
function latest(positions: Map<string, Position>, id: string, position: Position): void {
	positions.delete(id);
	positions.set(id, position);
	for (const old of positions.keys()) {
		if (positions.size <= KEPT) break;
		positions.delete(old);
	}
}
