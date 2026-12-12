// Each pane grid's arrangement, per person, device and host (target §21, "The pane grid"): one browser-storage record
// per grid, `pi.layout.grid:<person>:<key>` (`gridRecord`) = `{ lastUse, grid }` (`grid`: the host's
// JSON, read back through the host's own `parse`, a trust boundary), with no shared index, so two browser tabs writing
// different grids never clobber each other (on one grid the last write wins). Bounded without a cap: on a quota failure
// this person's records are evicted least recently used first, one at a time, the write retried; if it never fits, the
// evicted ones are written back and this grid stays in page state for the page's life, as it does when storage is
// refused. Records are scanned only on a quota failure. The store lives as long as the layout plugin's page facet
// (`GridStores`, no module state); `useStoredGrid` is a host's hold on one record.

import type { JsonValue, PersonId } from "@earendil-works/p4/v1";
import { useMe, useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { layoutPlugin } from "./plugin.ts";

/** A grid's arrangement as a host keeps it: its value, its change, and its record's drop (its target is denied). */
export type StoredGrid<G> = readonly [grid: G, set: (grid: G) => void, drop: () => void];

/** The part of the browser's `Storage` the store uses (a test hands it a fake). */
export type GridStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** One record as stored. */
type GridRecord = { readonly lastUse: number; readonly grid: JsonValue };

/** The layout plugin's name for its records in browser storage (`gridRecord`). */
const GRID = layoutPlugin.id("grid");

/** The grids of one page: written through to storage where it takes them, else kept here for the page's life. */
export class GridStore {
	readonly #storage: GridStorage | undefined;
	readonly #now: () => number;
	/** The records storage didn't take (full, or refused): the page's own. */
	readonly #pageOnly = new Map<string, GridRecord>();

	constructor(storage: GridStorage | undefined, now: () => number) {
		this.#storage = storage;
		this.#now = now;
	}

	/** `person`'s grid `key`, its use recorded; `undefined` when none is stored. */
	read(person: PersonId, key: string): JsonValue | undefined {
		const grid = this.peek(person, key);
		if (grid !== undefined) this.write(person, key, grid);
		return grid;
	}

	/** `person`'s grid `key` without recording its use (a render reads it so); `undefined` when none is stored. */
	peek(person: PersonId, key: string): JsonValue | undefined {
		const name = gridRecord(person, key);
		return (this.#pageOnly.get(name) ?? this.#stored(name))?.grid;
	}

	/** Writes `person`'s grid `key`, now its latest use (see the file's head for a full storage). */
	write(person: PersonId, key: string, grid: JsonValue): void {
		const name = gridRecord(person, key);
		const text = JSON.stringify({ lastUse: this.#now(), grid } satisfies GridRecord);
		if (this.#storage !== undefined && this.#fits(person, name, text)) this.#pageOnly.delete(name);
		else this.#pageOnly.set(name, { lastUse: this.#now(), grid });
	}

	/** Drops `person`'s grid `key` (its target was denied when met: gone, no longer the person's). */
	drop(person: PersonId, key: string): void {
		const name = gridRecord(person, key);
		this.#pageOnly.delete(name);
		try {
			this.#storage?.removeItem(name);
		} catch {
			// Storage refused: the record was page state only.
		}
	}

	/**
	 * Writes `text` as `name`; on a quota failure evicts `person`'s other records least recently used first, one at a
	 * time, retrying, and writes the evicted back when it never fits. Whether storage took it.
	 */
	#fits(person: PersonId, name: string, text: string): boolean {
		const storage = this.#storage!;
		const first = tryWrite(storage, name, text);
		if (first !== "full") return first === "written";
		const evicted: (readonly [string, string])[] = [];
		for (const victim of this.#leastRecent(person, name)) {
			const old = storage.getItem(victim);
			if (old === null) continue;
			storage.removeItem(victim);
			evicted.push([victim, old]);
			if (tryWrite(storage, name, text) === "written") return true;
		}
		for (const [victim, old] of evicted) tryWrite(storage, victim, old);
		return false;
	}

	/** `person`'s stored records but `except`, least recently used first (a scan: only on a quota failure). */
	#leastRecent(person: PersonId, except: string): readonly string[] {
		const storage = this.#storage!;
		const prefix = `${GRID}:${person}:`;
		const found: { readonly name: string; readonly lastUse: number }[] = [];
		for (let index = 0; index < storage.length; index++) {
			const name = storage.key(index);
			if (name === null || name === except || !name.startsWith(prefix)) continue;
			found.push({ name, lastUse: this.#stored(name)?.lastUse ?? 0 });
		}
		return found.sort((a, b) => a.lastUse - b.lastUse).map(({ name }) => name);
	}

	/** Record `name` as stored (`undefined`: none, unreadable, or storage refused). */
	#stored(name: string): GridRecord | undefined {
		try {
			const text = this.#storage?.getItem(name);
			// Storage holds whatever any page code wrote: a trust boundary.
			const record: unknown = text === null || text === undefined ? undefined : JSON.parse(text);
			if (typeof record !== "object" || record === null) return undefined;
			const { lastUse, grid } = record as Record<string, unknown>;
			return typeof lastUse === "number" && grid !== undefined ? { lastUse, grid: grid as JsonValue } : undefined;
		} catch {
			return undefined;
		}
	}
}

/**
 * The storage name of `person`'s grid `key`: the layout plugin's name for its records (browser storage is every
 * plugin's), then `:` (no name holds one, so no other plugin's name makes a record's), the person and the host's key. A
 * person's id (a UUID) holds no `:`, so the key, last, may hold any.
 */
export function gridRecord(person: PersonId, key: string): string {
	return `${GRID}:${person}:${key}`;
}

/** Writes `text` as `name`: written, full (a quota failure), or refused (storage unavailable). */
function tryWrite(storage: GridStorage, name: string, text: string): "written" | "full" | "refused" {
	try {
		storage.setItem(name, text);
		return "written";
	} catch (error) {
		// The browser's DOMException for a full storage (its name, as every engine sets it).
		return error instanceof DOMException && error.name === "QuotaExceededError" ? "full" : "refused";
	}
}

/** The page's grid store: the layout plugin's web facet makes one for the page's life. */
export const GridStores = layoutPlugin.registry<GridStore, GridStore | undefined>("grids", { version: 1 });

/**
 * A host's grid `key` for the signed-in person on this device: its stored value read back through `parse` (a trust
 * boundary: storage holds whatever any version of the host wrote), `initial` when none is (or before the person and
 * the store are known: a change then is dropped, as it would hide the record), its change written through, and its
 * drop. The record is read in the render that first meets its key (storage answers at once), so a host never sees
 * `initial` in place of a stored grid and never writes over one; its use is recorded after that render. What this host
 * wrote counts for that meeting only: met again (after another key), the record is read again, also when another
 * browser tab wrote it meanwhile.
 */
export function useStoredGrid<G>(
	key: string,
	options: { readonly parse: (value: unknown) => G | undefined; readonly initial: G },
): StoredGrid<G> {
	const store = useRegistry(GridStores);
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	// The record is read once per store, person and key: a host's inline `parse` and `initial` don't read it again.
	const latest = useRef(options);
	latest.current = options;
	// One meeting of the record: a new object each time the store, the person or the key changes.
	const meeting = useMemo(() => {
		if (store === undefined || person === undefined) return undefined;
		const value = store.peek(person, key);
		return { stored: value === undefined ? undefined : latest.current.parse(value) };
	}, [store, person, key]);
	const [written, setWritten] = useState<{ readonly meeting: object; readonly grid: G } | undefined>(undefined);
	useEffect(() => {
		if (store !== undefined && person !== undefined) store.read(person, key);
	}, [store, person, key]);
	const set = useCallback(
		(grid: G) => {
			// Before the store and the person are known the record is unread: a write then would hide it.
			if (store === undefined || person === undefined || meeting === undefined) return;
			setWritten({ meeting, grid });
			// A host's grid is plain data, which its `parse` reads back from storage.
			store.write(person, key, grid as JsonValue);
		},
		[store, person, key, meeting],
	);
	const drop = useCallback(() => {
		if (store !== undefined && person !== undefined) store.drop(person, key);
	}, [store, person, key]);
	const shown =
		written !== undefined && written.meeting === meeting ? written.grid : (meeting?.stored ?? options.initial);
	// One tuple while its members stay (each stable on its own).
	return useMemo(() => [shown, set, drop] as const, [shown, set, drop]);
}
