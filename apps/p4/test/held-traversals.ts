// A page's traversals in a browser test: holding them, so a step that must land while the page's history owner waits
// behind one of its own traversals (a sheet's close) runs while that traversal is held; and waiting until every
// traversal the page started has settled, the one thing that can still follow a step now that moves are made when
// asked (no frame count); and waiting until a press's focus was asked, where no wait can see it. It imports nothing of
// p4, so a built-in plugin's own tests use it too.

/**
 * A script for `Browser.evaluate`: the page's next traversals (`navigation.traverseTo`) wait until
 * `releaseTraversals()`, so what the page asks meanwhile waits behind them, as it does while a real traversal is on its
 * way.
 */
export const HOLD_TRAVERSALS = `(() => {
	const real = navigation.traverseTo.bind(navigation);
	const held = [];
	navigation.traverseTo = (key, options) => {
		const committed = new Promise((go) => held.push(go)).then(() => real(key, options).committed);
		return { committed, finished: committed };
	};
	window.releaseTraversals = () => {
		navigation.traverseTo = real;
		for (const go of held.splice(0)) go();
	};
})()`;

/**
 * A script for `Browser.evaluate`: from now on every traversal the page starts is tracked, and
 * `TRAVERSALS_SETTLED` waits until each has finished (or failed), also those started while it waits.
 */
export const TRACK_TRAVERSALS = `(() => {
	const real = navigation.traverseTo.bind(navigation);
	const started = [];
	navigation.traverseTo = (key, options) => {
		const result = real(key, options);
		started.push(result.finished.catch(() => undefined));
		return result;
	};
	window.traversalsSettled = async () => {
		while (started.length > 0) await Promise.all(started.splice(0));
	};
})()`;

/** An expression for `Browser.evaluate`: every traversal tracked since `TRACK_TRAVERSALS` has settled. */
export const TRAVERSALS_SETTLED = "window.traversalsSettled()";

/**
 * A script for `Browser.evaluate`: waits until a press's focus was asked of the host. The pane layout asks it in a task
 * after the press's click (`pane-splits.tsx`, `afterClick`); this waits for a task set after it, as timers of one delay
 * run in the order set. For a press whose outcome no wait can see (its move waits behind a held traversal, it must
 * move nothing, a case checks the exact moves after it); else wait for the address the focus moves to.
 */
export const PRESS_ASKED = "new Promise((done) => setTimeout(done))";
