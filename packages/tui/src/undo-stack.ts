/** Most undo steps kept: far more than an editing session reaches, but a bound on memory. */
export const UNDO_STACK_LIMIT = 1000;

/**
 * Generic undo stack with clone-on-push semantics.
 *
 * Stores deep clones of state snapshots. Popped snapshots are returned
 * directly (no re-cloning) since they are already detached.
 *
 * Holds at most `UNDO_STACK_LIMIT` snapshots; pushing more drops the oldest. Each snapshot is a
 * full copy of the editor text, so an unbounded stack grew with every word typed into a large prompt.
 */
export class UndoStack<S> {
	private stack: S[] = [];

	/** Push a deep clone of the given state onto the stack, dropping the oldest snapshot when full. */
	push(state: S): void {
		if (this.stack.length >= UNDO_STACK_LIMIT) this.stack.shift();
		this.stack.push(structuredClone(state));
	}

	/** Pop and return the most recent snapshot, or undefined if empty. */
	pop(): S | undefined {
		return this.stack.pop();
	}

	/** Remove all snapshots. */
	clear(): void {
		this.stack.length = 0;
	}

	get length(): number {
		return this.stack.length;
	}
}
