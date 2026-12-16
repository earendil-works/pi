// An answer in its place (Max's Ticker spec): a turn's first answer fades in over its run's waiting line, not swapped.
// Only when the answer has nothing before it in the turn and comes while the line is on screen.
// The answer copies the line's element as painted, in the render that mounts the answer, while the line is still there
// (its removal runs in that commit). A copy, not a second line: it says nothing to screen readers (a Ticker mounting
// active announces itself) and runs no effect.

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
