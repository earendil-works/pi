// `withTicks`: a reference narrowed by ticks of its contract. A member a tick gives is on a reference exactly while its
// binding is granted that tick (Chord's ticks: `granted` holds the granted ticks, the ticks they give and the members
// those give), which TypeScript cannot see; `withTicks(ref, "write")` answers the reference typed with every member
// Write gives (and the ticks it gives give), or `undefined` unless every tick named is granted. Each argument is one
// tick the call checks: a union-valued one (a tick chosen at runtime) guarantees only what every tick it may be gives.
// A thing held as an interface (`InterfaceRef`, the things layer's) narrows the same way, by its interface's ticks.
// Browser-safe: the API module exports it.

import type { Contract, CurrentTicks, Reference, TickName } from "@earendil-works/chord";
import type { ThingInterface } from "../../../plugins/things/interface.ts";
import type { InterfaceRef } from "../../../plugins/things/interface-ref.ts";

/** The names ticks `T` of `C` give directly. */
type GivenBy<C extends Contract, T extends TickName<C>> = T extends keyof CurrentTicks<C>
	? CurrentTicks<C>[T] extends { readonly gives: readonly (infer G extends string)[] }
		? G
		: never
	: never;

/**
 * The members ticks `T` of `C` give, through the ticks they give too (Chord's closure; a contract's ticks give no
 * cycle, `Seen` stops one all the same). Tail-recursive (`Found` carries what is found so far), so a long chain of
 * ticks giving ticks stays within TypeScript's recursion limit.
 */
type MembersGivenBy<
	C extends Contract,
	T extends TickName<C>,
	Seen extends string = never,
	Found extends string = never,
> = [T] extends [never]
	? Found
	: MembersGivenBy<
			C,
			Exclude<Extract<GivenBy<C, T>, TickName<C>>, Seen | T>,
			Seen | T,
			Found | Exclude<GivenBy<C, T>, TickName<C>>
		>;

/** The members of `All` some alternative of `T` (one tick each) does not give. */
type MissingIn<C extends Contract, T extends TickName<C>, All extends string> = T extends TickName<C>
	? Exclude<All, MembersGivenBy<C, T>>
	: never;

/** The members every alternative of `T` gives: what a check of one tick among `T` guarantees. */
type Common<C extends Contract, T extends TickName<C>> = Exclude<
	MembersGivenBy<C, T>,
	MissingIn<C, T, MembersGivenBy<C, T>>
>;

/**
 * What the ticks `Ticks` (one argument each) guarantee: each required position's common members, for one tuple of them.
 * A variable-length part (`...extras` of an array) may be empty, so it guarantees nothing; the positions before and
 * after it do. Tail-recursive (`Found`), so a long argument list stays within TypeScript's recursion limit.
 */
type Positions<
	C extends Contract,
	Ticks extends readonly TickName<C>[],
	Found extends string = never,
> = Ticks extends readonly [infer First extends TickName<C>, ...infer Rest extends TickName<C>[]]
	? Positions<C, Rest, Found | Common<C, First>>
	: Ticks extends readonly [...infer Before extends TickName<C>[], infer Last extends TickName<C>]
		? Positions<C, Before, Found | Common<C, Last>>
		: Found;

/** The members of `All` some alternative tuple of `Ticks` does not guarantee. */
type MissingFor<C extends Contract, Ticks extends readonly TickName<C>[], All extends string> = Ticks extends unknown
	? Exclude<All, Positions<C, Ticks>>
	: never;

/** The members a check of the ticks `Ticks` guarantees, whichever of its alternatives (a union of tuples) it is. */
type Guaranteed<C extends Contract, Ticks extends readonly TickName<C>[]> = Exclude<
	Positions<C, Ticks>,
	MissingFor<C, Ticks, Positions<C, Ticks>>
>;

/** Reference `R` of contract `C` with the members a check of the ticks `Ticks` guarantees there. */
type Narrowed<R, C extends Contract, Ticks extends readonly TickName<C>[]> = R & {
	readonly [M in Guaranteed<C, Ticks> & keyof R]-?: NonNullable<R[M]>;
};

/** A reference of contract `C` with the members a check of the ticks `Ticks` guarantees there. */
export type WithTicks<C extends Contract, Ticks extends readonly TickName<C>[]> = Narrowed<Reference<C>, C, Ticks>;

/** `ref` typed with the members `ticks` give if its binding is granted every one of them, else `undefined`. */
export function withTicks<C extends Contract, const Ticks extends readonly [TickName<C>, ...TickName<C>[]]>(
	ref: Reference<C> | undefined,
	...ticks: Ticks
): WithTicks<C, Ticks> | undefined;
/** As above, for a thing held as an interface (`InterfaceRef`): its members those of the interface's contract. */
export function withTicks<
	I extends ThingInterface,
	const Ticks extends readonly [TickName<I["contract"]>, ...TickName<I["contract"]>[]],
>(ref: InterfaceRef<I> | undefined, ...ticks: Ticks): Narrowed<InterfaceRef<I>, I["contract"], Ticks> | undefined;
export function withTicks(ref: object | undefined, ...ticks: readonly string[]): object | undefined {
	// Every reference the overloads take has `granted`, which TypeScript can't see of `Reference<C>` for a generic `C`;
	// a granted tick's members are there (see above).
	const granted = (ref as { readonly granted: ReadonlySet<string> } | undefined)?.granted;
	return granted !== undefined && ticks.every((tick) => granted.has(tick)) ? ref : undefined;
}
