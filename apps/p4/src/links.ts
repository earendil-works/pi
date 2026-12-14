// The server's open links by sign-in: the base records each link of a signed-in person under its principal's sign-in
// before any plugin's hook sees it, and drops it when it closes, so a revoke (the sign-in plugin's
// `ServerRuntime.closeLinks`) finds every link of that sign-in, whichever object of the sign-in plugin authenticated
// it. Record-then-check at an open (the sign-in plugin's hook checks the link's sign-in, read off its token, after this
// record) against delete-then-close at a revoke leaves no window: either the check sees the row gone, or the close
// finds the link. Nothing is kept for a sign-in without open links.

import type { SignInId } from "./api/v1/shared/ids.ts";

/** The open links of each sign-in, by its id. */
export class SignInLinks {
	readonly #closes = new Map<SignInId, Set<() => void>>();

	/** A link of sign-in `signIn` opened; `close` ends it. Answers what to call once the link closed. */
	record(signIn: SignInId, close: () => void): () => void {
		const closes = this.#closes.get(signIn) ?? new Set<() => void>();
		this.#closes.set(signIn, closes.add(close));
		return () => {
			closes.delete(close);
			if (closes.size === 0 && this.#closes.get(signIn) === closes) this.#closes.delete(signIn);
		};
	}

	/** Closes every open link of sign-in `signIn` (each drops itself as it closes). */
	close(signIn: SignInId): void {
		for (const close of [...(this.#closes.get(signIn) ?? [])]) close();
	}

	/** How many sign-ins have open links. */
	get size(): number {
		return this.#closes.size;
	}
}
