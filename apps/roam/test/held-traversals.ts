// A page's traversals in a browser test: holding them, so a step that must land while the page's history owner waits
// behind one of its own traversals (a sheet's close) runs while that traversal is held; and waiting until every
// traversal the page started has settled, the one thing that can still follow a step now that moves are made when
// asked (no frame count); withholding their entry change, as WebKit does in a cross-origin frame; and calling their
// listeners one by one with the microtasks between, as WebKit does everywhere. It imports nothing
// of Pi Roam, so a built-in plugin's own tests use it too.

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
 * A script for `Page.addScriptToEvaluateOnNewDocument` (in a frame: the host bridge's `withFrameScript`): the page's
 * listeners of `currententrychange` hear no traversal, as WebKit tells a cross-origin frame's Back by `popstate` alone;
 * a traversal withheld marks the document (`data-withheld="traverse"`).
 */
export const WITHHOLD_TRAVERSALS = `const add = Navigation.prototype.addEventListener;
Navigation.prototype.addEventListener = function (type, listener, options) {
	if (type !== "currententrychange") return add.call(this, type, listener, options);
	const heard = (event) => {
		if (event.navigationType !== "traverse") return listener.call(this, event);
		document.documentElement.dataset.withheld = "traverse";
	};
	return add.call(this, type, heard, options);
};`;

/**
 * A script for before the page loads, or for a component test's page: each listener of a traversal is called on its own,
 * with the microtasks run before the next, as WebKit calls them (Chromium calls all of them first). React draws the page
 * in such a microtask: with what the listeners called so far told it.
 */
export const LISTENERS_APART = `(() => {
	const { port1, port2 } = new MessageChannel();
	port2.start();
	let told;
	// A message's listeners run like that in Chromium too.
	for (const [target, type] of [[navigation, "currententrychange"], [window, "popstate"]]) {
		const isTraversal = (event) => type === "popstate" || event.navigationType === "traverse";
		const { addEventListener, removeEventListener } = target;
		const wrapped = new Map();
		addEventListener.call(target, type, (event) => {
			if (isTraversal(event)) port1.postMessage({ type, at: (told = [...(told ?? []), event]).length - 1 });
		});
		target.addEventListener = (name, listener, options) => {
			if (name !== type) return addEventListener.call(target, name, listener, options);
			const call = (event) => (typeof listener === "function" ? listener.call(target, event) : listener.handleEvent(event));
			const direct = (event) => { if (!isTraversal(event)) call(event); };
			const apart = ({ data }) => { if (data.type === type) call(told[data.at]); };
			wrapped.set(listener, [direct, apart]);
			addEventListener.call(target, type, direct);
			port2.addEventListener("message", apart);
		};
		target.removeEventListener = (name, listener, options) => {
			const both = name === type ? wrapped.get(listener) : undefined;
			if (both === undefined) return removeEventListener.call(target, name, listener, options);
			wrapped.delete(listener);
			removeEventListener.call(target, type, both[0]);
			port2.removeEventListener("message", both[1]);
		};
	}
})();`;
