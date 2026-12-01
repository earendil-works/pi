// The ids of a cached table's rows, interned (ERNDL-1354, design §10 "Cached tables"): one shared string per distinct
// value of the key and index columns, however many rows, index entries and dependencies hold it, each with a number
// that composite row keys are built from (never by joining the values: ids are UUIDs). A value is released when the
// last holder lets go of it. A value held once, as most ids are (ERNDL-1382), is kept as its number alone.

/** A value held more than once: the string its holders from the second on get, its short number, how many hold it. */
type Interned = { readonly value: string; readonly id: number; holders: number };

/**
 * One owner's interned values (the caches of an attempt share them): a value held once as its number, under its
 * first holder's string as the map's key (37 bytes, where an `Interned` adds 56); from its second holder on as an
 * `Interned`. A map gives no key back, so the second holder's string becomes the shared one: a value held more than
 * once is two strings, its first holder's and the shared one (decided: a few bytes per such value, against 56 for
 * every value held once). Numbers grow and are never given again: a key built from a released number names no row
 * ever after (a dependency kept on an absent key stays exact).
 */
export class Interner {
	readonly #values = new Map<string, Interned | number>();
	#next = 0;

	/** The string to hold for `value`, held once more by its caller (`release` lets go of it). */
	acquire(value: string): string {
		const found = this.#values.get(value);
		if (found === undefined) {
			this.#values.set(value, this.#next++);
			return value;
		}
		if (typeof found === "number") {
			this.#values.set(value, { value, id: found, holders: 2 });
			return value;
		}
		found.holders++;
		return found.value;
	}

	/** Lets go of one hold of `value` (which `acquire` gave); the last one releases it. */
	release(value: string): void {
		const found = this.#values.get(value)!;
		if (typeof found === "number" || --found.holders === 0) this.#values.delete(value);
	}

	/** The short number of `value` while it is held; `undefined`: nothing holds it (no row has it). */
	id(value: string): number | undefined {
		const found = this.#values.get(value);
		return typeof found === "number" ? found : found?.id;
	}

	/** How many distinct values are held. */
	get size(): number {
		return this.#values.size;
	}
}
