// The declaration policy kinds, interfaces and workspace kinds share (target §3, §7, §8): what Chord can't know of a
// tick, checked at declaration (a tick's name without `/` or `@`, every tick labelled, none giving `name`, a tick
// giving only ticks its audience covers, default ticks for their party), the tick map Chord takes, and the types the
// declarations and their next versions are written in (members, Chord's ticks, `name` on every reference, Chord's
// `evolve` edits). Data only: kinds' and interfaces' contract files import it, on every host.

import type {
	Contract,
	evolve,
	Followed,
	Implementation,
	MessageData,
	Method,
	Schema,
	StringSchema,
	TickInfo,
} from "@earendil-works/p4/v1";
import { RESERVED, type TickFor } from "./contract.ts";
import { type Reach, reaches } from "./rungs.ts";

/**
 * What a new link of a thing of a kind starts with, as tick rows: the ticks of everyone here and of the agents; and
 * what a share's guests get under Read (`guests`, decision 100: ticks that change nothing, never written per link).
 */
export type DefaultTicks<T extends string = string> = {
	readonly everyone?: readonly T[];
	readonly agents?: readonly T[];
	readonly guests?: readonly T[];
};

/** Refuses a tick's name with a `/` or the reserved `@` (Make ticks are `@make:<kind>`). */
function checkTickName(name: string, what: string): void {
	if (name.includes("/") || name.includes(RESERVED)) throw new Error(`${what} "${name}" may hold no "/" or "@"`);
}

/** Whether a tick for `given` may be given by (or to) one for `by`: `all` covers both audiences. */
export function covers(given: TickFor, by: TickFor | "people" | "agents"): boolean {
	return given === "all" || given === by;
}

/**
 * The declaration policy of ticks Chord can't know (target §3), for a kind's and an interface's alike (`what` names
 * it): every tick has a label and a name without `/` or `@`, none gives `name` (on every reference), a tick gives only
 * ticks whose `for` (`forOf`: `undefined` for a member) covers its own (a people tick no agents-only tick, an `all`
 * tick only `all` ones), and only ticks whose lowest rung (`reachOf`) is not above its own, so a rung's ticks are
 * closed. Plugin roles are not compared: a role only adds, its ticks bringing what they give.
 */
export function checkTicks(
	what: string,
	ticks: readonly TickInfo[],
	forOf: (tick: string) => TickFor | undefined,
	reachOf: (tick: string) => Reach,
): void {
	for (const { name, label, gives } of ticks) {
		checkTickName(name, `${what}: a tick's name`);
		if (label === undefined) throw new Error(`${what}.ticks.${name}: a tick needs a label`);
		if (gives.includes("name"))
			throw new Error(`${what}.ticks.${name}: "name" is on every reference, no tick gives it`);
		// Each declared tick has its `for`.
		const own = forOf(name)!;
		for (const given of gives) {
			const of = forOf(given);
			// A member given, not a tick: no audience of its own.
			if (of === undefined) continue;
			if (!covers(of, own)) throw new Error(`${what}.ticks.${name}: gives "${given}", which is not for ${own}`);
			const rung = reachOf(name).rung;
			const needs = reachOf(given).rung;
			if (!reaches(rung, needs)) {
				throw new Error(
					`${what}.ticks.${name}: at ${rung}, gives "${given}", which is at ${needs}: a rung's ticks are closed`,
				);
			}
		}
	}
}

/** Refuses a default tick that is no tick for its party (`everyone`, `guests`: people; `agents`: agents). */
export function checkDefaults(
	what: string,
	defaultTicks: DefaultTicks,
	tickFor: (tick: string) => TickFor | undefined,
): void {
	const audiences = [
		["everyone", defaultTicks.everyone, "people"],
		["agents", defaultTicks.agents, "agents"],
		["guests", defaultTicks.guests, "people"],
	] as const;
	for (const [party, named, audience] of audiences) {
		for (const tick of named ?? []) {
			const of = tickFor(tick);
			if (of === undefined || !covers(of, audience)) {
				throw new Error(`${what}.defaultTicks.${party}: "${tick}" is no tick for ${party}`);
			}
		}
	}
}

/** `ticks` as Chord's declaration takes them: each tick's label and gives. */
export function chordTicks(
	ticks: Readonly<Record<string, { readonly label?: MessageData; readonly gives?: readonly string[] }>>,
): ChordTicks {
	return Object.fromEntries(
		Object.entries(ticks).map(([tick, { label, gives }]) => [
			tick,
			gives === undefined ? { label } : { label, gives },
		]),
	);
}

/** State members: schemas, `listOf`/`whileFollowed` ones followed only while watched (ERNDL-1242). */
export type States = { readonly [member: string]: Schema | Followed };
/** Event members: the schemas of their values. */
export type Events = { readonly [member: string]: Schema };
export type Methods = { readonly [member: string]: Method };
/** Chord's tick declarations, without the things layer's `for`. */
export type ChordTicks = {
	readonly [tick: string]: { readonly label?: MessageData; readonly gives?: readonly string[] };
};

/** Every reference's `name`: a string state member no tick gives, served from the admission's answer. */
export type NameState = { readonly name: StringSchema };

/** What Chord's `evolve` edits return, its constraint (`Edited` is Chord's own, unexported). */
export type Edits = ReturnType<Parameters<typeof evolve>[1]>;

/** The editor Chord's `evolve` hands an edit of contract `C`. */
export type EditorOf<C extends Contract> = Parameters<Parameters<typeof evolve<C, Edits>>[1]>[0];

/** The contract `Kind.evolve` makes of contract `C` with edits `E`. */
export type Next<C extends Contract, E extends Edits> = ReturnType<typeof evolve<C, E>>;

/**
 * What edits `E` of contract `C` must keep: where `C` has the `name` every reference has (a `defineThing` kind's),
 * it stays a string state member no tick gives and no method or event shadows; an edit that breaks it
 * makes this a property the edit's result lacks, so the call is refused in the types. A contract without (`Workspace`,
 * whose name is its `info`'s) keeps no such member.
 */
export type KeepsName<C extends Contract, E extends Edits> = "name" extends keyof Implementation<C>
	? NonNullable<E["~members"]> extends { readonly state: { readonly name: StringSchema } }
		? "name" extends
				| GivenBy<NonNullable<E["~ticks"]>>
				| keyof NonNullable<E["~members"]>["methods"]
				| keyof NonNullable<NonNullable<E["~members"]>["events"]>
			? NameRefused
			: unknown
		: NameRefused
	: unknown;

/**
 * What an interface step's edits `E` keep: `name` a string state member (a tick giving it is `checkTicks`'s to refuse,
 * a method or event of its name Chord's); an edit removing or retyping it makes this a property the edit's result
 * lacks.
 */
export type KeepsNameState<E extends Edits> = NonNullable<E["~members"]> extends {
	readonly state: { readonly name: StringSchema };
}
	? unknown
	: NameRefused;

/**
 * What edits `E` lack when they replace the admission (the things layer's: `ThingAdmission`, never a kind's or an
 * interface's edit; the editors forward member and tick edits only).
 */
export type KeepsAdmission<E extends Edits> = "~admission" extends keyof E
	? { readonly "~admission": "the admission is the things layer's: no edit replaces it" }
	: unknown;

/** The names the ticks `T` give. */
export type GivenBy<T> = { [K in keyof T]: T[K] extends { readonly gives: readonly (infer G)[] } ? G : never }[keyof T];

/** What an edit of `name` lacks (see `KeepsName`). */
type NameRefused = { readonly "~name": "`name` is on every reference: no edit removes, changes or gives it" };

/** A version's mappings `M` with the members `N` optional, a section required only for another member's mapping. */
export type LooseVersion<M, N> = {
	readonly [K in keyof M as RequiredBeside<M[K], N> extends true ? K : never]-?: Loose<NonNullable<M[K]>, N>;
} & { readonly [K in keyof M as RequiredBeside<M[K], N> extends true ? never : K]?: Loose<NonNullable<M[K]>, N> };

/** Whether section `S` requires a mapping of a member outside `N`. */
type RequiredBeside<S, N> = [Exclude<RequiredKeys<NonNullable<S>>, N>] extends [never] ? false : true;

/** The required keys of `T`. */
type RequiredKeys<T> = { [K in keyof T]-?: Record<never, never> extends Pick<T, K> ? never : K }[keyof T];

/** `T` with the keys `N` optional. */
type Loose<T, N> = { readonly [K in keyof T as K extends N ? never : K]: T[K] } & {
	readonly [K in keyof T as K extends N ? K : never]?: T[K];
};

/** The last step of contract `C`'s history. */
export type LastStep<C extends Contract> = NonNullable<C["~shape"]>["history"] extends readonly [...unknown[], infer L]
	? L
	: never;

/** The current version of contract `C`, as Chord's history writes it (a text). */
export type VersionOfContract<C extends Contract> = LastStep<C> extends { readonly version: infer V } ? V : never;
