// A value the base keeps for the objects that follow it (`self.follow`, Chord design §11): the value now and the
// observers attached to it. Each new value is given to every observer at once, whole (`[["r", value]]`); an object's
// attempt detaches its observer when it ends, so an object nobody holds leaves nothing here. The pattern of Chord's
// surface builds (`surface-build.ts`'s `attach`), for `@earendil-works/p4-control.plugins`' members.

import { BACKGROUND_CONTEXT, type FollowAttach, type FollowObserver, type JsonValue } from "@earendil-works/p4/v1";

/** A value (JSON, never changed once given) and the observers following it. */
export class FollowedValue<T extends JsonValue> {
	#value: T;
	readonly #observers = new Set<FollowObserver<unknown>>();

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

	/** Takes `next` as the value and gives it to every observer. */
	set(next: T): void {
		this.#value = next;
		for (const observer of this.#observers) {
			observer.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, BACKGROUND_CONTEXT);
		}
	}

	/** Attaches an object's observer (`self.follow(value.attach)`): the value now, and its detach. */
	readonly attach: FollowAttach<T> = async (observer) => {
		this.#observers.add(observer);
		return { value: this.#value, detach: () => void this.#observers.delete(observer) };
	};
}
