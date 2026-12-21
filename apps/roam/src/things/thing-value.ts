// A thing value (target §4, "A value per thing"): one stored value per thing, for a kind needing no store of its own.
// Its owner checks no caller: the kind's ticks decide who reaches `update`. The kind's `deleted` retires the thing's
// key, so a kind writes no hook for it. `update`'s function runs in the owner's own
// transaction, but a function is no argument a contract can carry, so the owner hands its writer to the kind's objects
// through `ThingValueWriters`, a registry no plugin sees.

import {
	ChordError,
	type Contract,
	type Ctx,
	type FacetHost,
	type JsonObject,
	type JsonValue,
	type KindName,
	keyed,
	method,
	obj,
	type PiRoamPrincipal,
	type Schema,
	type Self,
	type StoreSelf,
	type TableItem,
	ThingId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { DocumentDefiner, Local } from "../api/v1/shared/plugin.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import type { Deleted } from "./lifecycle.ts";
import { thingsPlugin } from "./plugin.ts";

/** What `<plugin>Plugin.thingValue` takes. */
export type ThingValueOptions<T extends JsonValue> = {
	/** The stored value's version: a schema change is a higher one with `migrate` (data.md). */
	readonly version: number;
	/** The value's schema: its fingerprint is the document's. */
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
	 * Replaces the value with `fn` of the current one in one transaction of the value's owner; concurrent updates run
	 * one after another, each on the value the one before left. `fn` gets the current value (an object value as the
	 * transaction's draft) and returns the new one: `current` changed in place, or a new value; no I/O, nothing kept
	 * past its return. Refused `released` when the owner no longer serves this value, and `contract_mismatch` when it
	 * serves another version of it (a method still running across a reload that changed the value).
	 */
	update(fn: (current: T) => T, ctx: Ctx<PiRoamPrincipal>): Promise<null>;
};

/** A value per thing of kind `K` (see the file's head). */
export type ThingValue<K extends ThingKind, T extends JsonValue> = {
	/** `<plugin>.<short>`: its owner's name and its document's. */
	readonly name: string;
	/** In a factory only: thing `thing`'s value, pinned (loaded before the object goes live) while the object lives. */
	at(self: Self<PiRoamPrincipal>, thing: IdOf<K>): ThingValueAt<T>;
	/**
	 * Writes thing `thing`'s first value, `value`, in one transaction of the value's owner: what a kind's `making` gives
	 * a thing from its input, before the commit that makes it (a make that fails after it leaves a value its thing never
	 * reads, retired with nothing). Server code only.
	 */
	start(thing: IdOf<K>, value: T, ctx: Ctx<PiRoamPrincipal>): Promise<null>;
	/** Its owner's contract and document, for `thingServer` (`serveThingValue`). */
	readonly "~owner": ThingValueOwner;
};

/** A value of kind `K`'s things, of any type, as `thingServer`'s `values` takes it. */
export type ValueOf<K extends { readonly contract: Contract; readonly "~interface"?: unknown }> = {
	at(self: Self<PiRoamPrincipal>, thing: IdOf<K>): unknown;
	readonly "~owner": ThingValueOwner;
};

/** What `serveThingValue` serves: a value's owner, its document and its contract; `kind` its kind's name. */
export type ThingValueOwner = {
	readonly name: string;
	readonly kind: KindName;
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
 * A value's owner's writer: runs `fn` over thing `thing`'s value in the owner's transaction (`ThingValueAt.update`),
 * with the contract it serves (a writer of another version of the value takes no function of this one's).
 * Contributor: each value's owner (`serveThingValue`); consumer: each kind object reading the value (`ThingValue.at`).
 */
type ThingValueWriter = {
	readonly name: string;
	readonly contract: ThingValueStore;
	update(thing: ThingId, fn: (current: JsonValue) => JsonValue, ctx: Ctx<PiRoamPrincipal>): Promise<null>;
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
type ThingValueDefiners = { readonly local: Local; readonly document: DocumentDefiner };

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
	const Store = makeStore(name, version, stored, schema as Schema<JsonValue>, definers.local);
	return {
		name,
		"~owner": { name, kind: Kind.name, Store, Values },
		start: async (thing, value, ctx) => (await ctx.get(Store, {})).start({ thing, value }, ctx),
		at: (self, thing) => {
			const pinned = self.get(Store, {}).values.at(thing);
			const writers = self.registry(ThingValueWriters);
			return {
				// The document's value is this value's: a `T`.
				value: self.derive([pinned], ([{ value }]) => value as T),
				update: async (fn, ctx) => {
					// The owner went live with its writer contributed before this object did (it pins the owner's key),
					// so a writer missing now is one a reload took away: refused, never waited for.
					const writer = writers.value.get(name)?.value;
					if (writer === undefined)
						throw new ChordError({ code: "released", message: `${name}: its owner no longer serves it` });
					if (writer.contract.version !== Store.version || writer.contract.fingerprint !== Store.fingerprint)
						throw new ChordError({
							code: "contract_mismatch",
							message: `${name}: its owner serves another version`,
						});
					// The writer serves this value's contract: what it hands `fn` is a `T`.
					return writer.update(thing, fn as unknown as (current: JsonValue) => JsonValue, ctx);
				},
			};
		},
	};
}

/**
 * Serves value `owner`'s owner on `host`: its document, its writer in `ThingValueWriters`, and `retire` for its kind's
 * `deleted` (`deletedWithValues`).
 */
export function serveThingValue(host: FacetHost<PiRoamPrincipal>, { name, Store, Values }: ThingValueOwner): void {
	host.serve(Store, (_params, self: StoreSelf<PiRoamPrincipal>) => {
		const values = self.document(Values);
		self.contribute(ThingValueWriters, {
			name,
			contract: Store,
			update: (thing, fn, ctx) =>
				self.tx(async (tx) => {
					const stored = await tx.draft(values, thing);
					stored.value = fn(stored.value);
					return null;
				}, ctx),
		});
		return {
			values,
			start: ({ thing, value }, ctx) =>
				self.tx(async (tx) => {
					const stored = await tx.draft(values, thing);
					stored.value = value;
					return null;
				}, ctx),
			retire: async ({ thing }, ctx) => {
				await values.retire(thing, ctx);
				return null;
			},
		};
	});
}

/** Kind hook `deleted` (if any), then the retirement of the thing's value of each of `owners`: safe to repeat. */
export function deletedWithValues(deleted: Deleted | undefined, owners: readonly ThingValueOwner[]): Deleted {
	return async (thing, ctx) => {
		await deleted?.(thing, ctx);
		for (const { Store } of owners) await (await ctx.get(Store, {})).retire({ thing }, ctx);
	};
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

function makeStore(name: string, version: number, schema: Schema<Stored>, value: Schema<JsonValue>, local: Local) {
	return local(name, {
		version,
		params: {},
		members: {
			/** Thing `key`'s value. */
			values: keyed(schema),
			/** Writes thing `thing`'s first value (`ThingValue.start`). */
			start: method(obj({ thing: ThingId, value })),
			/** Retires thing `thing`'s value; safe to repeat. */
			retire: method(obj({ thing: ThingId })),
		},
	});
}
