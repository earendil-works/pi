// `withTicks`: a reference narrowed by ticks of its contract. A member a tick gives is on a reference exactly while its
// binding is granted that tick (Chord's ticks: `granted` holds the granted ticks, the ticks they give and the members
// those give), which TypeScript cannot see; `withTicks(ref, "write")` answers the reference typed with every member
// Write gives (and the ticks it gives give), or `undefined` unless every tick named is granted. Browser-safe: the API
// module exports it.

import type { Contract, Reference, TickName } from "@earendil-works/chord";

/** The ticks of contract `C`'s current version: what each gives (its history's last step). */
type CurrentTicks<C extends Contract> = NonNullable<C["~shape"]>["history"] extends readonly [
	...unknown[],
	infer Last extends { readonly ticks: unknown },
]
	? Last["ticks"]
	: never;

/** The names ticks `T` of `C` give directly. */
type GivenBy<C extends Contract, T extends TickName<C>> = T extends keyof CurrentTicks<C>
	? CurrentTicks<C>[T] extends { readonly gives: readonly (infer G extends string)[] }
		? G
		: never
	: never;

/**
 * The members ticks `T` of `C` give, through the ticks they give too (Chord's closure; a contract's ticks give no
 * cycle, `Seen` stops one all the same).
 */
type MembersGivenBy<C extends Contract, T extends TickName<C>, Seen extends string = never> = [T] extends [never]
	? never
	:
			| Exclude<GivenBy<C, T>, TickName<C>>
			| MembersGivenBy<C, Exclude<Extract<GivenBy<C, T>, TickName<C>>, Seen | T>, Seen | T>;

/** Reference `R` of contract `C` with the members ticks `T` give there. */
export type WithTicks<C extends Contract, T extends TickName<C>> = Reference<C> & {
	readonly [M in MembersGivenBy<C, T> & keyof Reference<C>]-?: NonNullable<Reference<C>[M]>;
};

/** `ref` typed with the members `ticks` give if its binding is granted every one of them, else `undefined`. */
export function withTicks<C extends Contract, const T extends TickName<C>>(
	ref: Reference<C> | undefined,
	...ticks: readonly [T, ...T[]]
): WithTicks<C, T> | undefined {
	// Every remote reference has `granted`, which TypeScript can't see of `Reference<C>` for a generic `C`; a granted
	// tick's members are there (see above).
	const granted = (ref as { readonly granted: ReadonlySet<string> } | undefined)?.granted;
	return granted !== undefined && ticks.every((tick) => granted.has(tick)) ? (ref as WithTicks<C, T>) : undefined;
}
