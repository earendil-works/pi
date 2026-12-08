// A one-shot wait for sources' first outcomes (design §11 "Followed members and demand", §27): a holder hydrated only
// once members have a value or a failure (a member its version has plain that the object's has followed, a member its
// hold declared) asks for each whether it has one; the first that has none is waited for as a dependent, which flags
// only and follows nothing, so nothing computes for the wait. The first change of a waited source ends every wait and
// tells the owner once, after the batch; it asks again then.

import type { Dependent, Source } from "./watchable.ts";

/** Waits for the first outcome of the sources asked about that had none, and tells `arrived` once one changed. */
export class FirstOutcomes implements Dependent {
	readonly #arrived: () => void;
	/** The sources waited for: it is their dependent until one changes. */
	#waits: Set<Source> | undefined;

	constructor(arrived: () => void) {
		this.#arrived = arrived;
	}

	/** Whether `source` has a value or a failure now; without one it is waited for (the owner told once it changed). */
	has(source: Source): boolean {
		if (source.start().kind !== "none") return true;
		this.#waits ??= new Set();
		if (!this.#waits.has(source)) {
			this.#waits.add(source);
			source.dependents.add(this);
		}
		return false;
	}

	/** A waited source changed, inside its batch: every wait ends, and the owner is told once the batch ended. */
	invalidate(): void {
		this.end();
		queueMicrotask(this.#arrived);
	}

	sourceRetired(): void {}

	/**
	 * Stops waiting for `source` (it stops being a source: its instance detached), telling nothing: its owner asked
	 * again of what replaced it when that was shown. The other waits go on.
	 */
	drop(source: Source): void {
		if (this.#waits?.delete(source) !== true) return;
		source.dependents.delete(this);
		if (this.#waits.size === 0) this.#waits = undefined;
	}

	/** Stops waiting for every source (nobody waits any more): nothing is told. */
	end(): void {
		const waits = this.#waits;
		if (waits === undefined) return;
		this.#waits = undefined;
		for (const source of waits) source.dependents.delete(this);
	}
}
