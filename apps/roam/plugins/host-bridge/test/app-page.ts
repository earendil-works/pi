// The signed-in page in an app, for the browser suites (`signed-in.test.ts`, `safe-areas.test.ts`, `controls.test.ts`,
// `route.test.ts`, `transport.test.ts`, `web.test.ts`): a script that stands in for the app before the page's own,
// its messages, and the page's answers, on the Pi of `test-pi.ts`.

import assert from "node:assert/strict";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { PageMessage, type Point, type Rect, type Values } from "../spec/schemas.ts";
import type { TestPi } from "./test-pi.ts";

/** Values as an app with a `top` px bar and its window buttons at the leading edge gives them for `width`. */
export function areas(width: number, top = 52): Values {
	return {
		insets: { top, right: 0, bottom: 0, left: 0 },
		titlebarArea: { x: 80, y: 0, width: width - 80, height: top },
		regions: [{ id: "window-controls", x: 19, y: 19, width: 52, height: 14 }],
	};
}

/** The safe-area properties `value` gives, spelled out here (none set: `undefined`). */
export function expected(value: Values | undefined): Record<string, string> {
	const px = (n: number | undefined) => (n === undefined ? "" : `${n}px`);
	return {
		"--safe-area-inset-top": px(value?.insets.top),
		"--safe-area-inset-right": px(value?.insets.right),
		"--safe-area-inset-bottom": px(value?.insets.bottom),
		"--safe-area-inset-left": px(value?.insets.left),
		"--titlebar-area-x": px(value?.titlebarArea.x),
		"--titlebar-area-y": px(value?.titlebarArea.y),
		"--titlebar-area-width":
			value?.titlebarAreaInsetRight === undefined
				? px(value?.titlebarArea.width)
				: `calc(100vw - ${value.titlebarArea.x}px - ${value.titlebarAreaInsetRight}px)`,
		"--titlebar-area-height": px(value?.titlebarArea.height),
	};
}

/**
 * How the app's stand-in differs: `webview2`, its channel is WebView2's `chrome.webview` (the Windows app) instead of
 * WebKit's `webkit.messageHandlers.piHost`; `version`, the bridge's version its `hello` says (this bridge's when not
 * given); `capabilities`, those its `hello` names (`pointer` when not given); `pointerAtStart`, a pointer it gives
 * right after its first `hello`.
 */
export type AppOptions = {
	readonly webview2?: true;
	readonly version?: number;
	readonly capabilities?: readonly string[];
	readonly pointerAtStart?: Point;
};

/**
 * The app's stand-in, run before the page's scripts (no channel in a browser, `values` `undefined`): its channel
 * records the page's messages in `__sent` (for `ready` also its number, whether a frame began after the first
 * contentful paint was reported, whether it came in a task after that frame's callbacks, and the frames begun so far,
 * in `__ready`), and answers each page `hello` in this version, in a task of its own, with the app's `hello`: its
 * current values (`__current`, at first `values`) with the next number (`__sequence`). The frames begun in `__frames`
 * (and at the first contentful paint, `__contentfulAt`), and the page's `elementFromPoint` calls counted in `__points`.
 */
export function appScript(values: unknown, options: AppOptions = {}): string {
	return `(() => {
		// The app's channel is its top document's; a frame of it is the framed tests'.
		if (window !== top) return;
		window.__sent = [];
		window.__ready = [];
		window.__points = 0;
		window.__frames = 0;
		window.__sequence = 0;
		window.__ask = 0;
		window.__current = ${JSON.stringify(values)};
		// True from a frame's callbacks until the task after them: a message sent then is not after the frame's paint.
		let inFrame = false;
		const frame = () => {
			window.__frames++;
			inFrame = true;
			setTimeout(() => { inFrame = false; }, 0);
			requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
		window.__contentfulAt = Infinity;
		new PerformanceObserver((list) => {
			if (list.getEntriesByName("first-contentful-paint").length === 0) return;
			window.__contentfulAt = Math.min(window.__contentfulAt, window.__frames);
		}).observe({ type: "paint", buffered: true });
		const point = Document.prototype.elementFromPoint;
		Document.prototype.elementFromPoint = function (...args) { window.__points++; return point.apply(this, args); };
		window.__told = [];
		let answered = false;
		const pointerAtStart = ${JSON.stringify(options.pointerAtStart ?? null)};
		const record = (message) => {
			// The page's route, which the apps take no part in yet, in \`__told\`, apart from the messages the other
			// cases pin; \`route.test.ts\` pins its changes.
			if (message.kind === "route") return void window.__told.push(JSON.parse(JSON.stringify(message)));
			window.__sent.push(JSON.parse(JSON.stringify(message)));
			if (message.kind === "ready") window.__ready.push({ sequence: message.sequence, contentful: window.__frames > window.__contentfulAt, afterFrame: !inFrame, frames: window.__frames });
			if (message.kind !== "hello" || message.version !== 1) return;
			const detail = { kind: "hello", version: ${options.version ?? 1}, sequence: ++window.__sequence, values: window.__current, capabilities: ${JSON.stringify(options.capabilities ?? ["pointer"])} };
			setTimeout(() => {
				dispatchEvent(new CustomEvent("pi-host", { detail }));
				if (answered || pointerAtStart === null) return;
				answered = true;
				dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "pointer", version: 1, ask: ++window.__ask, at: pointerAtStart } }));
			}, 0);
		};
		if (${values === undefined}) return;
		if (${options.webview2 === true}) (window.chrome ??= {}).webview = { postMessage: record };
		else window.webkit = { messageHandlers: { piHost: { postMessage: record } } };
	})()`;
}

/** What an app does for a change: `value` its current values, sent as `values` with the next number. */
export function change(value: unknown): string {
	return send("values", value);
}

/** What an app does after a commit: `value` its current values, sent in its `hello` with the next number. */
export function show(value: unknown): string {
	return send("hello", value);
}

/** The app's message of `kind` with `value` as its current values, the next number. */
function send(kind: "values" | "hello", value: unknown): string {
	const capabilities = kind === "hello" ? `, capabilities: ["pointer"]` : "";
	return `(() => { window.__current = ${JSON.stringify(value)}; dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "${kind}", version: 1, sequence: ++window.__sequence, values: window.__current${capabilities} } })); })()`;
}

/** A page expression: whether `box` (a page expression) is `r`. */
export const isBox = (box: string, r: Rect) =>
	`(${box} !== null && ${box}.x === ${r.x} && ${box}.y === ${r.y} && ${box}.width === ${r.width} && ${box}.height === ${r.height})`;

/** What an app does as the pointer moves in the titlebar area to `at`, or leaves it (`null`): the next number's. */
export function pointer(at: Point | null): string {
	return `dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "pointer", version: 1, ask: ++window.__ask, at: ${JSON.stringify(at)} } }))`;
}

/** A page expression: the page's last answer about the pointer. */
export const LAST_ANSWER = `window.__sent.filter((m) => m.kind === "pointer").at(-1)`;

/**
 * A page expression: a bar across the top 60 px of the page, marked for dragging (`--app-region: drag`) and above the
 * page's own, made once.
 */
export const DRAG_BAR = `(document.getElementById("drag-bar") ?? (() => {
	const bar = document.createElement("div");
	bar.id = "drag-bar";
	bar.style.cssText = "position: fixed; z-index: 99998; left: 0; top: 0; width: 100%; height: 60px; --app-region: drag";
	document.body.append(bar);
	return bar;
})())`;

/**
 * A page expression awaiting a marker queued behind what the page has queued, in the order the page queues its own
 * (`afterFrames`: a frame, a task, a frame, a task), so the page's frame callbacks and the tasks they queued (an answer,
 * a `ready`) have run. Events only, no set time.
 */
export const SETTLED =
	"new Promise((done) => requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(() => setTimeout(done, 0)), 0)))";

/** What a `ready` must be: after a frame begun since the first contentful paint, in a task. */
export const READY = { contentful: true, afterFrame: true };

/** The page of `pi` in the app's stand-in, and what the tests read of it. */
export class AppPage {
	readonly #pi: TestPi;
	/** The current stand-in's script, removed before the next. */
	#script: string | undefined;

	constructor(pi: TestPi) {
		this.#pi = pi;
	}

	get #browser(): Browser {
		return this.#pi.browser;
	}

	/** Opens the page at `viewport` with the app's stand-in giving `first` (a browser when `undefined`). */
	readonly open = async (first: unknown, viewport: Viewport = DESKTOP, app: AppOptions = {}): Promise<void> => {
		const browser = this.#browser;
		if (this.#script !== undefined)
			await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.#script });
		({ identifier: this.#script } = (await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: appScript(first, app),
		})) as { identifier: string });
		await browser.size(viewport);
		await browser.open(this.#pi.origin);
		await browser.wait(`document.querySelector("[data-account]") !== null`);
	};

	/** What the page sent its app so far, each message checked against the wire format. */
	readonly sent = async (): Promise<PageMessage[]> => {
		const messages = await this.#browser.evaluate<PageMessage[]>("window.__sent");
		for (const message of messages)
			assert.equal(checkValue(PageMessage, message), undefined, JSON.stringify(message));
		return messages;
	};

	/** The listeners of `type` on `on` (a page expression; DevTools' command line API). */
	readonly listeners = async (type: string, on = "window"): Promise<number> => {
		const answer = (await this.#browser.call("Runtime.evaluate", {
			expression: `getEventListeners(${on})[${JSON.stringify(type)}]?.length ?? 0`,
			includeCommandLineAPI: true,
			returnByValue: true,
		})) as { readonly result: { readonly value: number } };
		return answer.result.value;
	};

	/** The safe-area properties on `:root`, as the page set them. */
	readonly set = () =>
		this.#browser.evaluate<Record<string, string>>(
			`Object.fromEntries(${JSON.stringify(Object.keys(expected(undefined)))}.map((name) => [name, document.documentElement.style.getPropertyValue(name)]))`,
		);

	/** Waits until the page sent `ready` `count` times. */
	readonly ready = (count = 1) =>
		this.#browser.wait(`window.__sent.filter((message) => message.kind === "ready").length === ${count}`);

	/** What the stand-in recorded at each `ready`. */
	readonly readies = () =>
		this.#browser.evaluate<{ sequence: number; contentful: boolean; afterFrame: boolean; frames: number }[]>(
			"window.__ready",
		);

	/** What the stand-in recorded at each `ready`, without its number and frame. */
	readonly shapes = async () => (await this.readies()).map(({ frames: _, sequence: __, ...at }) => at);

	/** Waits until `count` more frames began. */
	readonly frames = async (count: number) => {
		const now = await this.#browser.evaluate<number>("window.__frames");
		await this.#browser.wait(`window.__frames >= ${now + count}`);
	};

	/** How many answers about the pointer the page sent. */
	readonly answers = async () => (await this.sent()).filter((m) => m.kind === "pointer").length;

	/** How many times the page said `ready`. */
	readonly readyCount = async () => (await this.sent()).filter((m) => m.kind === "ready").length;

	/**
	 * Waits until the page's last answer is to the pointer the app gave last and its control satisfies `holds` (a page
	 * expression over `control`, a box or `null`).
	 */
	readonly answered = (holds: string) =>
		this.#browser.wait(
			`(() => { const a = ${LAST_ANSWER}; if (a === undefined || a.ask !== window.__ask) return false; const control = a.control; return ${holds}; })()`,
		);

	/** The app's pointer moves to `at`, or leaves the area (`null`). */
	readonly move = (at: Point | null) => this.#browser.evaluate(pointer(at));

	/**
	 * Adds the element `make` makes (a page expression) to the page, fixed, styled with `css`: by default into a bar
	 * the page marks for dragging (`--app-region: drag`, across the top 60 px, its empty parts free), else to
	 * `parent`.
	 */
	readonly place = (make: string, css: string, parent = DRAG_BAR) =>
		this.#browser.evaluate(
			`(() => { const e = ${make}; e.style.cssText = ${JSON.stringify(`position: fixed; z-index: 99999; ${css}`)}; ${parent}.append(e); })()`,
		);

	/** Waits until the page settled: what it queued so far has run. */
	readonly settled = () => this.#browser.evaluate(SETTLED);
}
