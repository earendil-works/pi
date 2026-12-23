// Page slots (target §18): state outliving a component, kept per part by the base per page host for the page's life.
// Values are data only, so a plugin reload never keeps old code; the base is never replaced by a plugin reload, so a
// component the reload remounts finds its value.
//
// A part's value is bound to its slot's name and stored version. A newer declaration at another version retires the
// values and every older declaration for good (also after a rollback): their handles set and remove nothing, so a
// pending write of old code never publishes the old shape again. An older declaration can't take the name back. A slot
// without `stored` that changes its shape takes a new name.
//
// A `stored` slot is also kept in browser storage, one record per person, slot and part. A record is read through the
// slot's schema or `parse` (a trust boundary: storage holds whatever any page wrote; another version or a refused value
// starts at `initial`). A set writes through before the readers are told, so a reader's later write is what stays.
// Bounded without a cap: on a quota failure the person's records are evicted least recently used first,
// `evict: "last"` ones (the person's own words: a draft) only once no other is left; the record says which, so a page
// that never declared the slot evicts it right too. If the value never fits, the evicted are written back and it stays
// in page state alone. Records are scanned only on a quota failure. The person (`Me`) answers after the first paint:
// a part met before then reads its record once it does. What waits for the person is the names' live parts (data: a
// part's value, whether the page set or removed it, the eviction its last set asked), so the last live version's
// queued values stay and are written once the person is known, even with its plugin removed meanwhile. What goes is a
// declaration's `parse` (a part's record is read through the declaration whose handle reads it next) and the parts of
// a version a newer stored version replaced. Once the person is known every waiting part is ready (its remove done,
// then its set written, else its record left to read, in use for those writes' evictions) before any reader is told.
// A record still to be read that any write evicts is kept on its part for that read (and stays evicted).
// Browser only, exported from `/v1/web`.

import { useHost } from "@earendil-works/chord/react";
import { useCallback, useMemo, useSyncExternalStore } from "react";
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
import { heldStoreOf, paramsKey } from "./held-store.ts";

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
export type SlotStorage<T extends StoredSlotValue> =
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

/** `SlotStorage<T>` where `T` as a whole is JSON, else nothing: a slot of `string | undefined` can't be stored. */
type StorageOf<T extends SlotValue> = [T] extends [StoredSlotValue] ? SlotStorage<T> : never;

/** The mark only `definePageSlot` gives a page slot: a type, no value at run time (see `PageSlot`). */
declare const DECLARED: unique symbol;

/**
 * A page slot (see the file's head): its name, its first value, and how it is stored, if it is. Invariant in `T`: a
 * stored slot of `string` is no slot of `string | undefined` (its handles write `T`, its records hold JSON only).
 * Made by `definePageSlot` alone (the type's mark), so every slot has its place in the order declarations were made.
 */
export type PageSlot<in out T extends SlotValue> = {
	readonly name: string;
	readonly initial: T;
	readonly stored: StorageOf<T> | undefined;
	readonly [DECLARED]: true;
};

/**
 * What `pageSlot` takes: the first value, and `stored` to keep it in browser storage too (only for a `T` that is a
 * `StoredSlotValue` as a whole). Invariant in `T`, as `PageSlot` is: options storing a `string` are no options of a
 * `string | undefined`.
 */
export type PageSlotOptions<in out T extends SlotValue> = { readonly initial: T; readonly stored?: StorageOf<T> };

/** A slot's value at one part, outside React: read, set, follow and remove it. */
export type SlotHandle<T> = {
	/**
	 * Whether a read can take the stored record into account (always true for a plain slot). `subscribe` tells when
	 * this changes. Wait for it before an effect sets a stored slot: even an updater returning `initial` would win
	 * over the record. A person's deliberate choice needn't wait.
	 */
	readonly ready: () => boolean;
	readonly read: () => T;
	/**
	 * Sets a value or a change of it; answers whether browser storage kept it: `false` when the slot is stored and the
	 * value lives in page state alone (storage refused, full or absent). Before the page knows its person, `true` means
	 * queued, not saved, with no later answer: a caller that must know waits for `ready`.
	 */
	readonly set: (next: T | ((before: T) => T)) => boolean;
	readonly subscribe: (changed: () => void) => () => void;
	/** Back to `initial`, its stored record removed. */
	readonly remove: () => void;
};

/** Each declaration's place in the order declarations were made, by declaration (see the file's head). */
const order = new WeakMap<PageSlot<SlotValue>, number>();

/** How many declarations were made: the next one's place. */
let declarations = 0;

/** The slot named `name` (the web plugin maker's `pageSlot` names it `<plugin>.<short>`). */
export function definePageSlot<T extends SlotValue>(name: string, options: PageSlotOptions<T>): PageSlot<T> {
	// The mark is the type's alone: `definePageSlot` is what gives it.
	const slot = { name, initial: options.initial, stored: options.stored } as PageSlot<T>;
	order.set(erased(slot), ++declarations);
	return slot;
}

/**
 * `slot`'s value at `part` (none: the slot's one value) and its setter, as `useState`'s: kept for the page's life (and
 * in browser storage with `stored`). The pair is the same while the value is; the setter is one function per slot and
 * part.
 */
export function usePageSlot<T extends SlotValue>(
	slot: PageSlot<T>,
	part = "",
): readonly [T, (next: T | ((before: T) => T)) => void] {
	const handle = slotOf(useHost(), slot, part);
	const value = useSyncExternalStore(handle.subscribe, handle.read, handle.read);
	// `useState`'s setter answers nothing (an effect may return its call); `slotOf`'s answers whether storage kept it.
	const set = useCallback(
		(next: T | ((before: T) => T)) => {
			handle.set(next);
		},
		[handle],
	);
	return useMemo(() => [value, set] as const, [value, set]);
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

/** A slot name's live values. */
type Named = {
	/** The stored version they were made for (none: not stored). */
	readonly version: number | undefined;
	/**
	 * The place of the newest declaration of that version met; it only rises: a declaration of another version older
	 * than it is old code's.
	 */
	newest: number;
	/** The place below which every declaration is retired (set only when the version changes). */
	readonly retiredBelow: number;
	/** Each part's value. */
	readonly parts: Map<string, Part<SlotValue>>;
};

/** One page host's slots: each part's handle, and the stored ones' records. */
export class Slots<P extends Principal = Principal> {
	readonly #host: Host<P>;
	readonly #storage: SlotStorageArea | undefined;
	readonly #now: () => number;
	/** Each slot name's live values (see `Named`). */
	readonly #names = new Map<string, Named>();
	/** Each declaration's handles by part: its setter writes through as that declaration says. */
	readonly #handles = new WeakMap<PageSlot<SlotValue>, Map<string, SlotHandle<never>>>();
	/** The signed-in person, once known; `null` for a caller that is no person (nothing is stored then). */
	#person: PersonId | null | undefined;
	/** Whether the page's `Me` is followed (from the first stored part met, until the person is known). */
	#following = false;
	/** Whether `#known` is writing the sets queued before the person was known (the records opened count as used). */
	#flushing = false;

	constructor(host: Host<P>, storage: SlotStorageArea | undefined, now: () => number) {
		this.#host = host;
		this.#storage = storage;
		this.#now = now;
	}

	/** The handle of `slot` at `part`. */
	handle<T extends SlotValue>(slot: PageSlot<T>, part: string): SlotHandle<T> {
		const declared = erased(slot);
		let byPart = this.#handles.get(declared);
		if (byPart === undefined) {
			byPart = new Map();
			this.#handles.set(declared, byPart);
		}
		const known = byPart.get(part);
		// A declaration's handles hold its own type.
		if (known !== undefined) return known as unknown as SlotHandle<T>;
		const made = this.#value(declared, part);
		// A part holds its declaration's type: the declaration's name and version name it.
		const kept = made as unknown as Part<T>;
		const { kept: state } = kept;
		const stored = storageOf(declared);
		// Retired by a newer declaration of another version: old code reads its own first value. A record still unread
		// is read through this declaration, the one reading it now; its `parse` may retire the part (new code run).
		const read = (): T => {
			if (kept.retired) return slot.initial;
			if (kept.record.kind === "unread" && stored !== undefined) this.#readRecord(slot.name, part, stored, made);
			return kept.retired ? slot.initial : state.read();
		};
		const handle: SlotHandle<T> = {
			ready: () => kept.record.kind !== "waiting",
			read,
			subscribe: state.subscribe,
			set: (next) => {
				if (kept.retired) return false;
				const value = typeof next === "function" ? next(read()) : next;
				// The change may have run new code (a declaration of another version taking the name over).
				if (kept.retired) return false;
				kept.touched = "set";
				// A set waiting for the person is written as its last setter's declaration keeps it.
				kept.evict = stored?.evict;
				// The page's value replaces the record from now on (and one kept from an eviction).
				if (kept.record.kind === "unread") kept.record = MET;
				// Stored before the readers are told: a write one of them makes then is the one that stays.
				const saved = stored === undefined || this.#write(slot.name, part, stored, value);
				// Readers told of this change need no telling of the record met with the person.
				if (state.set(value)) kept.toldPending = false;
				return saved;
			},
			remove: () => {
				if (kept.retired) return;
				kept.touched = "removed";
				if (kept.record.kind === "unread") kept.record = MET;
				if (stored !== undefined) this.#remove(slot.name, part);
				if (state.set(slot.initial)) kept.toldPending = false;
			},
		};
		byPart.set(part, handle as unknown as SlotHandle<never>);
		return handle;
	}

	/**
	 * The value of `slot` at `part`, made (and, stored, met) at its first use on this page: the name's values retired
	 * first when `slot` is a newer declaration of another version; a retired part when `slot` itself is retired.
	 */
	#value(slot: PageSlot<SlotValue>, part: string): Part<SlotValue> {
		// Every declaration comes from `definePageSlot` (`PageSlot`'s mark), which gave it its place.
		const place = order.get(slot)!;
		const stored = storageOf(slot);
		const version = stored?.version;
		let named = this.#names.get(slot.name);
		if (named !== undefined && named.version !== version) {
			if (place < named.newest) return retiredPart(slot.initial);
			for (const each of named.parts.values()) each.retired = true;
			named = { version, newest: place, retiredBelow: place, parts: new Map() };
			this.#names.set(slot.name, named);
		}
		if (named === undefined) {
			named = { version, newest: place, retiredBelow: 0, parts: new Map() };
			this.#names.set(slot.name, named);
		}
		if (place < named.retiredBelow) return retiredPart(slot.initial);
		// A newer declaration of the same version (a reload that kept it): older ones of another version are old code's.
		if (place > named.newest) named.newest = place;
		const known = named.parts.get(part);
		if (known !== undefined) return known;
		const made: Part<SlotValue> = {
			kept: keptValue(slot.initial),
			touched: "no",
			retired: false,
			record: stored === undefined ? MET : this.#metRecord(),
			evict: stored?.evict,
			toldPending: false,
		};
		named.parts.set(part, made);
		return made;
	}

	/**
	 * How a stored part met now finds its record: waiting while the person is unknown (the page's `Me` followed from the
	 * first such part; who it is may be known at once, `Me` answered already), to read at its next read once they are,
	 * none for a caller that is no person.
	 */
	#metRecord(): PartRecord {
		if (this.#person === undefined && !this.#following) {
			this.#following = true;
			this.#followPerson();
		}
		if (this.#person === undefined) return WAITING;
		return this.#person === null ? MET : unread();
	}

	/**
	 * Reads `name`'s record at `part` into `made`'s page state through `stored` (its declaration's, the one reading the
	 * part now), once, telling no one: whoever reads the part reads it through this, so none saw what it replaces. A
	 * record a full storage evicted while it waited to be read is read as it was and stays evicted. A record of another
	 * version, or one `stored` refuses, leaves `initial`; so does a `parse` that retired the part or set or removed it
	 * itself (plugin code run here).
	 */
	#readRecord(name: string, part: string, stored: SlotStorage<StoredSlotValue>, made: Part<SlotValue>): void {
		const evicted = made.record.kind === "unread" ? made.record.evicted : undefined;
		made.record = MET;
		const person = this.#person;
		if (person === null || person === undefined) return;
		const record = evicted ?? this.#stored(recordName(person, name, part));
		if (record === undefined || record.version !== stored.version) return;
		// A value refused (another version's shape written under this one, any page's write) starts at `initial`.
		const value = parsedBy(stored, record.value);
		if (value === undefined || made.retired || made.touched !== "no") return;
		// Its use refreshed (`lastUse`, which eviction orders by): a write of the record it read, the same in a render
		// React replays; never of one evicted.
		if (evicted === undefined) this.#write(name, part, stored, value);
		made.kept.adopt(value);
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
		// `Me` answered already (another holder, the chrome's, had it): known now, so a part met in this render reads its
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

	/**
	 * The person is known (`null`: no person): the live parts waiting for it are met, and only then are their readers
	 * told (also where only `ready` changed), so a reader acting on another part finds it ready too. The removes the page
	 * made go first, then its sets are written; an untouched part's record is left to read at its next read, and is in
	 * use now for those writes' evictions (the most recent of its class, where it is of the part's version), so a set
	 * evicts no record the page is opening before others of its class (`#evictionOrder`). A reader already told of a
	 * set meanwhile is not told again, nor one of a part retired meanwhile. Parts a newer version retired are none of
	 * the names' any more: nothing of them is kept for this.
	 */
	#known(person: PersonId | null): void {
		if (this.#person !== undefined) return;
		this.#person = person;
		this.#following = false;
		const sets: (readonly [string, string, RecordKind, Part<SlotValue>])[] = [];
		const opening: Part<SlotValue>[] = [];
		for (const [name, named] of this.#names) {
			for (const [part, made] of named.parts) {
				if (made.record.kind !== "waiting") continue;
				made.record = MET;
				made.toldPending = true;
				opening.push(made);
				switch (made.touched) {
					case "set":
						// A waiting part is a stored one's: its name's version is set.
						sets.push([name, part, { version: named.version!, evict: made.evict }, made]);
						break;
					case "removed":
						this.#remove(name, part);
						break;
					case "no":
						if (person !== null) made.record = unread();
				}
			}
		}
		this.#flushing = true;
		for (const [name, part, kind, made] of sets) this.#write(name, part, kind, made.kept.read());
		this.#flushing = false;
		for (const made of opening) {
			if (made.retired || !made.toldPending) continue;
			made.toldPending = false;
			made.kept.tell();
		}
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
	 * Writes `value` as `name`'s record at `part`, its latest use (see the file's head); answers whether storage kept
	 * it. Before the person is known it is written once they are (`#known`): queued, unless storage is known absent.
	 */
	#write(name: string, part: string, kind: RecordKind, value: unknown): boolean {
		const person = this.#person;
		if (this.#storage === undefined || person === null) return false;
		if (person === undefined) return true;
		const record: SlotRecord = { version: kind.version, lastUse: this.#now(), value, evict: kind.evict };
		return this.#fits(person, recordName(person, name, part), JSON.stringify(record));
	}

	/**
	 * Writes `text` as `record`; on a quota failure evicts `person`'s other records one at a time (`#evictionOrder`),
	 * retrying, and writes the evicted back when it never fits. Answers whether it was written. A record evicted whose
	 * part is still to read it (unread, of its version) is kept on the part for that read, whichever write evicted it.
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
			if (tryWrite(storage, record, text) !== "written") continue;
			for (const [name, kept] of evicted) {
				const read = recordOf(kept);
				const owner = read === undefined ? undefined : this.#unreadPart(person, name, read);
				if (owner !== undefined) owner.record = unread(read);
			}
			return true;
		}
		for (const [victim, old] of evicted) tryWrite(storage, victim, old);
		return false;
	}

	/**
	 * `person`'s stored records but `except`, in the order a full storage evicts them: least recently used first, those
	 * stored with `evict: "last"` after every other, a record the page is opening (`#known`) as used now (a scan: only
	 * on a quota failure).
	 */
	#evictionOrder(person: PersonId, except: string): readonly string[] {
		const storage = this.#storage!;
		const prefix = `${RECORD}:${person}:`;
		const found: { readonly name: string; readonly last: boolean; readonly lastUse: number }[] = [];
		for (let index = 0; index < storage.length; index++) {
			const name = storage.key(index);
			if (name === null || name === except || !name.startsWith(prefix)) continue;
			const record = this.#stored(name);
			const opening = this.#flushing && record !== undefined && this.#unreadPart(person, name, record) !== undefined;
			const lastUse = opening ? Number.POSITIVE_INFINITY : (record?.lastUse ?? 0);
			found.push({ name, last: record?.evict === "last", lastUse });
		}
		return found.sort((a, b) => Number(a.last) - Number(b.last) || a.lastUse - b.lastUse).map(({ name }) => name);
	}

	/**
	 * The live part whose record `name` (`person`'s, `recordName`'s form) is, where that part is still to read it and
	 * `record` is of its version: a quota failure's victim the page has not opened yet.
	 */
	#unreadPart(person: PersonId, name: string, record: SlotRecord): Part<SlotValue> | undefined {
		const { slot, part } = partOfRecord(person, name);
		const named = this.#names.get(slot);
		const made = named?.parts.get(part);
		return made?.record.kind === "unread" && named?.version === record.version ? made : undefined;
	}

	/** Record `name` as stored (`undefined`: none, unreadable, or storage refused). */
	#stored(name: string): SlotRecord | undefined {
		try {
			const text = this.#storage?.getItem(name);
			return text === null || text === undefined ? undefined : recordOf(text);
		} catch {
			return undefined;
		}
	}
}

/** A record's stored `text` read (`undefined`: unreadable). */
function recordOf(text: string): SlotRecord | undefined {
	try {
		// Storage holds whatever any page code wrote: a trust boundary.
		const record: unknown = JSON.parse(text);
		if (typeof record !== "object" || record === null) return undefined;
		const { version, lastUse, value, evict } = record as Record<string, unknown>;
		if (typeof version !== "number" || typeof lastUse !== "number") return undefined;
		return { version, lastUse, value, evict: evict === "last" ? "last" : undefined };
	} catch {
		return undefined;
	}
}

/**
 * A slot's part: its kept value, whether the page set or removed it (what meeting its record does then), whether a
 * newer declaration of another version retired it (its handles read their `initial` and write nothing), its record
 * (`PartRecord`), the eviction its record is written with (its last set's declaration's, else its first's), and
 * whether its readers are still to be told of the record met with the person (`#known`; a read of it tells no one, so
 * this outlives the read).
 */
type Part<T> = {
	readonly kept: Kept<T>;
	touched: "no" | "set" | "removed";
	retired: boolean;
	record: PartRecord;
	evict: "last" | undefined;
	toldPending: boolean;
};

/**
 * A part's stored record: waiting for the person; unread (read at the part's next read, through the declaration
 * reading it), with the record as it was where a full storage evicted it before that read (`#fits`); or met (read,
 * replaced by the page's value, or none: a slot not stored, a caller that is no person).
 */
type PartRecord =
	| { readonly kind: "waiting" }
	| { readonly kind: "unread"; readonly evicted: SlotRecord | undefined }
	| { readonly kind: "met" };

const WAITING = { kind: "waiting" } as const;

const MET = { kind: "met" } as const;

/** An unread record, `evicted` if a full storage evicted it before its read. */
function unread(evicted?: SlotRecord): PartRecord {
	return { kind: "unread", evicted };
}

/** How a part's record is kept: the slot's stored version and its eviction (data, no `parse`). */
type RecordKind = { readonly version: number; readonly evict?: "last" | undefined };

/** `slot` with its type erased: the slots keep declarations of every type side by side, each part of its own. */
function erased<T extends SlotValue>(slot: PageSlot<T>): PageSlot<SlotValue> {
	return slot as unknown as PageSlot<SlotValue>;
}

/** A retired declaration's part: it holds `initial`, for good. */
function retiredPart(initial: SlotValue): Part<SlotValue> {
	return { kept: keptValue(initial), touched: "no", retired: true, record: MET, evict: undefined, toldPending: false };
}

/**
 * `slot`'s storage with its type erased to any stored value: `pageSlot` gave storage only to a slot whose whole type is
 * one, and the slots store and read records of any slot.
 */
function storageOf(slot: PageSlot<SlotValue>): SlotStorage<StoredSlotValue> | undefined {
	return slot.stored as SlotStorage<StoredSlotValue> | undefined;
}

/** `value` read back through `stored`'s `parse`, else its schema; `undefined`: refused. */
function parsedBy<T extends StoredSlotValue>(stored: SlotStorage<T>, value: unknown): T | undefined {
	if (stored.parse !== undefined) return stored.parse(value);
	// Checked against the slot's own schema just now.
	return checkValue(stored.schema, value) === undefined ? (value as T) : undefined;
}

/** A value kept with its subscribers: what a slot's part holds. */
type Kept<T> = {
	readonly read: () => T;
	/** Sets `value`, telling every subscriber where it changed; answers whether it did. */
	readonly set: (value: T) => boolean;
	readonly subscribe: (changed: () => void) => () => void;
	/** Tells every subscriber to read again (a record to read at the next read). */
	readonly tell: () => void;
	/** Takes `value` telling no one (a record read by the read that asked it). */
	readonly adopt: (value: T) => void;
};

/** A kept value starting at `initial`: a set of another value (by identity) tells every subscriber. */
function keptValue<T>(initial: T): Kept<T> {
	let value = initial;
	const subscribers = new Set<() => void>();
	const tell = () => {
		for (const changed of subscribers) changed();
	};
	return {
		read: () => value,
		set: (next) => {
			if (next === value) return false;
			value = next;
			tell();
			return true;
		},
		tell,
		adopt: (next) => {
			value = next;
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

/** The slot's name and the part `name`, `person`'s record name (`recordName`'s form), names: its inverse. */
function partOfRecord(person: PersonId, name: string): { readonly slot: string; readonly part: string } {
	// The slot's name holds no `:`; the part, last, may hold any.
	const rest = name.slice(`${RECORD}:${person}:`.length);
	const end = rest.indexOf(":");
	return { slot: rest.slice(0, end), part: rest.slice(end + 1) };
}

/** Writes `text` as `name`: written, full (a quota failure), or refused (storage unavailable). */
function tryWrite(storage: SlotStorageArea, name: string, text: string): "written" | "full" | "refused" {
	try {
		storage.setItem(name, text);
		return "written";
	} catch (error) {
		// The DOMException for a full storage, told by its name (as every engine sets it), not its class: the storage
		// may be another realm's (a frame's, jsdom's on the page stand-ins), whose class is not this one's.
		const thrown = error as { readonly name?: unknown } | null | undefined;
		return thrown?.name === "QuotaExceededError" ? "full" : "refused";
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
