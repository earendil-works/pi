// A value the base keeps for the objects that follow it (`self.follow`, Chord design §11): `ControlPlugins`' members, a
// config file's states. An object's attempt detaches its observer when it ends, so an object nobody holds leaves
// nothing here. A value that ends (a config file's publisher closing) ends every observer and takes no new value.

import type { WatchEnd } from "@earendil-works/chord/watch";
import {
	BACKGROUND_CONTEXT,
	type FollowAttach,
	type FollowAttachment,
	type FollowObserver,
	type JsonValue,
} from "@earendil-works/pi-roam/v1";

/**
 * JSON, also in readonly types (a config file's state): Chord's `JsonValue` has no readonly form, and a state's types
 * are readonly throughout.
 */
export type ReadonlyJson =
	| null
	| boolean
	| number
	| string
	| readonly ReadonlyJson[]
	| { readonly [key: string]: ReadonlyJson };

/** A value (JSON, never changed once given) and the observers following it. */
export class FollowedValue<T extends ReadonlyJson> {
	#value: T;
	readonly #observers = new Set<FollowObserver<unknown>>();
	#ended: WatchEnd | undefined;

	constructor(initial: T) {
		this.#value = initial;
	}

	/** The value now. */
	get value(): T {
		return this.#value;
	}

	/** How many observers follow it: none while nobody holds an object over it. */
	get observers(): number {
		return this.#observers.size;
	}

	/** Takes `next` as the value and gives it to every observer; nothing once ended. */
	set(next: T): void {
		if (this.#ended !== undefined) return;
		this.#value = next;
		for (const observer of this.#observers) {
			observer.advance(
				{ kind: "value", value: next, ops: [["r", next as JsonValue]], retired: false },
				BACKGROUND_CONTEXT,
			);
		}
	}

	/** Ends every observer with `end` and drops them; a later `set` is refused, a later attach ended at once. */
	end(end: WatchEnd): void {
		this.#ended = end;
		const observers = [...this.#observers];
		this.#observers.clear();
		for (const observer of observers) observer.end(end);
	}

	/** Attaches an object's observer (`self.follow(value.attach)`): the value now, and its detach. */
	readonly attach: FollowAttach<T> = async (observer) => this.attachNow(observer);

	/** `attach`, synchronously: the value now and the observer added in one step (no state between them is missed). */
	attachNow(observer: FollowObserver<unknown>): FollowAttachment<T> {
		if (this.#ended !== undefined) {
			observer.end(this.#ended);
			return { value: this.#value, detach: () => {} };
		}
		this.#observers.add(observer);
		return { value: this.#value, detach: () => void this.#observers.delete(observer) };
	}
}
