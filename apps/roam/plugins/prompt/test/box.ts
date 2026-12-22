// A native watchable the prompt plugin's tests set, for code that takes one (a registry, a member) without a host.

import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type NativeWatchable,
	type Writable,
} from "@earendil-works/pi-roam/v1";

/** A value the test sets, watched as Chord's natives are: each new value its own call, never inline. */
export class Box<T> implements Writable<T> {
	value: T;
	readonly #listeners = new Set<(value: T) => void>();

	constructor(value: T) {
		this.value = value;
	}

	set(value: T): void {
		this.value = value;
		for (const listener of this.#listeners) queueMicrotask(() => listener(value));
	}

	async watch(_context: Context): ReturnType<NativeWatchable<T>["watch"]> {
		const listeners = this.#listeners;
		const box = this;
		let mine: ((value: T) => void) | undefined;
		const ended = { kind: "stopped" } as const;
		return {
			get value() {
				return box.value;
			},
			start: (listener) => {
				mine = (value) => void listener({ kind: "value", value }, context);
				listeners.add(mine);
			},
			stop: async () => {
				if (mine !== undefined) listeners.delete(mine);
				return ended;
			},
			closed: new Promise(() => {}),
		};
	}
}
