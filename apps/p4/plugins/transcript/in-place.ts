// An answer in its place (Max's Ticker spec, "An answer in its place"): a turn's answer with nothing before it stands
// where its run's line waited ("Working…"), and when it comes while that line is on screen it fades in over the line
// fading out, not swapped for it. The waiting lines on screen show themselves here by their row's key; the answer that
// takes a line's place copies its element as it is painted, in the render that mounts the answer, while the line is
// still there (its removal runs in that commit). A copy of the element, not a second line: it says nothing to screen
// readers (a Ticker mounting active announces itself) and runs no effect.

/** The waiting lines on screen of one shown conversation, by their row's key (see the file's head). */
export class WaitingLines {
	readonly #lines = new Map<string, HTMLElement>();

	/** Line `key` shows `element`, waiting for the run's first step; the returned function ends that. */
	show(key: string, element: HTMLElement): () => void {
		this.#lines.set(key, element);
		return () => {
			if (this.#lines.get(key) === element) this.#lines.delete(key);
		};
	}

	/** A copy of waiting line `key` as it shows now; none when it doesn't. */
	copy(key: string): HTMLElement | undefined {
		// A deep copy of an element is an element of the same kind; `cloneNode` is typed as any node's.
		return this.#lines.get(key)?.cloneNode(true) as HTMLElement | undefined;
	}
}
