// The tracker of answers on screen (`shown.ts`): made, it attaches nothing to the document (a transcript's render that
// React drops leaves no listener behind); `listen`, from an effect, hears the page show again until its stop, and a
// listen after a stop (an effect run again: StrictMode, a hidden `Activity` shown) hears it again.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { ShownTracker } from "../shown.ts";

/** The document's `visibilitychange` listeners, as added and removed. */
function visibilityListeners(): { readonly count: () => number; readonly restore: () => void } {
	const listeners = new Set<unknown>();
	const add = document.addEventListener;
	const remove = document.removeEventListener;
	document.addEventListener = function (this: Document, type: string, listener: unknown, options?: unknown) {
		if (type === "visibilitychange") listeners.add(listener);
		return Reflect.apply(add, this, [type, listener, options]);
	} as typeof document.addEventListener;
	document.removeEventListener = function (this: Document, type: string, listener: unknown, options?: unknown) {
		if (type === "visibilitychange") listeners.delete(listener);
		return Reflect.apply(remove, this, [type, listener, options]);
	} as typeof document.removeEventListener;
	return {
		count: () => listeners.size,
		restore: () => {
			document.addEventListener = add;
			document.removeEventListener = remove;
		},
	};
}

describe("the tracker of answers on screen", () => {
	let restore: () => void = () => {};
	afterEach(() => restore());

	it("attaches nothing when made; listens from `listen` to its stop, again after a stop", () => {
		const listeners = visibilityListeners();
		restore = listeners.restore;
		const tracker = new ShownTracker(() => {});
		assert.equal(listeners.count(), 0, "made: no listener");
		const stop = tracker.listen();
		assert.equal(listeners.count(), 1);
		stop();
		assert.equal(listeners.count(), 0, "stopped: none left");
		const again = tracker.listen();
		assert.equal(listeners.count(), 1, "listened again after a stop");
		again();
		assert.equal(listeners.count(), 0);
	});
});
