// The order a conversation's writes leave the page in (Astra, round 2): a pick waits for every write before it to be
// answered (each send still out, also one answered after a newer send), and a send for the pick before it, so a pick
// made after Send never overtakes that send (set A, then the message, then set B) and the message goes to the model
// picked before it. Sends among themselves keep the order they were called in (the link's). One per conversation, on
// its model, so every placement of the same composer shares it. A send queued behind a pick that is refused is refused
// with that pick's reason, never sent to the previous model; a send made after the refusal was answered goes as usual.

/** A send refused because the pick before it was: the pick's error, and who made the pick. */
export class PickRefused extends Error {
	readonly reason: unknown;
	readonly by: object;

	constructor(reason: unknown, by: object) {
		super("transcript: the model pick before this message was refused");
		this.reason = reason;
		this.by = by;
	}
}

/** How a pick was answered. */
type Outcome = { readonly kind: "taken" } | { readonly kind: "refused"; readonly error: unknown };

/** The conversation's writes, in the order they were asked for (see the file's head). */
export class WriteOrder {
	/** The last write's answer, settled either way: the next one waits for it. */
	#tail: Promise<unknown> = Promise.resolve();
	/** The last pick while it is unanswered: how it will be answered, and who made it. */
	#pick: { readonly outcome: Promise<Outcome>; readonly by: object } | undefined;

	/** Writes a model pick made by `by` (`write`) after the writes before it; answers as `write` does. */
	pick(write: () => Promise<unknown>, by: object): Promise<unknown> {
		const answered = this.#tail.then(write);
		const outcome = answered.then(
			(): Outcome => ({ kind: "taken" }),
			(error: unknown): Outcome => ({ kind: "refused", error }),
		);
		const mine = { outcome, by };
		this.#pick = mine;
		void outcome.then(() => {
			if (this.#pick === mine) this.#pick = undefined;
		});
		this.#tail = outcome;
		return answered;
	}

	/**
	 * Sends (`submit`) once the pick unanswered at the call is answered, calling `dispatched` as it goes out; refused with
	 * `PickRefused` when that pick is refused. A pick made later waits for its answer.
	 */
	send(submit: () => Promise<unknown>, dispatched: () => void): Promise<unknown> {
		const answered = this.#after(this.#pick).then(() => {
			dispatched();
			return submit();
		});
		// Every send still out stays in the barrier: one answered first (refused at once) never lets a pick past an older
		// one. Settled to `undefined`, so a run of sends holds no nest of answers.
		this.#tail = Promise.all([this.#tail, answered.catch(() => undefined)]).then(() => undefined);
		return answered;
	}

	/** Settles once `pick` was taken (at once without one); refused with `PickRefused` when it was refused. */
	async #after(pick: { readonly outcome: Promise<Outcome>; readonly by: object } | undefined): Promise<void> {
		if (pick === undefined) return;
		const outcome = await pick.outcome;
		if (outcome.kind === "refused") throw new PickRefused(outcome.error, pick.by);
	}
}
