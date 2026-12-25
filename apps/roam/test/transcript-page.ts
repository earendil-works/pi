// What the transcript's page tests read in the page, installed before its document loads: the renders of each row
// (React's DevTools hook: a commit's fibers that are new in its tree and performed work, under each row's `RowView`,
// counted per row key: React's Profiler reports nothing in a production build), the frames drawn, the
// `ResizeObserver` callbacks about rows, and the page's visibility as a test sets it. And the scroller's state, a wheel
// turn and the rows drawn, and the reader's moves the page tests and the transcript bench (`bench/transcript.ts`) share: leaving the end, loading the
// whole conversation; each phase bounded, so a failed precondition throws instead of looping.

import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { pending } from "../src/api/v1/testing/waits.ts";

/**
 * Counts each row's renders per commit in `window.rowRenders` (by row key), those of a row already drawn (not its
 * mount: a row the list drew again after it left the DOM is new) in `window.rowUpdates`, the rows mounted in
 * `window.rowMounts` (what a row's parts do as they mount, a table measuring its width, shows as its updates), and the
 * frames drawn in `window.frameCount`. A run's line's thought (the part given `data-transcript-thought`, its own fiber on) is counted
 * apart too: a row's updates within it in `window.thoughtUpdates`, outside it in `window.lineUpdates`.
 */
export const COUNT_RENDERS = `(() => {
	window.rowRenders = {};
	window.rowUpdates = {};
	window.rowMounts = {};
	window.thoughtUpdates = {};
	window.lineUpdates = {};
	window.frameCount = 0;
	const frame = () => { window.frameCount++; requestAnimationFrame(frame); };
	requestAnimationFrame(frame);
	const PERFORMED = 1;
	const FUNCTIONS = new Set([0, 11, 14, 15]);
	let last = new WeakSet();
	const renderers = new Map();
	window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
		renderers, supportsFiber: true, isDisabled: false,
		inject(renderer) { const id = renderers.size + 1; renderers.set(id, renderer); return id; },
		checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
		onCommitFiberRoot(_id, root) {
			const seen = new WeakSet();
			const rendered = (fiber) => !last.has(fiber) && FUNCTIONS.has(fiber.tag) && (fiber.flags & PERFORMED) !== 0;
			const walk = (fiber, key, thought) => {
				for (let node = fiber; node !== null; node = node.sibling) {
					seen.add(node);
					const props = node.memoizedProps !== null && typeof node.memoizedProps === "object" ? node.memoizedProps : undefined;
					const row = props?.row;
					const here = row !== undefined && typeof row.key === "string" && FUNCTIONS.has(node.tag) ? row.key : key;
					const inThought = thought || props?.["data-transcript-thought"] !== undefined;
					if (here !== undefined && rendered(node) && node.alternate !== null) {
						const parts = inThought ? thoughts : lines;
						if (!parts.has(here)) {
							parts.add(here);
							const counts = inThought ? window.thoughtUpdates : window.lineUpdates;
							counts[here] = (counts[here] ?? 0) + 1;
						}
					}
					if (row !== undefined && here !== undefined && rendered(node) && node.alternate === null)
						window.rowMounts[here] = (window.rowMounts[here] ?? 0) + 1;
					if (here !== undefined && rendered(node) && !counted.has(here)) {
						counted.add(here);
						window.rowRenders[here] = (window.rowRenders[here] ?? 0) + 1;
					}
					if (here !== undefined && rendered(node) && node.alternate !== null && !updated.has(here)) {
						updated.add(here);
						window.rowUpdates[here] = (window.rowUpdates[here] ?? 0) + 1;
					}
					if (node.child !== null) walk(node.child, here, inThought);
				}
			};
			const counted = new Set();
			const updated = new Set();
			const thoughts = new Set();
			const lines = new Set();
			walk(root.current, undefined, false);
			last = seen;
		},
	};
})();`;

/** The page's visibility as `window.setVisibility(state)` sets it (a visibility change event follows). */
export const VISIBILITY = `(() => {
	let state = "visible";
	Object.defineProperty(document, "visibilityState", { get: () => state, configurable: true });
	window.setVisibility = (next) => { state = next; document.dispatchEvent(new Event("visibilitychange")); };
})();`;

/**
 * Lays the transcript out as Safari before 27 does, which has no scroll anchoring: `CSS.supports` says none, Chromium's
 * anchoring is off on the scroller, and every row is laid out at its height (a constructed style sheet: the page's CSP
 * refuses an inline one). Install it with `beforeLoad`. The transcript then stands on its end (`data-reversed`), its
 * position 0 there: `backToTheEnd` and `loadAll` count from its top and don't work with it.
 */
export const NO_ANCHORING = `(() => { const supports = CSS.supports.bind(CSS); CSS.supports = (property, value) => String(property).includes("overflow-anchor") ? false : value === undefined ? supports(property) : supports(property, value); const sheet = new CSSStyleSheet(); sheet.replaceSync("[data-transcript-scroller] { overflow-anchor: none !important; } [data-row-key] { content-visibility: visible !important; }"); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; })()`;

/** Installs `source` before every next document of the page; its id, to remove it. */
export async function beforeLoad(browser: Browser, source: string): Promise<string> {
	const { identifier } = (await browser.call("Page.addScriptToEvaluateOnNewDocument", { source })) as {
		identifier: string;
	};
	return identifier;
}

/**
 * The scroller's state: its position, heights, whether at the end, and the rows drawn (key and top in the viewport).
 */
export type Scrolled = {
	readonly top: number;
	readonly height: number;
	readonly client: number;
	readonly atEnd: boolean;
	readonly rows: readonly { readonly key: string; readonly top: number; readonly height: number }[];
};

/** The scroller's state now. */
export function scrolled(browser: Browser): Promise<Scrolled> {
	return browser.evaluate(`(() => {
		const s = document.querySelector("[data-transcript-scroller]");
		const box = s.getBoundingClientRect();
		const rows = [...s.querySelectorAll("[data-row-key]")].map((e) => {
			const r = e.getBoundingClientRect();
			return { key: e.dataset.rowKey, top: r.top - box.top, height: r.height };
		});
		// Standing on its end (\`data-reversed\`, without the browser's anchoring) its position is 0 at the end.
		const fromEnd = s.dataset.reversed === undefined ? s.scrollHeight - s.clientHeight - s.scrollTop : -s.scrollTop;
		return { top: s.scrollTop, height: s.scrollHeight, client: s.clientHeight, atEnd: fromEnd <= 4, rows };
	})()`);
}

/** Turns the mouse wheel over the scroller by `deltaY` pixels (up when negative), as a reader does. */
export async function wheel(browser: Browser, deltaY: number): Promise<void> {
	const box = await browser.box("[data-transcript-scroller]");
	await browser.call("Input.dispatchMouseEvent", {
		type: "mouseWheel",
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
		deltaX: 0,
		deltaY,
	});
}

/** Waits until the page drew two more frames (what a change shows in, once its data arrived). */
export async function frames(browser: Browser, count = 2): Promise<void> {
	await browser.evaluate(
		`new Promise((resolve) => { let n = ${count}; const next = () => (--n === 0 ? resolve(true) : requestAnimationFrame(next)); requestAnimationFrame(next); })`,
	);
}

/** The top edge's state: `more` (earlier entries to load), `loading`, or `start`; null before the rows show. */
const EDGE = `(document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge ?? null)`;

/** Whether the transcript's first row (its top edge) is drawn and in the scroller's viewport. */
export const EDGE_SHOWN = `(() => {
	const s = document.querySelector("[data-transcript-scroller]");
	const edge = s?.querySelector('[data-row-key="edge"]');
	if (edge == null) return false;
	const top = edge.getBoundingClientRect().top - s.getBoundingClientRect().top;
	return top >= 0 && top < s.clientHeight;
})()`;

/**
 * Loads the whole conversation: unless its start is loaded, leaves following the end (a reader's wheel turn: a script's
 * scroll alone is pinned back to the end), then puts the list at its top until the start is loaded (the list draws more
 * of its rows above as the top nears them, then asks for earlier pages). Each step must arrive (the content grows, or
 * the start shows) within the wait's time, else it throws. It ends at the list's top, its first row in view and the
 * scroll at rest.
 */
export async function loadAll(browser: Browser): Promise<void> {
	if ((await browser.evaluate<string | null>(EDGE)) === "start") return;
	await leaveTheEnd(browser);
	// Hundreds of steps on a long conversation. Watch the layout in the page instead of making several
	// DevTools calls per step, each of which can miss a frame.
	const wait = pending(() => "loading the transcript: the list grows or the start shows");
	try {
		await browser.evaluate(`(async () => {
			const list = document.querySelector("[data-transcript-scroller]");
			while (${EDGE} !== "start") {
				const height = list.scrollHeight;
				list.scrollTop = 0;
				do await new Promise(requestAnimationFrame);
				while (${EDGE} !== "start" && (${EDGE} === "loading" || list.scrollHeight <= height));
			}
			list.scrollTop = 0;
		})()`);
	} finally {
		wait.settle();
	}
	await browser.wait(EDGE_SHOWN);
	await rest(browser);
}

/** Whether the to-end button shows (the transcript is `away` from the end, or the button stays after a press). */
export const TO_END_SHOWN = `document.querySelector("[data-transcript-to-end][data-shown]") !== null`;

/** The to-end button, to click while it shows. */
export const TO_END = "[data-transcript-to-end][data-shown] button";

/**
 * A wheel turn up over the transcript, as a reader's: the list stops following the end (the to-end button shows) and
 * rests.
 */
export async function leaveTheEnd(browser: Browser): Promise<void> {
	await wheel(browser, -300);
	await browser.wait(TO_END_SHOWN);
	await rest(browser);
}

/** Presses the to-end button and waits until its glide reached the end and the button faded out. */
export async function backToTheEnd(browser: Browser): Promise<void> {
	await browser.click(TO_END);
	await browser.wait(`(() => { const s = document.querySelector("[data-transcript-scroller]");
		return s.scrollHeight - s.clientHeight - s.scrollTop <= 4 && !(${TO_END_SHOWN}); })()`);
}

/** Whether the scroller's position stayed the same over three frames. */
const STILL = `new Promise((resolve) => {
	const s = document.querySelector("[data-transcript-scroller]");
	const top = s.scrollTop;
	requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(s.scrollTop === top))));
})`;

/** How many times `rest` looks before a scroll counts as never resting (about 5 s at 60 frames a second). */
const REST_TRIES = 100;

/** Waits until the scroller rests (a wheel turn scrolls smoothly over several frames); throws if it never does. */
export async function rest(browser: Browser): Promise<void> {
	for (let tries = 0; !(await browser.evaluate<boolean>(STILL)); tries++) {
		if (tries === REST_TRIES) throw new Error("the transcript's scroll never came to rest");
	}
}
