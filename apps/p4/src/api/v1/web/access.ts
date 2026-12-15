// What a page component gets of a held object (target §5, §18): the `Held` snapshot and its `Access` per granted tick.
// A method reaches the reference's binding at its call, so one captured before its tick was withdrawn is refused by the
// server. A grant change makes new snapshots, so a `memo` child given `held.can.read` renders again when Write goes.
// Snapshots are cached in `WeakMap`s keyed by the reference.
//
// Every snapshot carries its reference's `Resource` as an own enumerable property, so a spread copy and the read
// tracker's wrapper name the same object: `useAction` owns its calls by it and keeps it held while one is out.

import {
	type Contract,
	type EventMember,
	memberNames,
	type Reference,
	type TickName,
	ticksOf,
	type Watchable,
	type WithTicks,
} from "../index.ts";

/** The key every snapshot carries its reference's `Resource` under. */
export const RESOURCE: unique symbol = Symbol("p4.resource");

/**
 * A held reference as page code names it, opaque: one per reference, carried by each of its snapshots. Only the base
 * reads the reference back (`Resource.refOf`), never page code.
 */
export class Resource {
	readonly #ref: object;

	constructor(ref: object) {
		this.#ref = ref;
	}

	/** The reference `resource` names. */
	static refOf(resource: Resource): object {
		return resource.#ref;
	}
}

/**
 * A snapshot of a held object (`held`, `held.can.<tick>`, `held.plain`, or a spread copy of one): what names it to
 * `useAction`, and what a component that saves for its parent takes (`of: Owned`).
 */
export type Owned = { readonly [RESOURCE]: Resource };

/** What every reference has besides its members, which no `Access` carries. */
type LifecycleName = "state" | "release" | "retry" | "granted";

/** A reference's members without its lifecycle. */
type MembersOf<R> = Omit<R, LifecycleName>;

/** The keys of `T` that are not optional. */
type RequiredKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T];

/**
 * What a snapshot carries of a member (`shapeOf`): a state member's `Watchable`, a method, an event member. A local
 * contract's keyed, `queries`, ordered and cached members are its implementation's, never on a snapshot.
 */
type SnapshotMember = Watchable<unknown> | ((...args: never[]) => unknown) | EventMember<unknown>;

/** `R`'s members always there that a snapshot carries: as `R` types them, made required. */
type Present<R> = {
	readonly [M in RequiredKeys<MembersOf<R>> as MembersOf<R>[M] extends SnapshotMember ? M : never]: MembersOf<R>[M];
};

/** The members of `C` no tick gives (callable by anyone admitted), as `plain` has them. */
export type PlainAccess<C extends Contract> = Present<Reference<C>> & Owned;

/** Tick `T` of `C`: the members it gives (through the ticks it gives) and the plain ones, as `can.<tick>` has them. */
export type Access<C extends Contract, T extends TickName<C>> = Present<WithTicks<C, [T]>> & Owned;

/** The state members of `C` by name: what a holder may `read` (any name for code over any contract). */
export type StateName<C extends Contract> = string extends C["name"] ? string : StateNameOf<C>;

/** The state members of a known contract `C` by name. */
type StateNameOf<C extends Contract> = {
	[M in keyof MembersOf<Reference<C>>]-?: NonNullable<MembersOf<Reference<C>>[M]> extends Watchable<unknown>
		? M
		: never;
}[keyof MembersOf<Reference<C>>] &
	string;

/** The value of `C`'s state member `M`. */
export type ValueOf<C extends Contract, M extends StateName<C>> = string extends C["name"]
	? unknown
	: NonNullable<MembersOf<Reference<C>>[M & keyof MembersOf<Reference<C>>]> extends Watchable<infer T>
		? T
		: never;

/**
 * What a holder of `C` reads: state members by name. Its hold follows the followed ones among them from its first
 * answer, and a ready hold has each one's value in `held.data` (a member the holder's grant doesn't give makes the hold
 * `unavailable`).
 */
export type Read<C extends Contract> = readonly StateName<C>[];

/** A read set naming nothing: the base's holders that read no member. */
export const NO_READ = [] as const;

/**
 * The values of the members `R` names, promising only what is surely read: for a read set of literal names, each one;
 * for a conditional read (a union of read sets), what each alternative reads (`R` distributed); for a widened one
 * (`string[]`), or for a slot that may be one of several names, those members as optional (as Chord's `Known` rule
 * reads a tick's `gives`).
 */
export type ReadData<C extends Contract, R extends Read<C>> = R extends unknown ? ReadDataOf<C, R> : never;

/** One read set's data (see `ReadData`): its sure members required, the rest optional. */
type ReadDataOf<C extends Contract, R extends Read<C>> = number extends R["length"]
	? { readonly [M in R[number]]?: ValueOf<C, M> }
	: { readonly [M in Sure<R>]: ValueOf<C, M> } & { readonly [M in Exclude<R[number], Sure<R>>]?: ValueOf<C, M> };

/** The names a read set's slots hold for sure: each slot that is one name, not one of several. */
type Sure<R extends readonly string[]> = { [K in keyof R]: IsUnion<R[K]> extends true ? never : R[K] }[number];

/** Whether `T` is a union of two or more types (Chord's own check of the same name, which it doesn't export). */
type IsUnion<T> = true extends Alternatives<T> ? true : false;

/** For each alternative of `T`, whether `T` holds more than it: `true` for some alternative of every union. */
type Alternatives<T, All = T> = [T] extends [never]
	? false
	: T extends unknown
		? [All] extends [T]
			? false
			: true
		: never;

/** A ready hold's snapshot (see the file's head): one object per reference, read set, grant and read values. */
export type Held<C extends Contract, R extends Read<C> = readonly []> = {
	readonly data: ReadData<C, R>;
	readonly can: { readonly [T in TickName<C>]?: Access<C, T> };
	readonly plain: PlainAccess<C>;
} & Owned;

/** Any `Held`, as code over any contract builds one. */
export type AnyHeld = { readonly data: object; readonly can: object; readonly plain: object } & Owned;

/** A reference's snapshots under one grant: `plain`, the granted ticks' (`can`), and the reference's `Resource`. */
type ReferenceAccess = { readonly plain: Owned; readonly can: object; readonly resource: Resource };

/** A reference of any contract as the snapshots read it: its members by name and its grant. */
type AnyRef = Readonly<Record<string, unknown>> & { readonly granted?: ReadonlySet<string> };

/**
 * The `Access` objects of `ref` (of contract `Type`) under grant `granted` (`undefined` for a local contract's, which
 * has no ticks): `plain`, and one per granted tick. One answer per reference and grant set (Chord makes a new set per
 * grant change), shared by every read set. A grant change keeps `plain` and the snapshot of every tick still granted
 * (a reference's member handles and methods are its own for its life), so a `memo` child given one renders again only
 * when its own tick came or went.
 */
export function accessOf(Type: Contract, ref: object, granted: ReadonlySet<string> | undefined): ReferenceAccess {
	const last = accesses.get(ref);
	if (last !== undefined && last.granted === granted) return last.access;
	const shape = shapeOf(Type);
	const members = ref as AnyRef;
	const resource = last?.access.resource ?? new Resource(ref);
	const pick = (names: readonly string[]): Owned => ({
		...Object.fromEntries(names.map((name) => [name, members[name]])),
		[RESOURCE]: resource,
	});
	const before = last?.access.can as Readonly<Record<string, Owned>> | undefined;
	// No prototype: a tick not granted reads `undefined`, also one named as an `Object.prototype` member (`toString`).
	const can: Record<string, Owned> = Object.create(null);
	for (const [tick, given] of shape.ticks) {
		if (granted?.has(tick) === true) can[tick] = before?.[tick] ?? pick([...shape.plain, ...given]);
	}
	const access = { plain: last?.access.plain ?? pick(shape.plain), can, resource };
	accesses.set(ref, { granted, access });
	return access;
}

/** Each reference's access objects under its last grant (its `Resource` one for its life). */
const accesses = new WeakMap<
	object,
	{ readonly granted: ReadonlySet<string> | undefined; readonly access: ReferenceAccess }
>();

/** A contract's members as the snapshots split them: the plain ones, and each tick's (its closure's) members. */
type Shape = { readonly plain: readonly string[]; readonly ticks: ReadonlyMap<string, readonly string[]> };

/** Each contract's shape, made at its first snapshot. */
const shapes = new WeakMap<Contract, Shape>();

/** `Type`'s shape (see `Shape`), from its current version's members and ticks. */
function shapeOf(Type: Contract): Shape {
	const known = shapes.get(Type);
	if (known !== undefined) return known;
	const { state, methods, events } = memberNames(Type);
	const all = [...state, ...methods, ...events];
	const infos = ticksOf(Type);
	const names = new Set(infos.map(({ name }) => name));
	const gives = new Map(infos.map(({ name, gives }) => [name, gives]));
	const ticks = new Map<string, readonly string[]>();
	const given = new Set<string>();
	for (const { name } of infos) {
		const members = closureOf(name, gives, names);
		ticks.set(name, members);
		for (const member of members) given.add(member);
	}
	const shape: Shape = { plain: all.filter((member) => !given.has(member)), ticks };
	shapes.set(Type, shape);
	return shape;
}

/** The members tick `tick` gives, through the ticks it gives (a contract's ticks give no cycle; `seen` stops one). */
function closureOf(
	tick: string,
	gives: ReadonlyMap<string, readonly string[]>,
	ticks: ReadonlySet<string>,
): readonly string[] {
	const members: string[] = [];
	const seen = new Set<string>();
	const walk = (name: string) => {
		if (seen.has(name)) return;
		seen.add(name);
		for (const given of gives.get(name) ?? []) {
			if (ticks.has(given)) walk(given);
			else members.push(given);
		}
	};
	walk(tick);
	return members;
}

/** A read set as the holds take it: its member names once each, in code-unit order, and its key. */
export type ReadSet = { readonly names: readonly string[]; readonly key: string };

/**
 * `read` as a read set: distinct names, sorted (two orders of one set read the same `Held`), keyed with each name
 * length-prefixed, so no two sets share a key (`[]` and `[""]` too).
 */
export function readSetOf(read: readonly string[]): ReadSet {
	const names = [...new Set(read)].sort();
	return { names, key: names.map((name) => `${name.length}:${name}`).join("") };
}

/**
 * The `Held` of `ref` (of `Type`, grant `granted`) reading `read` (a `ReadSet`'s names) with `values` (in their order),
 * for a reader whose current one is `own.last`: its own while grant and values stay (its answer keeps its identity,
 * also when another reader's became the shared one meanwhile), else the one its subscribed readers share (`readerOf`),
 * else a new one, shared by them. So one object per reference, read set (`readKey`), grant and values serves every
 * reader of the same members; a reader not subscribed yet (a render React may still abandon) makes no slot, and none
 * keeps a superseded `Held`.
 */
export function heldOf(
	Type: Contract,
	ref: object,
	granted: ReadonlySet<string> | undefined,
	read: readonly string[],
	readKey: string,
	values: readonly unknown[],
	own: HeldMemo,
): AnyHeld {
	if (own.last !== undefined && tells(own.last, granted, values)) return own.last.held;
	const slot = helds.get(ref)?.get(readKey);
	own.last =
		slot?.last !== undefined && tells(slot.last, granted, values)
			? slot.last
			: lastHeldOf(Type, ref, granted, read, values);
	if (slot !== undefined) slot.last = own.last;
	return own.last.held;
}

/** Whether `last` answers grant `granted` and `values`. */
function tells(last: LastHeld, granted: ReadonlySet<string> | undefined, values: readonly unknown[]): boolean {
	return last.granted === granted && last.values.every((value, at) => Object.is(value, values[at]));
}

/** A new `Held` of `ref` reading `read` with `values` under grant `granted`, with what it was made for. */
function lastHeldOf(
	Type: Contract,
	ref: object,
	granted: ReadonlySet<string> | undefined,
	read: readonly string[],
	values: readonly unknown[],
): LastHeld {
	const access = accessOf(Type, ref, granted);
	const data = Object.fromEntries(read.map((member, at) => [member, values[at]]));
	return { granted, values, held: { data, can: access.can, plain: access.plain, [RESOURCE]: access.resource } };
}

/**
 * A reader of `ref`'s `Held` of read set `readKey` (a component subscribed to it, `own.last` its current one): the
 * slot its subscribed readers share, made by the first, whose current `Held` becomes the shared one (a reader that
 * comes later, or a component's watch made anew, answers it); kept until the last reader's leaving drops it, so a
 * reference keeps only its live readers' read sets.
 */
export function readerOf(ref: object, readKey: string, own: HeldMemo): () => void {
	const slot = slotOf(ref, readKey);
	slot.last ??= own.last;
	slot.readers += 1;
	return () => {
		slot.readers -= 1;
		// A microtask later: a reader subscribing again in the same turn (StrictMode's replay, a remount) keeps its
		// `Held`.
		queueMicrotask(() => {
			const byRead = helds.get(ref);
			if (slot.readers === 0 && byRead?.get(readKey) === slot) byRead.delete(readKey);
		});
	};
}

/** How many read sets `ref` keeps a `Held` of (for tests). */
export function readSetsKept(ref: object): number {
	return helds.get(ref)?.size ?? 0;
}

/** A `Held` of one read set, the last one made: for its grant and values. */
type LastHeld = {
	readonly granted: ReadonlySet<string> | undefined;
	readonly values: readonly unknown[];
	readonly held: AnyHeld;
};

/** A reader's current `Held` of one reference (see `heldOf`). */
export type HeldMemo = { last: LastHeld | undefined };

/** One reference's `Held` of one read set, shared by its subscribed readers: its last one, and how many they are. */
type Slot = HeldMemo & { readers: number };

/** `ref`'s slot of read set `readKey`, made by its first reader. */
function slotOf(ref: object, readKey: string): Slot {
	let byRead = helds.get(ref);
	if (byRead === undefined) {
		byRead = new Map();
		helds.set(ref, byRead);
	}
	let slot = byRead.get(readKey);
	if (slot === undefined) {
		slot = { last: undefined, readers: 0 };
		byRead.set(readKey, slot);
	}
	return slot;
}

/** Each reference's `Held` per read set its subscribed readers read (`readerOf`). */
const helds = new WeakMap<object, Map<string, Slot>>();
