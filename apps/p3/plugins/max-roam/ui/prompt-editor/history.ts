// The undo history of a prompt: each step a state to go back to. A run of typing, or of deleting, is one step until
// a pause, a new word or another kind of edit; everything else is a step of its own.

/** Steps kept. */
const LIMIT = 100;
/** A pause this long (ms) in typing or deleting starts a new step. */
const GROUP_PAUSE = 500;

/** What runs of edits join one step: typing, or deleting. */
export type EditGroup = "insert" | "delete";

export class History<State> {
	#entries: State[];
	#index = 0;
	#current: State;
	/** The kind and time of the last edit, while the next one of its kind may join its step. */
	#open: { readonly group: EditGroup; readonly at: number } | undefined;
	readonly #now: () => number;

	/** `now`: the clock, for tests. */
	constructor(initial: State, now: () => number = Date.now) {
		this.#entries = [initial];
		this.#current = initial;
		this.#now = now;
	}

	/** The state of the current step. */
	current(): State {
		return this.#current;
	}

	/** Records the state after an edit; one of `group` soon after another of it joins that step. */
	record(state: State, group?: EditGroup): void {
		const at = this.#now();
		this.#entries = this.#entries.slice(0, this.#index + 1);
		if (group && this.#open?.group === group && at - this.#open.at < GROUP_PAUSE) {
			this.#entries[this.#index] = state;
		} else {
			this.#entries.push(state);
			if (this.#entries.length > LIMIT + 1) this.#entries.shift();
			this.#index = this.#entries.length - 1;
		}
		this.#current = state;
		this.#open = group ? { group, at } : undefined;
	}

	/** Ends the open step: the next edit starts one (the caret moved, a word ended). */
	seal(): void {
		this.#open = undefined;
	}

	/** The state before the current step, or `undefined` at the first. */
	undo(): State | undefined {
		return this.#move(-1);
	}

	/** The state of the step undone last, or `undefined` if there is none. */
	redo(): State | undefined {
		return this.#move(1);
	}

	#move(by: -1 | 1): State | undefined {
		this.#open = undefined;
		const state = this.#entries[this.#index + by];
		if (state === undefined) return undefined;
		this.#index += by;
		this.#current = state;
		return state;
	}
}
