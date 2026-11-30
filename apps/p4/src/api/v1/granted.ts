// `withGranted`: a reference typed with the given members its binding has: a member a tick of its contract gives is on
// the reference exactly while a tick granted to it gives that member (Chord's ticks: `granted` holds the granted ticks
// and the members they give), which TypeScript cannot see. Browser-safe: the API module exports it.

/** `R` with its given members `M` there. */
export type With<R, M extends keyof R> = R & { readonly [K in M]-?: NonNullable<R[K]> };

/** `ref` if its granted ticks give every one of `members`, else `undefined` (also for no reference). */
export function withGranted<R extends { readonly granted: ReadonlySet<string> }, const M extends keyof R & string>(
	ref: R | undefined,
	...members: readonly M[]
): With<R, M> | undefined {
	// The members are there exactly while granted (see above).
	return ref !== undefined && members.every((member) => ref.granted.has(member)) ? (ref as With<R, M>) : undefined;
}
