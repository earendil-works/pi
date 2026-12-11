// The waits behind `SessionObjects.given` (target §6, "The session's objects"): a tool that made a thing of a shaping
// kind (Override here of coding tools) waits until the harness has given the kind's part a list holding it and that
// give's extension is the one installed (the agent's next request has it), answered from the installed give itself:
// `"last"` (the nearest: in effect) or `"not-last"` (a nearer one comes after it); a give whose part threw is none.
// The harness's own state, so a reload of the kind's plugin meanwhile changes nothing for a waiter: it takes the
// successor part's give the same way. Bounded: `"not-given"` once the bound passes, the holding is withdrawn, the
// harness closes, or the waiter's context ends (also before it waited).

import type { Context, ThingId } from "@earendil-works/p4/v1";
import type { GivenAnswer, HeldThing } from "@earendil-works/p4/v1/worker";

/** The things of `kind`'s give whose extension is installed now; `undefined`: none is. */
export type InstalledGive = (kind: string) => readonly HeldThing[] | undefined;

/** One waiter: the kind and thing it waits for, and its answer. */
type Waiter = { readonly kind: string; readonly thing: ThingId; readonly answer: (answer: GivenAnswer) => void };

/** The waiters for things in their kinds' installed gives. */
export class GivenWaits {
	readonly #waiters = new Set<Waiter>();
	readonly #boundMs: number;

	/** Waits that answer `"not-given"` after `boundMs` at most. */
	constructor(boundMs: number) {
		this.#boundMs = boundMs;
	}

	/** Answers once `kind`'s installed give (`installed`) holds `thing`, or `"not-given"` (see the file's head). */
	wait(kind: string, thing: ThingId, installed: InstalledGive, context: Context): Promise<GivenAnswer> {
		const signal = context.abortSignal;
		// A caller that ended gets no answer from a give, also one installed already.
		if (signal?.aborted === true) return Promise.resolve("not-given");
		const now = answerOf(installed(kind), thing);
		if (now !== undefined) return Promise.resolve(now);
		const { promise, resolve } = Promise.withResolvers<GivenAnswer>();
		const ended = (): void => waiter.answer("not-given");
		const timer = setTimeout(ended, this.#boundMs);
		const waiter: Waiter = {
			kind,
			thing,
			answer: (answer) => {
				this.#waiters.delete(waiter);
				clearTimeout(timer);
				signal?.removeEventListener("abort", ended);
				resolve(answer);
			},
		};
		this.#waiters.add(waiter);
		signal?.addEventListener("abort", ended, { once: true });
		return promise;
	}

	/** Answers every waiter whose thing its kind's installed give (`installed`) now holds. */
	check(installed: InstalledGive): void {
		for (const waiter of [...this.#waiters]) {
			const answer = answerOf(installed(waiter.kind), waiter.thing);
			if (answer !== undefined) waiter.answer(answer);
		}
	}

	/** Answers every waiter `"not-given"`: the holding was withdrawn or the harness closed. */
	end(): void {
		for (const waiter of [...this.#waiters]) waiter.answer("not-given");
	}
}

/** Where `thing` is in `things`; `undefined`: not there (or no give installed). */
function answerOf(things: readonly HeldThing[] | undefined, thing: ThingId): GivenAnswer | undefined {
	const at = things?.findIndex((held) => held.thing === thing) ?? -1;
	if (at < 0) return undefined;
	return at === things!.length - 1 ? "last" : "not-last";
}
