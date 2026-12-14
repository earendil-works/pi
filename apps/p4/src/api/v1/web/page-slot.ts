// State that outlives a component (target §18, page slots): a slot is declared once by its plugin
// (`<plugin>Web.pageSlot(short, { initial, stored? })`, named `<plugin>.<short>`), typed by its value, which is data
// only (`SlotValue`: no functions or class instances, so a plugin reload never keeps old code: what acts on a slot is
// a plain module function of the new code). Its value per part (a session, a thing; none: the one value) is kept by
// the base per page host (base code, which a plugin reload never replaces), so a component remounted by a plugin
// reload finds it, for the page's life. `usePageSlot` is `useState`'s pair over it; `slotOf` the same outside React (an
// action, a module function).
//
// A part's live value is bound to its slot's name and stored version (a slot without `stored`: no version). A plugin
// reload declaring the name again at the same version (or again without `stored`) finds the value; one declaring
// another version retires the name's values: their handles of the old code set and remove nothing any more, so a
// pending write of the old code never publishes the old shape again, and each part starts over from its record read
// with the new declaration (else `initial`). Retired means for good: the old declaration met again (old code rendering
// once more) gets parts that read `initial` and write nothing, so it can't take the name back. A slot without
// `stored` that changes its shape takes a new name.
//
// A slot with `stored` (JSON values only, `StoredSlotValue`: `null` says absence, as a record can't hold `undefined`)
// is also kept in browser storage per person and device: one record per part,
// `pi.page-slot:<person>:<slot>:<part>` = `{ version, lastUse, value, evict? }`, read back through the slot's schema or
// its `parse` (a trust boundary: storage holds whatever any page wrote; another version, or a value refused, starts at
// `initial`) once per page, the first time the part is met with the person known, unless the page set or removed the
// part already (then its value is written through, or its record removed, instead); written through at every set,
// which answers whether storage kept it; a part's `remove` (a host meeting its target denied) takes it back to
// `initial` and removes its record. Bounded without a cap: on a quota failure the person's records are evicted one at a
// time, the write retried: least recently used first, those of slots stored with `evict: "last"` (the person's own
// words: a draft) only once no other is left, least recently used first among them; the record says which it is, so a
// page that never declared the slot evicts it right too. If the value never fits, the evicted ones are written back
// and the value stays in page state alone, as it does when storage is refused. Records are scanned only on a quota
// failure. The person is the page's `Me`, held once per page host. Browser only, exported from `/v1/web`.

import { useHost } from "@earendil-works/chord/react";
import { useMemo, useSyncExternalStore } from "react";
import { Me, type MeValue } from "../../../things/me.ts";
import {
	BACKGROUND_CONTEXT,
	checkValue,
	type Host,
	type PersonId,
	type Principal,
	type Schema,
	withAbortSignal,
} from "../index.ts";
import { type HoldingHost, heldStoreOf, paramsKey } from "./held-store.ts";

/** What a page slot holds: data only, so a reload never keeps a function of old code. */
export type SlotValue =
	| string
	| number
	| boolean
	| null
	| undefined
	| readonly SlotValue[]
	| { readonly [key: string]: SlotValue };

/** What a stored page slot holds: JSON, so what is read back is what was set (`null` says absence). */
export type StoredSlotValue =
	| string
	| number
	| boolean
	| null
	| readonly StoredSlotValue[]
	| { readonly [key: string]: StoredSlotValue };

/**
 * How a slot is kept in browser storage: its record's version, what reads a record's value back (the slot's schema, or
 * a `parse` of its own: a recursive shape a schema doesn't say; `undefined`: refused), and `evict: "last"` for records
 * a full storage gives up only once no other of the person's is left (the person's own words: a draft).
 */
export type SlotStorage<T> =
	| {
			readonly version: number;
			readonly schema: Schema<T>;
			readonly parse?: undefined;
			readonly evict?: "last";
	  }
	| {
			readonly version: number;
			readonly parse: (value: unknown) => T | undefined;
			readonly schema?: undefined;
			readonly evict?: "last";
	  };

/** A page slot (see the file's head): its name, its first value, and how it is stored, if it is. */
export type PageSlot<T extends SlotValue> = {
	readonly name: string;
	readonly initial: T;
	readonly stored: SlotStorage<T> | undefined;
};

/**
 * What `pageSlot` takes: the first value, and `stored` to keep it in browser storage too (a `StoredSlotValue` only: the
 * web plugin maker's `pageSlot` says so by type).
 */
export type PageSlotOptions<T extends SlotValue> = { readonly initial: T; readonly stored?: SlotStorage<T> };

/**
 * A slot's value at one part, outside React: read it, set it (a value or a change of it; answers whether browser
 * storage kept it: `false` when the slot is stored and the value lives in page state alone, storage refused or full),
 * follow it, and remove it (back to `initial`, its stored record removed).
 */
export type SlotHandle<T> = {
	readonly read: () => T;
	readonly set: (next: T | ((before: T) => T)) => boolean;
	readonly subscribe: (changed: () => void) => () => void;
	readonly remove: () => void;
};

/** The slot named `name` (the web plugin maker's `pageSlot` names it `<plugin>.<short>`). */
export function definePageSlot<T extends SlotValue>(name: string, options: PageSlotOptions<T>): PageSlot<T> {
	return { name, initial: options.initial, stored: options.stored };
}

/**
 * `slot`'s value at `part` (none: the slot's one value) and its setter, as `useState`'s: kept for the page's life (and
 * in browser storage with `stored`). The pair is the same while the value is; the setter one function per slot and part.
 */
export function usePageSlot<T extends SlotValue>(
	slot: PageSlot<T>,
	part = "",
): readonly [T, (next: T | ((before: T) => T)) => void] {
	const handle = slotOf(useHost(), slot, part);
	const value = useSyncExternalStore(handle.subscribe, handle.read, handle.read);
	return useMemo(() => [value, handle.set] as const, [value, handle.set]);
}

/** `slot`'s value at `part` on `host`, outside React (see `SlotHandle`): one handle per host, slot and part. */
export function slotOf<T extends SlotValue, P extends Principal>(
	host: Host<P>,
	slot: PageSlot<T>,
	part = "",
): SlotHandle<T> {
	return slotsOf(host).handle(slot, part);
}

/** The slots of one page host, made at their first use, gone with the host. */
const pages = new WeakMap<Host<Principal>, Slots>();

/** `host`'s slots. */
function slotsOf<P extends Principal>(host: Host<P>): Slots {
	// A host of any principal: the slots use it to hold `Me` alone.
	const any = host as unknown as Host<Principal>;
	let slots = pages.get(any);
	if (slots === undefined) {
		slots = new Slots(any, browserStorage(), Date.now);
		pages.set(any, slots);
	}
	return slots;
}

/** The part of the browser's `Storage` the slots use (a test hands it a fake). */
export type SlotStorageArea = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** One record as stored (`evict` only when `"last"`). */
type SlotRecord = {
	readonly version: number;
	readonly lastUse: number;
	readonly value: unknown;
	readonly evict?: "last";
};

/** The prefix of every slot's record: the base's name for them (browser storage is every plugin's). */
const RECORD = "pi.page-slot";

/** `Me`'s params: none. */
const NO_PARAMS = {} as const;

/** A slot name's live values: the stored version they were made for (none: not stored), each part's. */
type Named = { readonly version: number | undefined; readonly parts: Map<string, Part<unknown>> };

/** One page host's slots: each part's handle, and the stored ones' records. */
export class Slots {
	readonly #host: HoldingHost;
	readonly #storage: SlotStorageArea | undefined;
	readonly #now: () => number;
	/** Each slot name's live values: a plugin reload's new declaration of the same version finds them. */
	readonly #names = new Map<string, Named>();
	/** Every declaration met: one met again whose version is no longer its name's is old code's. */
	readonly #met = new WeakSet<PageSlot<SlotValue>>();
	/** Each declaration's handles by part: its setter writes through as that declaration says. */
	readonly #handles = new WeakMap<PageSlot<SlotValue>, Map<string, SlotHandle<never>>>();
	/** The signed-in person, once known; `null` for a caller that is no person (nothing is stored then). */
	#person: PersonId | null | undefined;
	/** The stored parts met before the person was known, met once it is. */
	#waiting: (() => void)[] | undefined;

	constructor(host: HoldingHost, storage: SlotStorageArea | undefined, now: () => number) {
		this.#host = host;
		this.#storage = storage;
		this.#now = now;
	}

	/** The handle of `slot` at `part`. */
	handle<T extends SlotValue>(slot: PageSlot<T>, part: string): SlotHandle<T> {
		const declared = slot as PageSlot<SlotValue>;
		let byPart = this.#handles.get(declared);
		if (byPart === undefined) {
			byPart = new Map();
			this.#handles.set(declared, byPart);
		}
		const known = byPart.get(part);
		// A declaration's handles hold its own type.
		if (known !== undefined) return known as unknown as SlotHandle<T>;
		const kept = this.#value(slot, part);
		const { kept: state } = kept;
		const stored = slot.stored;
		const handle: SlotHandle<T> = {
			read: state.read,
			subscribe: state.subscribe,
			set: (next) => {
				// Retired by a declaration of another version: old code's write publishes nothing.
				if (kept.retired) return false;
				const value = typeof next === "function" ? next(state.read()) : next;
				kept.touched = "set";
				state.set(value);
				return stored === undefined || this.#write(slot.name, part, stored, value);
			},
			remove: () => {
				if (kept.retired) return;
				kept.touched = "removed";
				state.set(slot.initial);
				if (stored !== undefined) this.#remove(slot.name, part);
			},
		};
		byPart.set(part, handle as unknown as SlotHandle<never>);
		return handle;
	}

	/**
	 * The value of `slot` at `part`, made (and, stored, met) at its first use on this page; the name's values retired
	 * first when `slot` is a new declaration of another version, and a retired part for an old declaration met again.
	 */
	#value<T extends SlotValue>(slot: PageSlot<T>, part: string): Part<T> {
		const declared = slot as PageSlot<SlotValue>;
		const version = slot.stored?.version;
		let named = this.#names.get(slot.name);
		if (named !== undefined && named.version !== version) {
			// Old code's declaration, met again after a new version took the name: its parts write nothing.
			if (this.#met.has(declared)) return { kept: keptValue(slot.initial), touched: "no", retired: true };
			for (const each of named.parts.values()) each.retired = true;
			named = undefined;
		}
		this.#met.add(declared);
		if (named === undefined) {
			named = { version, parts: new Map() };
			this.#names.set(slot.name, named);
		}
		const known = named.parts.get(part);
		// A slot's name and version are its declaration's: whoever names them names its type.
		if (known !== undefined) return known as Part<T>;
		const made: Part<T> = { kept: keptValue(slot.initial), touched: "no", retired: false };
		named.parts.set(part, made as Part<unknown>);
		if (slot.stored !== undefined) this.#meet(slot.name, part, slot.stored, made);
		return made;
	}

	/**
	 * Meets a stored part once the person is known: its record read back into page state while the page hasn't set or
	 * removed the part; else the page's value written through, or its record removed. A part retired meanwhile is left.
	 */
	#meet<T>(name: string, part: string, stored: SlotStorage<T>, made: Part<T>): void {
		const met = () => {
			const person = this.#person;
			if (person === null || person === undefined || made.retired) return;
			switch (made.touched) {
				case "set":
					this.#write(name, part, stored, made.kept.read());
					return;
				case "removed":
					this.#remove(name, part);
					return;
				case "no":
					break;
			}
			const record = this.#stored(recordName(person, name, part));
			if (record === undefined || record.version !== stored.version) return;
			// A value refused (another version's shape written under this one, any page's write) starts at `initial`.
			const value = parsedBy(stored, record.value);
			if (value === undefined) return;
			made.kept.set(value);
			this.#write(name, part, stored, value);
		};
		// The first stored part follows the page's `Me`; who it is may be known at once (`Me` live already).
		if (this.#person === undefined && this.#waiting === undefined) {
			this.#waiting = [];
			this.#followPerson();
		}
		if (this.#person !== undefined) {
			met();
			return;
		}
		this.#waiting?.push(met);
	}
	/** Follows the page's `Me` (held for the page's life, shared with every other holder) until a value tells who. */
	#followPerson(): void {
		const taken = heldStoreOf(this.#host).take(Me, NO_PARAMS, paramsKey(NO_PARAMS));
		if (taken.kind === "refused") {
			this.#known(null);
			return;
		}
		const me = taken.ref.me;
		// The watch ends once the person is known: a later change of `Me` changes nothing here.
		const done = new AbortController();
		const told = () => {
			let value: MeValue;
			try {
				value = me.value;
			} catch {
				return;
			}
			this.#known(value.kind === "person" ? value.person : null);
			done.abort();
		};
		// `Me` live already (the page holds it from its start): known now, so a part met in this render reads its
		// record in this render, never `initial` first. A `Me` with no value yet, failed too, is waited for: the watch
		// opens once it has one (Chord's `watch` waits through a failure before the first value).
		told();
		void me
			.watch(withAbortSignal(done.signal, BACKGROUND_CONTEXT))
			.then((watch) => {
				told();
				watch.start(async () => told());
			})
			// Known before the watch began, or the page's host closed: nothing to follow.
			.catch(() => {});
	}

	/** The person is known (`null`: no person): the parts waiting for it are met. */
	#known(person: PersonId | null): void {
		if (this.#person !== undefined) return;
		this.#person = person;
		const waiting = this.#waiting ?? [];
		this.#waiting = undefined;
		for (const met of waiting) met();
	}

	/** Removes `name`'s record at `part`, once the person is known. */
	#remove(name: string, part: string): void {
		const person = this.#person;
		if (person === null || person === undefined) return;
		try {
			this.#storage?.removeItem(recordName(person, name, part));
		} catch {
			// Storage refused: the record was page state only.
		}
	}

	/**
	 * Writes `value` as `name`'s record at `part`, its latest use (see the file's head); answers whether storage kept it.
	 * Before the person is known it is written once they are (`#meet`): kept, as far as anyone can tell yet.
	 */
	#write<T>(name: string, part: string, stored: SlotStorage<T>, value: T): boolean {
		const person = this.#person;
		if (person === undefined) return true;
		if (person === null || this.#storage === undefined) return false;
		const record: SlotRecord = { version: stored.version, lastUse: this.#now(), value };
		const text = JSON.stringify(stored.evict === undefined ? record : { ...record, evict: stored.evict });
		return this.#fits(person, recordName(person, name, part), text);
	}

	/**
	 * Writes `text` as `record`; on a quota failure evicts `person`'s other records one at a time (`#evictionOrder`),
	 * retrying, and writes the evicted back when it never fits. Answers whether it was written.
	 */
	#fits(person: PersonId, record: string, text: string): boolean {
		const storage = this.#storage!;
		const first = tryWrite(storage, record, text);
		if (first !== "full") return first === "written";
		const evicted: (readonly [string, string])[] = [];
		for (const victim of this.#evictionOrder(person, record)) {
			const old = storage.getItem(victim);
			if (old === null) continue;
			storage.removeItem(victim);
			evicted.push([victim, old]);
			if (tryWrite(storage, record, text) === "written") return true;
		}
		for (const [victim, old] of evicted) tryWrite(storage, victim, old);
		return false;
	}

	/**
	 * `person`'s stored records but `except`, in the order a full storage evicts them: least recently used first, those
	 * stored with `evict: "last"` after every other (a scan: only on a quota failure).
	 */
	#evictionOrder(person: PersonId, except: string): readonly string[] {
		const storage = this.#storage!;
		const prefix = `${RECORD}:${person}:`;
		const found: { readonly name: string; readonly last: boolean; readonly lastUse: number }[] = [];
		for (let index = 0; index < storage.length; index++) {
			const name = storage.key(index);
			if (name === null || name === except || !name.startsWith(prefix)) continue;
			const record = this.#stored(name);
			found.push({ name, last: record?.evict === "last", lastUse: record?.lastUse ?? 0 });
		}
		return found.sort((a, b) => Number(a.last) - Number(b.last) || a.lastUse - b.lastUse).map(({ name }) => name);
	}

	/** Record `name` as stored (`undefined`: none, unreadable, or storage refused). */
	#stored(name: string): SlotRecord | undefined {
		try {
			const text = this.#storage?.getItem(name);
			// Storage holds whatever any page code wrote: a trust boundary.
			const record: unknown = text === null || text === undefined ? undefined : JSON.parse(text);
			if (typeof record !== "object" || record === null) return undefined;
			const { version, lastUse, value, evict } = record as Record<string, unknown>;
			if (typeof version !== "number" || typeof lastUse !== "number") return undefined;
			return evict === "last" ? { version, lastUse, value, evict } : { version, lastUse, value };
		} catch {
			return undefined;
		}
	}
}

/**
 * A slot's part: its kept value, whether the page set or removed it (what meeting its record does then), and whether a
 * declaration of another version retired it (its handles write nothing).
 */
type Part<T> = { readonly kept: Kept<T>; touched: "no" | "set" | "removed"; retired: boolean };

/** `value` read back through `stored`'s `parse`, else its schema; `undefined`: refused. */
function parsedBy<T>(stored: SlotStorage<T>, value: unknown): T | undefined {
	if (stored.parse !== undefined) return stored.parse(value);
	// Checked against the slot's own schema just now.
	return checkValue(stored.schema, value) === undefined ? (value as T) : undefined;
}

/** A value kept with its subscribers: what a slot's part holds. */
type Kept<T> = {
	readonly read: () => T;
	readonly set: (value: T) => void;
	readonly subscribe: (changed: () => void) => () => void;
};

/** A kept value starting at `initial`: a set of another value (by identity) tells every subscriber. */
function keptValue<T>(initial: T): Kept<T> {
	let value = initial;
	const subscribers = new Set<() => void>();
	return {
		read: () => value,
		set: (next) => {
			if (next === value) return;
			value = next;
			for (const changed of subscribers) changed();
		},
		subscribe: (changed) => {
			subscribers.add(changed);
			return () => {
				subscribers.delete(changed);
			};
		},
	};
}

/**
 * The storage name of `person`'s record of slot `name` at `part`: the base's prefix, the person (a UUID: no `:`), the
 * slot's name (no name holds `:`), then the part, last, which may hold any.
 */
function recordName(person: PersonId, name: string, part: string): string {
	return `${RECORD}:${person}:${name}:${part}`;
}

/** Writes `text` as `name`: written, full (a quota failure), or refused (storage unavailable). */
function tryWrite(storage: SlotStorageArea, name: string, text: string): "written" | "full" | "refused" {
	try {
		storage.setItem(name, text);
		return "written";
	} catch (error) {
		// The browser's DOMException for a full storage (its name, as every engine sets it).
		return error instanceof DOMException && error.name === "QuotaExceededError" ? "full" : "refused";
	}
}

/** The page's browser storage, `undefined` where the browser refuses it (a sandboxed frame, a private mode). */
function browserStorage(): SlotStorageArea | undefined {
	try {
		return window.localStorage;
	} catch {
		return undefined;
	}
}
