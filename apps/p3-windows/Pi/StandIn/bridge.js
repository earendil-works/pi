// The host bridge's page side, as the stand-in Pi's pages speak it (`index.html`, and the blank page `tools/vm measure`
// puts in its place: `tools/blank.html`), in a few lines of its own after p3's page (`apps/p3/plugins/host-bridge/
// bridge.ts`, `page-bridge.ts`). Loaded in the page's head, so whether an app gave the page its bridge is decided as
// the document starts: the app's message script makes `window.piHost` too, later (Opus, Astra, Fable, review of the
// second hello). In an app the page says `hello` in the bridge's version once, applies the first values
// (`window.piHost`, the version first: values in another version are ignored) and every newer message (`pi-host`; one
// not newer than the values it has changes no values), and reports its controls in the titlebar area with the number of
// the values applied last when they change. It answers `ready` at its start and to each `show` (the app's ask after a
// commit, also a late one, whose values it has already), never to a change (`safe-areas`): once its first frame with
// content is on screen (after its first contentful paint, then one more frame) and the frame with the latest values is
// (two frames after it applied them, or after a late `show`), its controls sampled then and `ready`, both with the
// latest number. It checks nothing else of what the app sends: the bridge's reference is p3's page.
"use strict";
(() => {
	/** The bridge's version this page speaks (the bridge's `VERSION`). */
	const VERSION = 1;
	/** Whether an app gave the page its bridge as the document started: as p3's page, one without says nothing. */
	const inApp = window.piHost !== undefined;

	/**
	 * Starts the bridge for `page`: `apply(values, sequence)` applies values numbered `sequence`, `controls()` gives the
	 * controls to report, and, if it has them, `message(message)` hears every message in this version and
	 * `answered(sequence)` each `ready`. Returns whether an app gave the page its bridge, and the first values (none
	 * without an app, or in another version).
	 */
	function start(page) {
		const post = (message) => window.chrome?.webview?.postMessage(message);
		/** The number of the values applied last (the first values are numbered 0). */
		let sequence = 0;
		/** Whether the page owes the app `ready`: at its start, and after each `show` until it answered. */
		let owed = true;
		/** Whether the first frame with content is on screen, and the frame with the values applied last. */
		let shown = false;
		let settled = false;
		let cancelSettle = () => {};
		/** The controls reported last; none before the first report. */
		let reported;
		let applied = false;

		/** Reports the controls when they changed, or `always`, with the number of the values applied last. */
		function report(always) {
			if (!inApp || !applied) return;
			const found = page.controls();
			const same = (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
			const unchanged = reported !== undefined && reported.length === found.length && reported.every((r, i) => same(r, found[i]));
			if (unchanged && !always) return;
			reported = found;
			post({ kind: "controls", version: VERSION, sequence, controls: found });
		}

		/**
		 * The answer owed: `ready` with the number of the values applied last, once the first frame with content and the
		 * frame with those values are on screen; its controls first, sampled now, with that number (the app takes
		 * controls only with a number it waits for, so it must have them before it shows the page).
		 */
		function answer() {
			if (!inApp || !shown || !settled) return;
			owed = false;
			report(true);
			post({ kind: "ready", version: VERSION, sequence });
			page.answered?.(sequence);
		}

		/** Waits for the frame with the values applied last, then answers; newer values cancel the wait for these. */
		function settle() {
			settled = false;
			cancelSettle();
			cancelSettle = afterFrames(2, () => {
				settled = true;
				answer();
			});
		}

		/** Calls `done` in a task after `count` frames began, each after the one before was painted; returns a cancel. */
		function afterFrames(count, done) {
			let frame = 0;
			let timer;
			const step = (left) => {
				frame = requestAnimationFrame(() => {
					timer = setTimeout(() => (left > 1 ? step(left - 1) : done()), 0);
				});
			};
			step(count);
			return () => {
				cancelAnimationFrame(frame);
				clearTimeout(timer);
			};
		}

		/** Applies `values` numbered `next`; an answer owed waits for their frame. */
		function applyNumbered(values, next) {
			sequence = next;
			applied = true;
			page.apply(values, next);
			if (owed) settle();
		}

		if (inApp) post({ kind: "hello", version: VERSION });
		const first = window.piHost?.version === VERSION ? window.piHost.safeAreas : undefined;
		if (first !== undefined) applyNumbered(first, window.piHost.sequence);
		addEventListener("pi-host", (event) => {
			const message = event.detail;
			if (message?.version !== VERSION || (message.kind !== "safe-areas" && message.kind !== "show")) return;
			page.message?.(message);
			if (message.kind === "show") owed = true;
			// Values not newer than those applied (the first values read at the start can be newer than a message on
			// its way): kept, and a late `show` answered with them.
			if (message.sequence > sequence) {
				applyNumbered(message.safeAreas, message.sequence);
				requestAnimationFrame(() => report(false));
			} else if (message.kind === "show") settle();
		});
		addEventListener("resize", () => requestAnimationFrame(() => report(false)));
		// The first frame with content is on screen once the first contentful paint is reported (Chromium reports it once
		// its frame was presented), then the next frame began and a task after it ran (the bridge's rule,
		// `page-bridge.ts`).
		new PerformanceObserver((list, observer) => {
			if (!list.getEntries().some((entry) => entry.name === "first-contentful-paint")) return;
			observer.disconnect();
			afterFrames(1, () => {
				shown = true;
				answer();
			});
		}).observe({ type: "paint", buffered: true });
		return { inApp, first };
	}

	window.piStandInBridge = { start };
})();
