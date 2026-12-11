// A thing value (target §4, "A value per thing"): one stored value per thing of a kind, for a kind that needs no store
// of its own (a counter's count). `<plugin>Plugin.thingValue` declares it; `thingServer(host, Kind, { values })` serves
// its owner, a host-lifetime `local` named after the value that keeps one persisted keyed document per thing (the key
// its id) and checks no caller (the kind's ticks decide who reaches `update`); and the kind's `deleted` retires the
// thing's key, so a kind writes no hook for it. A kind's object reads and writes it through `Value.at(self, thing)` in
// its factory. `update`'s function runs in the owner's own transaction, on its line: a function is no argument a
// contract can carry, so the owner hands its writer to the kind's objects through `ThingValueWriters`, this module's
// registry, which no plugin sees.

import {
	type Ctx,
	type FacetHost,
	type JsonObject,
	type JsonValue,
	keyed,
	method,
	obj,
	type P4Principal,
	type Schema,
	type Self,
	type StoreSelf,
	str,
	type TableItem,
	type ThingId,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import type { DocumentDefiner, Local } from "../api/v1/plugin.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import { thingsPlugin } from "./plugin.ts";

/** What `<plugin>Plugin.thingValue` takes: the value's version, schema, its value before the first write, `migrate`. */
export type ThingValueOptions<T extends JsonValue> = {
	/** The stored value's version: a schema change is a higher one with `migrate` (data.md). */
	readonly version: number;
	readonly schema: Schema<T>;
	/** What a thing's value is until its first `update` (and again after its thing went). */
	readonly empty: T;
	/** Maps a value stored at an older version `from` to this version's; pure. Required to read older values. */
	readonly migrate?: (old: JsonValue, from: number) => T;
};

/** A thing's value as one object reads and writes it (`ThingValue.at`). */
export type ThingValueAt<T> = {
	/** The value, live: `empty` until written. */
	readonly value: Watchable<T>;
	/**
	 * Replaces the value with `fn` of the current one (for an object value, the transaction's draft: read it, return
	 * the new value) in one transaction of the value's owner; concurrent updates run one after another, each on the
	 * value the one before left. `fn` is pure: no I/O, nothing kept past its return.
	 */
	update(fn: (current: T) => T, ctx: Ctx<P4Principal>): Promise<null>;
};

/** A value per thing of kind `K` (see the file's head). */
export type ThingValue<K extends ThingKind, T extends JsonValue> = {
	/** `<plugin>.<short>`: its owner's name and its document's. */
	readonly name: string;
	/** In a factory only: thing `thing`'s value, pinned (loaded before the object goes live) while the attempt lives. */
	at(self: Self<P4Principal>, thing: IdOf<K>): ThingValueAt<T>;
	/** Its owner's contract and document, for `thingServer` (`serveThingValue`). */
	readonly "~owner": ThingValueOwner;
};

/** A value of any type, as `thingServer`'s `values` takes it. */
export type AnyThingValue = { readonly "~owner": ThingValueOwner };

/** What `serveThingValue` serves: a value's owner, its document and its contract; `kind` its kind's name. */
export type ThingValueOwner = {
	readonly name: string;
	readonly kind: string;
	readonly Store: ThingValueStore;
	readonly Values: ValuesDefinition;
};

/** A value's stored document: `{ value }` (a document's root is an object). */
type Stored = { value: JsonValue };

/** The persisted keyed document of every thing's value. */
type ValuesDefinition = ReturnType<typeof makeValues>;

/** A value's owner's contract: every thing's value by its id, and the retirement of one. */
export type ThingValueStore = ReturnType<typeof makeStore>;

/**
 * A value's owner's writer: runs `fn` over thing `thing`'s value in the owner's transaction (`ThingValueAt.update`).
 * Contributor: each value's owner (`serveThingValue`); consumer: each kind object reading the value (`ThingValue.at`).
 */
export type ThingValueWriter = {
	readonly name: string;
	update(thing: ThingId, fn: (current: JsonValue) => JsonValue, ctx: Ctx<P4Principal>): Promise<null>;
};

/**
 * Every value's owner's writer, by the value's name (the first by plugin name; a second is reported); served by the
 * things plugin, never exported: a writer checks no caller.
 */
export const ThingValueWriters = thingsPlugin.registry<
	ThingValueWriter,
	ReadonlyMap<string, TableItem<ThingValueWriter>>
>("thing-values", { version: 1 });

/** Chord's definers `defineThingValue` makes the value's document and owner with (`/v1` exports neither). */
export type ThingValueDefiners = { readonly local: Local; readonly document: DocumentDefiner };

/**
 * Declares value `name` (`<plugin>.<short>`) of `Kind`'s things: its persisted keyed document and its owner's
 * contract, both named `name`.
 */
export function defineThingValue<K extends ThingKind, T extends JsonValue>(
	name: string,
	Kind: K,
	{ version, schema, empty, migrate }: ThingValueOptions<T>,
	definers: ThingValueDefiners,
): ThingValue<K, T> {
	const stored = obj({ value: schema as Schema<JsonValue> });
	const Values = makeValues(name, version, stored, empty, migrate, definers.document);
	const Store = makeStore(name, version, stored, definers.local);
	return {
		name,
		"~owner": { name, kind: Kind.name, Store, Values },
		at: (self, thing) => {
			const pinned = self.get(Store, {}).values.at(thing);
			const writers = self.registry(ThingValueWriters);
			return {
				// The document's value is this value's: a `T`.
				value: self.derive([pinned], ([{ value }]) => value as T),
				update: async (fn, ctx) => {
					// The owner's contribution composes in a batch after it went live: wait for it only on a miss.
					const writer =
						writers.value.get(name) ?? (await until(writers, (table) => table.has(name), ctx)).get(name)!;
					// The writer is this value's own: what it hands `fn` is a `T`.
					return writer.value.update(thing, fn as unknown as (current: JsonValue) => JsonValue, ctx);
				},
			};
		},
	};
}

/**
 * Serves value `owner`'s owner on `host`: its document, its writer in `ThingValueWriters`, and `retire` for its kind's
 * `deleted`.
 */
export function serveThingValue(host: FacetHost<P4Principal>, { name, Store, Values }: ThingValueOwner): void {
	host.serve(Store, (_params, self: StoreSelf<P4Principal>) => {
		const values = self.document(Values);
		self.contribute(ThingValueWriters, {
			name,
			update: (thing, fn, ctx) =>
				self.tx(async (tx) => {
					const stored = await tx.draft(values, thing);
					// A draft's value is the stored value as `fn` reads it.
					stored.value = fn(stored.value as JsonValue);
					return null;
				}, ctx),
		});
		return {
			values,
			retire: async ({ thing }, ctx) => {
				await values.retire(thing, ctx);
				return null;
			},
		};
	});
}

/** Retires thing `thing`'s value of `owner` (safe to repeat): what the kind's `deleted` runs for each of its values. */
export async function retireThingValue(owner: ThingValueOwner, thing: ThingId, ctx: Ctx<P4Principal>): Promise<void> {
	await (await ctx.get(owner.Store, {})).retire({ thing }, ctx);
}

function makeValues(
	name: string,
	version: number,
	schema: Schema<Stored>,
	empty: JsonValue,
	migrate: ((old: JsonValue, from: number) => JsonValue) | undefined,
	document: DocumentDefiner,
) {
	return document(name, {
		schema,
		version,
		keyed: true,
		persist: true,
		initial: (): Stored => ({ value: empty }),
		// Every stored document of it is `{ value }`, at any version.
		...(migrate === undefined
			? {}
			: { migrate: (old: JsonObject, from: number) => ({ value: migrate(old.value!, from) }) }),
		// One value per thing, replaced whole by each update: a new base each time keeps one stored row per thing.
		checkpointWhen: () => true,
	});
}

function makeStore(name: string, version: number, schema: Schema<Stored>, local: Local) {
	return local(name, {
		version,
		params: {},
		members: {
			/** Thing `key`'s value. */
			values: keyed(schema),
			/** Retires thing `thing`'s value; safe to repeat. */
			retire: method(obj({ thing: str<ThingId>() })),
		},
	});
}
