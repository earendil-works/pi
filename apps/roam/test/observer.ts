// A recording observer of a followed source (Chord's `FollowObserver`) for the base's tests: each value it was given, in
// order, and whether it was told the source ended.

import type { WatchEnd } from "@earendil-works/chord/watch";
import type { FollowObserver } from "@earendil-works/pi-roam/v1";

/** An observer keeping every value it was given (`values`) and its end, if it was told one. */
export function recording<T>(): FollowObserver<unknown> & { readonly values: T[]; ended: WatchEnd | undefined } {
	const observer = {
		values: [] as T[],
		ended: undefined as WatchEnd | undefined,
		advance: (call: { readonly kind: string; readonly value?: unknown }) => {
			// The sources under test give values only.
			if (call.kind === "value") observer.values.push(call.value as T);
		},
		end: (end: WatchEnd) => {
			observer.ended = end;
		},
	};
	return observer;
}
