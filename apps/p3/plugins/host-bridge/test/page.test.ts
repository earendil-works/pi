// The host bridge's page side in an app, in Chromium (only when asked: `P3_BROWSER_TESTS=1` with `CHROMIUM_BIN`), on
// p3's real server with a copy of the built-in plugins the test edits. The test stands in for the app as ERNDL-1474
// has it: a script that runs before the page's own defines the app's channel, WebKit's `piHost` message handler (or
// WebView2's `chrome.webview.postMessage`), which records what the page sends (each message checked against the wire
// format) and answers each page `hello` in this version with the app's `hello`: its current values with the next number
// and its capabilities (`pointer`; `route` when a case asks). A change is `values` with the next number, the app's ask
// after a commit its `hello` again. It also counts the page's `elementFromPoint` calls.
//
// In a browser the page is left as it is. The bridge says `hello` once, first, with its appearance (the system's), and
// its route only to an app that speaks `route`. The app's values are applied, every property from its own value, at the
// phone's and the desktop's size, light and dark; once the page's first contentful paint was reported and the next
// frame began, it sends `ready` with the values' number, in a task after that frame's callbacks; in WebView2 (the
// Windows app) through `chrome.webview`. The app's `hello` is answered the same way once its frame was painted and the
// next one began, also one whose values the page has already (it came late; older values are ignored); a change is not
// answered; a change before the first `ready` or while a `hello` waits is the one the answer says, two frames after
// it; of `hello`s close together only the latest is answered. A page restored from the back-forward cache says `hello`
// again. A change updates the properties and the overlay, which fires one `geometrychange`, reading no declaration
// block to tell a value is there. Malformed values, in the app's `hello` or a change, are ignored and reported, the
// values before them kept, and nothing but `hello` comes without values; a change before a valid `hello` is not applied; a pointer before the app's `hello` is not
// answered. An app's `hello` in another version is ignored quietly: the page stays as it is, with the browser's own
// overlay and its own safe-area properties, says only `hello`, and answers no pointer. An overlay the page does not let
// be replaced is reported, the rest works.
//
// The control under the app's pointer: answered at once with the values' number, nothing before a pointer; a control's
// box, none over the empty part of p3's top bar (which marks itself for dragging), also for each of two free points in
// one task. In a region the page marks for dragging: a link (an image map's area too), a role (one of two tokens too),
// an editable region (plain text too, an SVG in one), a control inside an open shadow root (and one slotted into it,
// plain text too, also through two slots), a `<details>` with the summary the browser draws, a row moved through by
// keys, the outermost `--app-region: no-drag`, not a plain element. Outside one, everything: a scroller, a resize
// handle, a plain element, a point where nothing is hit (the document's scrollbar); a region marked for dragging inside
// one marked no-drag is free again; for a control of no box of its own or a part outside its control's box, the box of
// what was hit. Under a resting pointer, within frames and once per change: an element added and removed, a stylesheet
// switched on and off, the focus, a `:hover`, a transition. One `elementFromPoint` a frame while the pointer is in the
// area, also after many moves, none before it came (text streaming, a resize) or once it left. Answered before the
// first `ready` once the values came. An apply of the plugin takes over the current values (the app's answer to the new
// bridge's `hello`), the overlay and its listeners, with this code's methods and one bridge (the stopped one says `bye`,
// the new one `hello`; one answer about the pointer, none from the stopped one), also when the page put its own overlay
// in the navigator's place since (which stays), and retires the stopped bridge's waiting answer; one that finds no app
// channel any more takes the layout before off (an overlay the page put in place stays); one that brings a bridge of
// another version keeps the layout as it is, says `hello` in its version and takes nothing of this version's app; one
// that removes the bridge has it say `bye` after its last answer, and nothing after it, and gives the page back its own
// layout (its own declarations before the bridge's, those it made since, also only in priority, also those the bridge
// wrote over since, its own navigator property as it was; the emulated overlay's listeners told). A point's mark is read
// once a look, and none for a control. Screenshots go to `/tmp/p3-base/shots/` (`P3_SHOTS` names another directory).

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { checkValue, BACKGROUND_CONTEXT as context, until } from "@earendil-works/p3/v1";
import { type TestServer, testServer } from "@earendil-works/p3/v1/testing";
import { within } from "../../../test/until.ts";
import { BROWSER_SKIP, Browser, DESKTOP, PHONE, type Viewport } from "../../chrome/test/browser.ts";
import { PageMessage, type Point, type Rect, type Values, VERSION } from "../bridge.ts";

/** The checkout's built-in plugins, which the test copies and edits. */
const BUILT_IN = fileURLToPath(new URL("../../", import.meta.url));

/** Where the screenshots go. */
const SHOTS = process.env.P3_SHOTS ?? "/tmp/p3-base/shots";

/** Values as an app with a `top` px bar and its window buttons at the leading edge gives them for `width`. */
function areas(width: number, top = 52): Values {
	return {
		insets: { top, right: 0, bottom: 0, left: 0 },
		titlebarArea: { x: 80, y: 0, width: width - 80, height: top },
		regions: [{ id: "window-controls", x: 19, y: 19, width: 52, height: 14 }],
	};
}

/** The safe-area properties `value` gives, spelled out here (none set: `undefined`). */
function expected(value: Values | undefined): Record<string, string> {
	const px = (n: number | undefined) => (n === undefined ? "" : `${n}px`);
	return {
		"--safe-area-inset-top": px(value?.insets.top),
		"--safe-area-inset-right": px(value?.insets.right),
		"--safe-area-inset-bottom": px(value?.insets.bottom),
		"--safe-area-inset-left": px(value?.insets.left),
		"--titlebar-area-x": px(value?.titlebarArea.x),
		"--titlebar-area-y": px(value?.titlebarArea.y),
		"--titlebar-area-width": px(value?.titlebarArea.width),
		"--titlebar-area-height": px(value?.titlebarArea.height),
	};
}

/**
 * How the app's stand-in differs: `webview2`, its channel is WebView2's `chrome.webview` (the Windows app) instead of
 * WebKit's `webkit.messageHandlers.piHost`; `frozenOverlay`, a `navigator.windowControlsOverlay` the page cannot
 * replace; `version`, the bridge's version its `hello` says (this bridge's when not given); `capabilities`, those its
 * `hello` names (`pointer` when not given); `valuesAtContentfulPaint`, values it sends as a change when the first
 * contentful paint is reported; `pointerAtStart`, a pointer it gives right after its first `hello`.
 */
type AppOptions = {
	readonly webview2?: true;
	readonly frozenOverlay?: true;
	readonly valuesAtContentfulPaint?: unknown;
	readonly version?: number;
	readonly capabilities?: readonly string[];
	readonly pointerAtStart?: Point;
};

/**
 * The app's stand-in, run before the page's scripts (no channel in a browser, `values` `undefined`): its channel records the
 * page's messages in `__sent` (for `ready` also its number, whether a frame began after the first contentful paint was
 * reported, whether it came in a task after that frame's callbacks, and the frames begun so far, in `__ready`), and
 * answers each page `hello` in this version, in a task of its own, with the app's `hello`: its current values
 * (`__current`, at first `values`) with the next number (`__sequence`). The frames begun in `__frames` (and at the first
 * contentful paint, `__contentfulAt`), and the page's `elementFromPoint` calls counted in `__points`.
 */
function appScript(values: unknown, options: AppOptions = {}): string {
	return `(() => {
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
		const valuesAtContentfulPaint = ${JSON.stringify(options.valuesAtContentfulPaint ?? null)};
		new PerformanceObserver((list) => {
			if (list.getEntriesByName("first-contentful-paint").length === 0) return;
			window.__contentfulAt = Math.min(window.__contentfulAt, window.__frames);
			if (valuesAtContentfulPaint === null) return;
			window.__changedAt = window.__frames;
			window.__current = valuesAtContentfulPaint;
			dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "values", version: 1, sequence: ++window.__sequence, values: valuesAtContentfulPaint } }));
		}).observe({ type: "paint", buffered: true });
		const point = Document.prototype.elementFromPoint;
		Document.prototype.elementFromPoint = function (...args) { window.__points++; return point.apply(this, args); };
		window.__told = [];
		let answered = false;
		const pointerAtStart = ${JSON.stringify(options.pointerAtStart ?? null)};
		const record = (message) => {
			// The page's route, which the apps take no part in yet, in \`__told\`, apart from the messages the other cases
			// pin; \`framed.test.ts\` pins its changes.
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
		if (${options.frozenOverlay === true}) Object.defineProperty(navigator, "windowControlsOverlay", { value: Object.freeze({}), configurable: false });
	})()`;
}

/** What an app does for a change: `value` its current values, sent as `values` with the next number. */
function change(value: unknown): string {
	return send("values", value);
}

/** What an app does after a commit: `value` its current values, sent in its `hello` with the next number. */
function show(value: unknown): string {
	return send("hello", value);
}

/** The app's message of `kind` with `value` as its current values, the next number. */
function send(kind: "values" | "hello", value: unknown): string {
	const capabilities = kind === "hello" ? `, capabilities: ["pointer"]` : "";
	return `(() => { window.__current = ${JSON.stringify(value)}; dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "${kind}", version: 1, sequence: ++window.__sequence, values: window.__current${capabilities} } })); })()`;
}

/** A page expression: whether `box` (a page expression) is `r`. */
const isBox = (box: string, r: Rect) =>
	`(${box} !== null && ${box}.x === ${r.x} && ${box}.y === ${r.y} && ${box}.width === ${r.width} && ${box}.height === ${r.height})`;

/** What an app does as the pointer moves in the titlebar area to `at`, or leaves it (`null`): the next number's. */
function pointer(at: Point | null): string {
	return `dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "pointer", version: 1, ask: ++window.__ask, at: ${JSON.stringify(at)} } }))`;
}

/** A page expression: the page's last answer about the pointer. */
const LAST_ANSWER = `window.__sent.filter((m) => m.kind === "pointer").at(-1)`;

/**
 * A page expression: a bar across the top 60 px of the page, marked for dragging (`--app-region: drag`) and above the
 * page's own, made once.
 */
const DRAG_BAR = `(document.getElementById("drag-bar") ?? (() => {
	const bar = document.createElement("div");
	bar.id = "drag-bar";
	bar.style.cssText = "position: fixed; z-index: 99998; left: 0; top: 0; width: 100%; height: 60px; --app-region: drag";
	document.body.append(bar);
	return bar;
})())`;

/** A page expression awaiting a page timer: tasks queued before it, and the frames meanwhile, have run. */
const SETTLED = "new Promise((done) => setTimeout(done, 150))";

describe("the host bridge's page side", { skip: BROWSER_SKIP }, () => {
	let t: TestServer;
	let builtIn: string;
	let browser: Browser;
	let origin: string;
	/** The current stand-in's script, removed before the next. */
	let script: string | undefined;

	before(async () => {
		await mkdir(SHOTS, { recursive: true });
		const dataDir = await mkdtemp(join(tmpdir(), "p3-bridge-"));
		builtIn = join(dataDir, "builtin");
		await cp(BUILT_IN, builtIn, { recursive: true, filter: (path) => basename(path) !== "test" });
		t = await testServer({ dataDir, builtIn }, context);
		origin = `http://127.0.0.1:${t.port}`;
		browser = await Browser.start();
		await browser.signIn(origin, await t.cookie(context));
	});

	after(async () => {
		await browser?.close();
		await t?.close(context);
	});

	/** Opens the page at `viewport` with the app's stand-in giving `first` (a browser when `undefined`). */
	async function open(first: unknown, viewport: Viewport = DESKTOP, app: AppOptions = {}): Promise<void> {
		if (script !== undefined) await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
		({ identifier: script } = (await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: appScript(first, app),
		})) as { identifier: string });
		await browser.size(viewport);
		await browser.open(origin);
		await browser.wait(`document.querySelector("[data-person-menu]") !== null`);
	}

	/** What the page sent its app so far, each message checked against the wire format. */
	async function sent(): Promise<PageMessage[]> {
		const messages = await browser.evaluate<PageMessage[]>("window.__sent");
		for (const message of messages)
			assert.equal(checkValue(PageMessage, message), undefined, JSON.stringify(message));
		return messages;
	}

	/** The listeners of `type` on `on` (a page expression; DevTools' command line API). */
	async function listeners(type: string, on = "window"): Promise<number> {
		const answer = (await browser.call("Runtime.evaluate", {
			expression: `getEventListeners(${on})[${JSON.stringify(type)}]?.length ?? 0`,
			includeCommandLineAPI: true,
			returnByValue: true,
		})) as { readonly result: { readonly value: number } };
		return answer.result.value;
	}

	/** The safe-area properties on `:root`, as the page set them. */
	const set = () =>
		browser.evaluate<Record<string, string>>(
			`Object.fromEntries(${JSON.stringify(Object.keys(expected(undefined)))}.map((name) => [name, document.documentElement.style.getPropertyValue(name)]))`,
		);

	/** The emulated overlay's state. */
	const overlay = () =>
		browser.evaluate<{ emulated: boolean; visible: boolean; rect: Rect }>(
			`(() => { const o = navigator.windowControlsOverlay; const r = o.getTitlebarAreaRect(); return { emulated: !(o instanceof WindowControlsOverlay), visible: o.visible, rect: { x: r.x, y: r.y, width: r.width, height: r.height } }; })()`,
		);

	/** Waits until the page sent `ready` `count` times. */
	const ready = (count = 1) =>
		browser.wait(`window.__sent.filter((message) => message.kind === "ready").length === ${count}`);

	/** What the stand-in recorded at each `ready`. */
	const readies = () =>
		browser.evaluate<
			{
				sequence: number;
				contentful: boolean;
				afterFrame: boolean;
				frames: number;
			}[]
		>("window.__ready");

	/** What a `ready` must be: after a frame begun since the first contentful paint, in a task. */
	const READY = { contentful: true, afterFrame: true };

	/** What the stand-in recorded at each `ready`, without its number and frame. */
	const shapes = async () => (await readies()).map(({ frames: _, sequence: __, ...at }) => at);

	/** Waits until `count` more frames began. */
	const frames = async (count: number) => {
		const now = await browser.evaluate<number>("window.__frames");
		await browser.wait(`window.__frames >= ${now + count}`);
	};

	/** Sends the app's values `value` in its `hello`, noting the frame it came in (`__changedAt`). */
	const showNoted = (value: Values) => browser.evaluate(`window.__changedAt = window.__frames; ${show(value)}`);

	/** How many times the page said `ready`. */
	const readyCount = async () => (await sent()).filter((m) => m.kind === "ready").length;

	/**
	 * Waits until the page's last answer is to the pointer the app gave last and its control satisfies `holds` (a page
	 * expression over `control`, a box or `null`).
	 */
	const answered = (holds: string) =>
		browser.wait(
			`(() => { const a = ${LAST_ANSWER}; if (a === undefined || a.ask !== window.__ask) return false; const control = a.control; return ${holds}; })()`,
		);

	/** The app's pointer moves to `at`, or leaves the area (`null`). */
	const move = (at: Point | null) => browser.evaluate(pointer(at));

	/**
	 * Adds the element `make` makes (a page expression) to the page, fixed, styled with `css`: by default into a bar
	 * the page marks for dragging (`--app-region: drag`, across the top 60 px, its empty parts free), else to
	 * `parent`.
	 */
	const place = (make: string, css: string, parent = DRAG_BAR) =>
		browser.evaluate(
			`(() => { const e = ${make}; e.style.cssText = ${JSON.stringify(`position: fixed; z-index: 99999; ${css}`)}; ${parent}.append(e); })()`,
		);

	/** Waits until the page settled: what it queued so far has run. */
	const settled = () => browser.evaluate(SETTLED);

	describe("in a browser", () => {
		it("leaves a page as it is: no bridge, no properties, the browser's own overlay, no messages", async () => {
			await open(undefined);
			assert.equal(await listeners("pi-host"), 0);
			assert.deepEqual(await set(), expected(undefined));
			assert.equal(await browser.evaluate("navigator.windowControlsOverlay instanceof WindowControlsOverlay"), true);
			assert.deepEqual(await sent(), []);
		});
	});

	describe("the app's values", () => {
		for (const viewport of [PHONE, DESKTOP]) {
			const size = viewport.phone ? "phone" : "desktop";
			it(`are applied once the app answered hello, each property from its own value, at the ${size}'s size, light and dark`, async () => {
				const values: Values = { ...areas(viewport.width), insets: { top: 52, right: 4, bottom: 6, left: 2 } };
				await open(values, viewport);
				await ready();
				assert.deepEqual(await set(), expected(values));
				assert.deepEqual(await overlay(), { emulated: true, visible: true, rect: values.titlebarArea });
				await browser.screenshot(join(SHOTS, `40-host-bridge-${size}.png`));
				await browser.colorScheme("dark");
				await browser.screenshot(join(SHOTS, `40-host-bridge-${size}-dark.png`));
				assert.deepEqual(await set(), expected(values));
				await browser.colorScheme("light");
			});
		}

		it("come after hello, with its appearance, and are followed, once the first contentful paint was reported and the next frame began, by ready with their number", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			assert.deepEqual(await sent(), [
				{ kind: "hello", version: VERSION, appearance: "system" },
				{ kind: "ready", version: VERSION, sequence: 1 },
			]);
			assert.deepEqual(await shapes(), [READY]);
		});

		it("bring the page's route only to an app that speaks route", async () => {
			// Opus, review round 1 of ERNDL-1199: the app transport's route had no case.
			await open(areas(DESKTOP.width));
			await ready();
			assert.deepEqual(await browser.evaluate("window.__told"), []);
			await open(areas(DESKTOP.width), DESKTOP, { capabilities: ["pointer", "route"] });
			await ready();
			const told = await browser.evaluate<PageMessage[]>("window.__told");
			for (const message of told) assert.equal(checkValue(PageMessage, message), undefined, JSON.stringify(message));
			// The address opened: the page moves on from it as it renders (to the person's first workspace).
			assert.deepEqual(told[0], { kind: "route", version: VERSION, key: "/", title: "Pi", entry: "replace" });
		});
	});

	describe("a capability the app does not name", () => {
		it("is not used: no answer about the pointer, no route, a navigate taken quietly as nothing", async () => {
			const consoleBefore = browser.console.length;
			await open(areas(DESKTOP.width), DESKTOP, { capabilities: [] });
			await ready();
			await move({ x: 600, y: 20 });
			const path = await browser.evaluate<string>("location.pathname + location.search");
			await browser.evaluate(
				`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "navigate", version: 1, key: "/me?tab=1", entry: "push" } }))`,
			);
			await frames(4);
			await settled();
			assert.deepEqual(
				(await sent()).map((m) => m.kind),
				["hello", "ready"],
			);
			assert.deepEqual(await browser.evaluate("window.__told"), []);
			assert.equal(await browser.evaluate("location.pathname + location.search"), path);
			assert.deepEqual(
				browser.console.slice(consoleBefore).filter((line) => line.includes("host-bridge: ")),
				[],
			);
		});
	});

	describe("in WebView2 (the Windows app)", () => {
		it("sends hello and ready through chrome.webview", async () => {
			await open(areas(DESKTOP.width), DESKTOP, { webview2: true });
			await ready();
			assert.deepEqual(
				(await sent()).map((m) => m.kind),
				["hello", "ready"],
			);
			assert.deepEqual(await shapes(), [READY]);
		});
	});

	describe("the app's hello", () => {
		it("is answered with ready and its number once its frame is on screen, changed or not, also in a page hidden (bye) and restored (hello again); a change is not", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(change(areas(DESKTOP.width, 60)));
			await frames(4);
			await settled();
			assert.equal(await readyCount(), 1, "a change is not answered");
			// The same values as the page has: the app (which waits for this number) gets ready.
			await showNoted(areas(DESKTOP.width, 60));
			await ready(2);
			// Their frame painted, then the next one begun.
			assert.ok((await readies())[1]!.frames - (await browser.evaluate<number>("window.__changedAt")) >= 2);
			// A page hidden says bye (the app covers it); restored from the back-forward cache it says hello again, which
			// the app answers.
			await browser.evaluate(`dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
			assert.deepEqual((await sent()).at(-1), { kind: "bye", version: VERSION });
			await browser.evaluate(`dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))`);
			await ready(3);
			assert.deepEqual(
				(await readies()).map((at) => at.sequence),
				[1, 3, 4],
			);
			assert.deepEqual((await sent()).filter((m) => m.kind === "hello").length, 2);
			assert.deepEqual(await shapes(), [READY, READY, READY]);
		});

		it("whose values the page has already is answered with the page's (it came late); older values are ignored", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(change(areas(DESKTOP.width, 60)));
			const current = areas(DESKTOP.width, 75);
			await browser.evaluate(change(current));
			// Other values numbered 2 and 1: the app sent them before the ones the page has (they came late), the
			// second as its hello.
			const stale = { ...areas(DESKTOP.width, 40), titlebarArea: { x: 0, y: 0, width: 300, height: 40 } };
			const late = (kind: string, sequence: number) =>
				`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "${kind}", version: 1, sequence: ${sequence}, values: ${JSON.stringify(stale)}${kind === "hello" ? ", capabilities: []" : ""} } }))`;
			await browser.evaluate(late("values", 2));
			await frames(4);
			assert.equal(await readyCount(), 1);
			await browser.evaluate(late("hello", 1));
			await ready(2);
			assert.equal((await readies())[1]!.sequence, 3);
			assert.deepEqual(await set(), expected(current));
			// A change, and the hello sent before it arriving after it, in one task: the answer waits for the change's
			// frame (no answer was owed when it came), then says its number.
			const next = areas(DESKTOP.width, 70);
			await browser.evaluate(`window.__changedAt = window.__frames; ${change(next)}; ${late("hello", 3)}`);
			await ready(3);
			const third = (await readies())[2]!;
			assert.equal(third.sequence, 4);
			assert.ok(third.frames - (await browser.evaluate<number>("window.__changedAt")) >= 2);
			assert.deepEqual(await shapes(), [READY, READY, READY]);
		});

		it("is answered with the latest values: a change before the first ready or while a hello waits, two frames after it", async () => {
			const values = areas(DESKTOP.width);
			await open(values, DESKTOP, { valuesAtContentfulPaint: values });
			await ready(1);
			const [first] = await readies();
			assert.equal(first!.sequence, await browser.evaluate<number>("window.__sequence"));
			assert.ok(first!.frames - (await browser.evaluate<number>("window.__changedAt")) >= 2);
			// A hello, then a change in the next frame: the hello's wait has not ended.
			await browser.evaluate(
				`(() => { ${show(values)}; requestAnimationFrame(() => { window.__changedAt = window.__frames; ${change(values)}; }); })()`,
			);
			await ready(2);
			const second = (await readies())[1]!;
			assert.equal(second.sequence, await browser.evaluate<number>("window.__sequence"));
			assert.ok(second.frames - (await browser.evaluate<number>("window.__changedAt")) >= 2);
			await frames(4);
			assert.equal(await readyCount(), 2);
		});

		it("close together get one ready, for the latest", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(
				`(() => { ${show(areas(DESKTOP.width))}; requestAnimationFrame(() => { ${show(areas(DESKTOP.width))}; }); })()`,
			);
			await ready(2);
			assert.equal((await readies())[1]!.sequence, 3);
			await frames(4);
			await settled();
			assert.equal(await readyCount(), 2);
		});
	});

	describe("a change", () => {
		it("updates the properties and the overlay, which fires one geometrychange; the same values change nothing", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(
				"window.__changes = []; navigator.windowControlsOverlay.addEventListener('geometrychange', (event) => window.__changes.push([event.titlebarAreaRect.y, event.visible]))",
			);
			// Full screen with the bar shown below the menu bar: the bar moved down 24 px.
			const next: Values = {
				...areas(DESKTOP.width, 76),
				titlebarArea: { x: 80, y: 24, width: 1200, height: 52 },
			};
			await browser.evaluate(change(next));
			assert.deepEqual(await set(), expected(next));
			assert.deepEqual(await overlay(), { emulated: true, visible: true, rect: next.titlebarArea });
			await browser.evaluate(change(next));
			// The bar away: no titlebar area, the overlay not visible.
			const away: Values = { ...areas(DESKTOP.width, 0), titlebarArea: { x: 0, y: 0, width: 1280, height: 0 } };
			await browser.evaluate(change(away));
			assert.deepEqual(await browser.evaluate("window.__changes"), [
				[24, true],
				[0, false],
			]);
		});

		it("reads no declaration block to tell a value is there", async () => {
			// Astra, review rounds 14 and 15: walking the root's inline declarations for each property of each update
			// cost far more than the update; a non-empty value is there already.
			await open(areas(DESKTOP.width));
			await ready();
			const walks = await browser.evaluate<number>(`(() => {
				const style = document.documentElement.style;
				const length = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, "length");
				let walks = 0;
				Object.defineProperty(CSSStyleDeclaration.prototype, "length", {
					...length,
					get() {
						if (this === style) walks++;
						return length.get.call(this);
					},
				});
				try {
					${change(areas(DESKTOP.width, 60))};
					return walks;
				} finally {
					Object.defineProperty(CSSStyleDeclaration.prototype, "length", length);
				}
			})()`);
			assert.equal(walks, 0);
		});
	});

	describe("malformed values", () => {
		it("are ignored and reported, in the app's hello and a change, and the values before them kept; a change before a valid hello is not applied", async () => {
			await open({ ...areas(DESKTOP.width), insets: { top: -1, right: 0, bottom: 0, left: 0 } });
			await browser.wait("window.__frames > window.__contentfulAt + 3 && window.__sequence === 1");
			await settled();
			assert.deepEqual(
				await sent(),
				[{ kind: "hello", version: VERSION, appearance: "system" }],
				"no answer or ready without values",
			);
			assert.deepEqual(await set(), expected(undefined));
			assert.equal(await listeners("pi-host"), 1);
			const good = areas(DESKTOP.width, 40);
			// Astra, review of ERNDL-1084's migration: a change before the host's hello (one on its way into a new
			// document) gave the page a layout §4 says it has only after the hello.
			await browser.evaluate(change(good));
			await frames(2);
			assert.deepEqual(await set(), expected(undefined), "a change before a valid hello is not applied");
			await browser.evaluate(show(good));
			await ready();
			assert.deepEqual(await set(), expected(good));
			await browser.evaluate(change({ ...good, insets: { ...good.insets, top: -1 } }));
			assert.deepEqual(await set(), expected(good));
			assert.deepEqual((await overlay()).rect, good.titlebarArea);
			const reports = browser.console.filter((line) => line.includes("host-bridge: "));
			assert.equal(reports.filter((line) => line.includes("a malformed message from the host")).length, 2);
		});

		it("leave a pointer given before them unanswered: the app gives it again after its hello", async () => {
			// ERNDL-1474: a host gives the pointer again after each hello it sends; the page answers none before.
			const good = areas(DESKTOP.width);
			await open({ ...good, insets: { ...good.insets, top: -1 } });
			await browser.wait("window.__sequence === 1");
			await move({ x: 600, y: 20 });
			await frames(4);
			assert.deepEqual(
				(await sent()).map((m) => m.kind),
				["hello"],
			);
			await browser.evaluate(show(good));
			await move({ x: 600, y: 20 });
			await answered("control === null");
		});
	});

	describe("an app's hello in another version", () => {
		it("is ignored quietly: the page stays as it is, its own overlay, and says only hello", async () => {
			const consoleBefore = browser.console.length;
			await open(areas(DESKTOP.width), DESKTOP, { version: 2 });
			await browser.wait("window.__frames > window.__contentfulAt + 3 && window.__sequence === 1");
			// A pointer in the area would be answered, were values in this version there (Astra, review round 1).
			await move({ x: 600, y: 20 });
			await settled();
			assert.deepEqual(await sent(), [{ kind: "hello", version: VERSION, appearance: "system" }]);
			assert.equal(
				await browser.evaluate("navigator.windowControlsOverlay instanceof WindowControlsOverlay"),
				true,
				"Chromium's own overlay",
			);
			assert.deepEqual(await set(), expected(undefined));
			assert.equal(await readyCount(), 0);
			assert.deepEqual(
				browser.console.slice(consoleBefore).filter((line) => line.includes("host-bridge: ")),
				[],
			);
		});

		it("leaves the page's own safe-area properties as they are", async () => {
			// Astra, review round 9: the bridge took off what it never put there.
			const own = (await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `new MutationObserver((_, observer) => {
					if (document.documentElement === null) return;
					document.documentElement.style.setProperty("--titlebar-area-width", "420px");
					observer.disconnect();
				}).observe(document, { childList: true, subtree: true });`,
			})) as { identifier: string };
			try {
				await open(areas(DESKTOP.width), DESKTOP, { version: 2 });
				await browser.wait("window.__frames > window.__contentfulAt + 3 && window.__sequence === 1");
				await settled();
				assert.equal((await set())["--titlebar-area-width"], "420px");
			} finally {
				await browser.call("Page.removeScriptToEvaluateOnNewDocument", own);
			}
		});
	});

	describe("an overlay the page does not let be replaced", () => {
		it("is reported, and the properties, ready and the answers about the pointer still come", async () => {
			const first = areas(DESKTOP.width);
			await open(first, DESKTOP, { frozenOverlay: true });
			await ready();
			assert.deepEqual(await set(), expected(first));
			await move({ x: 600, y: 20 });
			await answered("control === null");
			assert.equal(
				browser.console.filter((line) => line.includes("windowControlsOverlay cannot be emulated")).length,
				1,
			);
		});
	});

	describe("the control under the pointer", () => {
		/** A point of the titlebar area with no control under it, found as the app would not: by asking the page. */
		const emptyPoint = async (): Promise<Point> => {
			const found = await browser.evaluate<Point | null>(`(() => {
				for (let x = 100; x < 1200; x += 20) {
					const hit = document.elementFromPoint(x, 20);
					if (hit !== null && hit.closest("a[href], button, input, [role], [tabindex]") === null) return { x, y: 20 };
				}
				return null;
			})()`);
			assert.ok(found !== null, "an empty point in the bar");
			return found;
		};

		/** How many answers about the pointer the page sent. */
		const answers = async () => (await sent()).filter((m) => m.kind === "pointer").length;

		it("is answered at once for the app's point, with the values' number: a control's box, none over the bar's empty part", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			assert.equal(await answers(), 0, "nothing before the app's pointer");
			const menu = await browser.box("[data-person-menu]");
			const at = { x: Math.round(menu.x + menu.width / 2), y: Math.round(menu.y + menu.height / 2) };
			const box = {
				x: Math.floor(menu.x),
				y: Math.floor(menu.y),
				width: Math.ceil(menu.x + menu.width) - Math.floor(menu.x),
				height: Math.ceil(menu.y + menu.height) - Math.floor(menu.y),
			};
			await move(at);
			await answered(isBox("control", box));
			const empty = await emptyPoint();
			await move(empty);
			await answered("control === null");
			const answer = () => browser.evaluate(LAST_ANSWER);
			const ask = await browser.evaluate<number>("window.__ask");
			assert.deepEqual(await answer(), { kind: "pointer", version: VERSION, sequence: 1, ask, control: null });
			// Values changed meanwhile: the answers say their number.
			await browser.evaluate(change(areas(DESKTOP.width)));
			await move(at);
			await answered("control !== null");
			assert.equal(((await answer()) as { sequence: number }).sequence, 2);
			// Two free points in one task: each is answered, the second though its answer is the first's (opus, astra,
			// review round 4: else the window drags only from the first free point the pointer lands on).
			const second = { x: empty.x, y: empty.y + 1 };
			const before = await answers();
			await browser.evaluate(`${pointer(empty)}; ${pointer(second)}`);
			await answered("control === null");
			const lastTwo = (await sent()).filter((m) => m.kind === "pointer").slice(before);
			const last = await browser.evaluate<number>("window.__ask");
			assert.deepEqual(
				lastTwo.map((m) => m.kind === "pointer" && m.ask),
				[last - 1, last],
			);
		});

		it("is a link, a role, an editable region, a control inside an open shadow root, or the outermost element marked --app-region: no-drag, not a plain element", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await place(
				`Object.assign(document.createElement("a"), { href: "#" })`,
				"left: 400px; top: 0; width: 40px; height: 30px",
			);
			await place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "button"); return e; })()`,
				"left: 460px; top: 0; width: 40px; height: 30px",
			);
			await place(
				`(() => { const e = document.createElement("div"); const child = document.createElement("span"); child.style.cssText = "display: block; width: 20px; height: 20px"; e.append(child); return e; })()`,
				"left: 520px; top: 0; width: 60px; height: 30px; --app-region: no-drag",
			);
			await place(
				`document.createElement("div")`,
				"left: 600px; top: 0; width: 40px; height: 30px; background: red",
			);
			// Astra, review round 4: a plain-text editor, and a button the document's hit test gives as its shadow
			// host.
			await place(
				`(() => { const e = document.createElement("div"); e.setAttribute("contenteditable", "plaintext-only"); e.append(document.createElement("span")); e.firstChild.textContent = "edit"; return e; })()`,
				"left: 660px; top: 0; width: 60px; height: 30px",
			);
			await place(
				`(() => { const host = document.createElement("div"); const b = document.createElement("button"); b.style.cssText = "position: absolute; left: 10px; top: 0; width: 30px; height: 30px; padding: 0; border: 0"; host.attachShadow({ mode: "open" }).append(b); return host; })()`,
				"left: 740px; top: 0; width: 60px; height: 30px",
			);
			await place(
				`(() => { const host = document.createElement("div"); host.setAttribute("role", "button"); const inner = document.createElement("span"); inner.style.cssText = "display: block; width: 40px; height: 30px"; host.attachShadow({ mode: "open" }).append(inner); return host; })()`,
				"left: 820px; top: 0; width: 40px; height: 30px; padding: 0; border: 0",
			);
			await place(
				`(() => { const host = document.createElement("div"); const b = document.createElement("button"); b.style.cssText = "display: block; width: 40px; height: 30px; padding: 0; border: 0"; b.append(document.createElement("slot")); host.attachShadow({ mode: "open" }).append(b); const label = document.createElement("span"); label.textContent = "go"; label.style.cssText = "display: block; width: 40px; height: 30px"; host.append(label); return host; })()`,
				"left: 880px; top: 0; width: 40px; height: 30px",
			);
			await place(
				`(() => { const e = document.createElement("div"); e.contentEditable = "true"; e.innerHTML = '<svg width="40" height="30" style="display: block"><rect width="40" height="30" fill="gray"/></svg>'; return e; })()`,
				"left: 940px; top: 0; width: 40px; height: 30px",
			);
			await place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "menuitemcheckbox"); e.tabIndex = -1; return e; })()`,
				"left: 1000px; top: 0; width: 40px; height: 30px",
			);
			// Astra, review round 6: plain text slotted straight into a shadow root's button (Chromium hits the host,
			// also in the root), a `<details>` with the summary the browser draws, an image map's area, a role of two
			// tokens.
			await place(
				`(() => { const host = document.createElement("div"); host.textContent = "Open"; const b = document.createElement("button"); b.style.cssText = "display: block; width: 30px; height: 30px; padding: 0; border: 0"; b.append(document.createElement("slot")); host.attachShadow({ mode: "open" }).append(b); return host; })()`,
				"left: 1060px; top: 0; width: 30px; height: 30px",
			);
			await place(`document.createElement("details")`, "left: 1105px; top: 0; width: 30px; height: 30px; margin: 0");
			await place(
				`(() => { const e = document.createElement("div"); e.innerHTML = '<img usemap="#bar-map" width="30" height="30" style="display: block" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2230%22 height=%2230%22/%3E"><map name="bar-map"><area shape="rect" coords="0,0,30,30" href="#"></map>'; return e; })()`,
				"left: 1150px; top: 0; width: 30px; height: 30px",
			);
			await place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "switch checkbox"); e.tabIndex = -1; return e; })()`,
				"left: 1195px; top: 0; width: 30px; height: 30px",
			);
			// Astra, review round 13: a role in another case, which the browser reads as that role.
			await place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "Button"); e.tabIndex = -1; return e; })()`,
				"left: 1240px; top: 0; width: 30px; height: 30px",
			);
			const cases = [
				[410, { x: 400, y: 0, width: 40, height: 30 }],
				[470, { x: 460, y: 0, width: 40, height: 30 }],
				// The marked container, not its child the point is on.
				[525, { x: 520, y: 0, width: 60, height: 30 }],
				[610, null],
				[670, { x: 660, y: 0, width: 60, height: 30 }],
				[760, { x: 750, y: 0, width: 30, height: 30 }],
				[745, null],
				// A role whose own shadow root holds what is hit: its control is the host.
				[830, { x: 820, y: 0, width: 40, height: 30 }],
				// Astra, review round 5: a label slotted into a shadow root's button; an SVG in an editable region; a
				// row of a menu moved through by keys.
				[890, { x: 880, y: 0, width: 40, height: 30 }],
				[950, { x: 940, y: 0, width: 40, height: 30 }],
				[1010, { x: 1000, y: 0, width: 40, height: 30 }],
				[1065, { x: 1060, y: 0, width: 30, height: 30 }],
				[1110, { x: 1105, y: 0, width: 30, height: 30 }],
				// An area's box is the browser's to say: a control at least.
				[1160, "area"],
				[1200, { x: 1195, y: 0, width: 30, height: 30 }],
				[1245, { x: 1240, y: 0, width: 30, height: 30 }],
			] as const;
			for (const [x, box] of cases) {
				await move({ x, y: 10 });
				await answered(
					box === null ? "control === null" : box === "area" ? "control !== null" : isBox("control", box),
				);
			}
		});

		it("is whatever the page has not marked for dragging: a scroller, a resize handle, a plain element, where nothing is hit", async () => {
			// Opus and Astra, review round 8 (owner: the window drags only where the page marks it): a scroller's
			// scrollbar, a resize handle and the document's scrollbar are no elements the page can tell apart.
			await open(areas(DESKTOP.width));
			await ready();
			// A strip scrolling across the bar, a resizable box and a plain element, none in a marked region.
			await browser.evaluate(`(() => {
				const strip = document.createElement("div");
				strip.style.cssText = "position: fixed; z-index: 99999; left: 400px; top: 0; width: 200px; height: 40px; overflow-x: scroll";
				strip.append(Object.assign(document.createElement("div"), { style: "width: 1000px; height: 10px" }));
				const box = document.createElement("div");
				box.style.cssText = "position: fixed; z-index: 99999; left: 620px; top: 0; width: 100px; height: 36px; resize: both; overflow: hidden";
				const plain = document.createElement("div");
				plain.style.cssText = "position: fixed; z-index: 99999; left: 740px; top: 0; width: 40px; height: 30px";
				document.body.append(strip, box, plain);
			})()`);
			const cases = [
				[500, { x: 400, y: 0, width: 200, height: 40 }],
				[715, { x: 620, y: 0, width: 100, height: 36 }],
				[750, { x: 740, y: 0, width: 40, height: 30 }],
			] as const;
			for (const [x, box] of cases) {
				await move({ x, y: 20 });
				await answered(isBox("control", box));
			}
			// Where the page's hit test finds nothing (the document's scrollbar): a dot at the point.
			const right = await browser.evaluate<number>("document.documentElement.clientWidth");
			await move({ x: right + 4, y: 20 });
			await answered(isBox("control", { x: right + 4, y: 20, width: 1, height: 1 }));
			// Marked for dragging inside a region marked no-drag: free again.
			await place(
				`(() => { const e = document.createElement("div"); const inner = document.createElement("div"); inner.style.cssText = "width: 40px; height: 30px; --app-region: drag"; e.append(inner); return e; })()`,
				"left: 800px; top: 0; width: 80px; height: 30px; --app-region: no-drag",
			);
			await move({ x: 810, y: 10 });
			await answered("control === null");
			await move({ x: 860, y: 10 });
			await answered(isBox("control", { x: 800, y: 0, width: 80, height: 30 }));
		});

		it("reads a point's mark once a look, and none for a control", async () => {
			// Opus and Astra, review round 10.
			await open(areas(DESKTOP.width));
			await ready();
			await place(
				`Object.assign(document.createElement("div"), { id: "marked" })`,
				"left: 400px; top: 0; width: 100px; height: 30px; --app-region: no-drag",
			);
			await place(
				`Object.assign(document.createElement("button"), { id: "control" })`,
				"left: 520px; top: 0; width: 40px; height: 30px; --app-region: no-drag",
			);
			const reads = await browser.evaluate<number[]>(`(() => {
				const marked = document.getElementById("marked");
				const control = document.getElementById("control");
				const style = window.getComputedStyle;
				const reads = [0, 0];
				window.getComputedStyle = (element, ...rest) => {
					if (element === marked) reads[0]++;
					if (element === control) reads[1]++;
					return style(element, ...rest);
				};
				try {
					${pointer({ x: 410, y: 15 })};
					${pointer({ x: 530, y: 15 })};
				} finally {
					window.getComputedStyle = style;
				}
				return reads;
			})()`);
			assert.deepEqual(reads, [1, 0], "once for a marked element, none for a control (Astra, review round 11)");
		});

		it("is the button text passed through two slots is in, the hit test going to each shadow root once", async () => {
			// Astra, review round 7: the inner root's hit is the outer host, and the walk went back there for good.
			await open(areas(DESKTOP.width));
			await ready();
			await place(
				`(() => { const host = document.createElement("div"); host.textContent = "Open"; const outer = host.attachShadow({ mode: "open" }); outer.innerHTML = "<x-inner><slot></slot></x-inner>"; outer.firstElementChild.attachShadow({ mode: "open" }).innerHTML = '<button style="display: block; width: 50px; height: 30px; padding: 0; border: 0"><slot></slot></button>'; return host; })()`,
				"left: 400px; top: 0; width: 50px; height: 30px",
			);
			// A root looked in twice throws, rather than hang the test.
			await browser.evaluate(`(() => {
				const look = ShadowRoot.prototype.elementFromPoint;
				const seen = new Set();
				ShadowRoot.prototype.elementFromPoint = function (x, y) {
					if (seen.has(this)) throw new Error("a shadow root looked in twice");
					seen.add(this);
					return look.call(this, x, y);
				};
				try {
					${pointer({ x: 415, y: 15 })};
				} finally {
					ShadowRoot.prototype.elementFromPoint = look;
				}
			})()`);
			assert.notEqual(await browser.evaluate(`${LAST_ANSWER}.control`), null);
		});

		it("is, for a control of no box of its own or a part outside its control's box, the box of what was hit", async () => {
			// Astra, review rounds 2 and 3: a link of `display: contents` around two spans; a link's badge outside it.
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(`(() => {
				const link = Object.assign(document.createElement("a"), { href: "#" });
				link.style.display = "contents";
				for (const left of [400, 500]) {
					const span = document.createElement("span");
					span.style.cssText = "position: fixed; z-index: 99999; top: 4px; width: 40px; height: 24px; left: " + left + "px";
					link.append(span);
				}
				document.body.append(link);
				const badged = Object.assign(document.createElement("a"), { href: "#" });
				badged.style.cssText = "position: fixed; z-index: 99999; left: 600px; top: 4px; width: 40px; height: 24px";
				const badge = document.createElement("span");
				badge.style.cssText = "position: absolute; left: 44px; top: 0; width: 10px; height: 10px";
				badged.append(badge);
				document.body.append(badged);
			})()`);
			const cases = [
				[410, { x: 400, y: 4, width: 40, height: 24 }],
				[470, null],
				[520, { x: 500, y: 4, width: 40, height: 24 }],
				[648, { x: 644, y: 4, width: 10, height: 10 }],
			] as const;
			for (const [x, box] of cases) {
				await move({ x, y: 8 });
				await answered(box === null ? "control === null" : isBox("control", box));
			}
		});

		it("follows within frames whatever changes under a resting pointer, answering only a change", async () => {
			// Review rounds 1 to 3 (astra, opus): an element added, a stylesheet switched on, the focus, a :hover, a
			// transition; none of them tells the page with a new pointer.
			await open(areas(DESKTOP.width));
			await ready();
			const at = { x: 420, y: 16 };
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
			await move(at);
			await answered("control === null");
			const box = isBox("control", { x: 400, y: 4, width: 50, height: 24 });
			// Added, then removed.
			await place(
				`Object.assign(document.createElement("button"), { id: "added" })`,
				"left: 400px; top: 4px; width: 50px; height: 24px",
			);
			await answered(box);
			await browser.evaluate(`document.getElementById("added").remove()`);
			await answered("control === null");
			// A stylesheet switched on: no element changes (Chord switches a plugin's new stylesheet on this way).
			await browser.evaluate(`(() => {
				const sheet = new CSSStyleSheet({ media: "not all" });
				sheet.replaceSync("#styled { display: block !important }");
				document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
				window.__sheet = sheet;
				const b = Object.assign(document.createElement("button"), { id: "styled" });
				b.style.cssText = "display: none; position: fixed; z-index: 99999; left: 400px; top: 4px; width: 50px; height: 24px";
				document.body.append(b);
			})()`);
			await settled();
			const before = await answers();
			await browser.evaluate(`window.__sheet.media.mediaText = "all"`);
			await answered(box);
			await browser.evaluate(`window.__sheet.media.mediaText = "not all"`);
			await answered("control === null");
			await frames(5);
			assert.equal((await answers()) - before, 2, "one answer for each change, none for the frames after");
			// The focus elsewhere shows a button under the pointer (`:focus-within`).
			await browser.evaluate(`(() => {
				const bar = document.createElement("div");
				bar.id = "focusing";
				bar.style.cssText = "position: fixed; z-index: 99999; left: 300px; top: 4px; width: 200px; height: 24px; pointer-events: none";
				const field = document.createElement("input");
				field.style.cssText = "position: absolute; left: 0; width: 60px; pointer-events: auto";
				const clear = document.createElement("button");
				clear.style.cssText = "position: absolute; left: 100px; width: 50px; height: 24px; pointer-events: auto";
				bar.append(field, clear);
				const sheet = new CSSStyleSheet();
				sheet.replaceSync("#focusing:not(:focus-within) button { visibility: hidden }");
				document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
				document.body.append(bar);
			})()`);
			await settled();
			await answered("control === null");
			await browser.evaluate(`document.querySelector("#focusing input").focus()`);
			await answered(box);
			await browser.evaluate(`document.getElementById("focusing").remove()`);
			await answered("control === null");
			// A :hover of the element under the pointer shows a button there.
			await browser.evaluate(`(() => {
				const toolbar = document.createElement("div");
				toolbar.id = "toolbar";
				toolbar.style.cssText = "position: fixed; z-index: 99999; left: 400px; top: 4px; width: 180px; height: 24px";
				const b = document.createElement("button");
				b.style.cssText = "width: 50px; height: 24px; padding: 0; border: 0";
				toolbar.append(b);
				const sheet = new CSSStyleSheet();
				sheet.replaceSync("#toolbar:not(:hover) button { visibility: hidden }");
				document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
				document.body.append(toolbar);
			})()`);
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x + 1, y: at.y });
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
			await answered(box);
			await browser.evaluate(`document.getElementById("toolbar").remove()`);
			await answered("control === null");
			// A transition brings a button under it.
			await place(
				`Object.assign(document.createElement("button"), { id: "sliding" })`,
				"left: 400px; top: 200px; width: 50px; height: 24px; transition: transform 300ms linear",
			);
			await settled();
			await browser.evaluate(`document.getElementById("sliding").style.transform = "translateY(-196px)"`);
			await answered(box);
		});

		it("costs one look a frame while the pointer is in the area, and none before it came or once it left", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await settled();
			// Text streaming and a resize with no pointer in the area.
			const idle = await browser.evaluate<number>(`(async () => {
				const points = window.__points;
				const below = document.createElement("p");
				document.body.append(below);
				for (let i = 0; i < 50; i++) {
					below.textContent = "streaming " + i;
					await new Promise((done) => setTimeout(done, 0));
				}
				dispatchEvent(new Event("resize"));
				await ${SETTLED};
				return window.__points - points;
			})()`);
			assert.equal(idle, 0);
			const at = await emptyPoint();
			// Many moves before it rests: still one look a frame (opus, review round 4: each move started a loop).
			for (let i = 0; i < 10; i++) await move({ x: at.x, y: at.y + (i % 2) });
			await move(at);
			const resting = await browser.evaluate<{ points: number; frames: number }>(`(async () => {
				const points = window.__points;
				const frames = window.__frames;
				await new Promise((done) => setTimeout(done, 300));
				return { points: window.__points - points, frames: window.__frames - frames };
			})()`);
			assert.ok(
				resting.points >= resting.frames - 1 && resting.points <= resting.frames + 2,
				JSON.stringify(resting),
			);
			await move(null);
			const left = await browser.evaluate<number>(
				`(async () => { const p = window.__points; await ${SETTLED}; return window.__points - p; })()`,
			);
			assert.equal(left, 0);
		});

		it("is answered no more once the app's next hello does not name pointer, also for a resting pointer", async () => {
			// Astra, review of ERNDL-1084's migration, round 30: the resting pointer's looks went on after the
			// capability was withdrawn, and a change under it was answered.
			await open(areas(DESKTOP.width));
			await ready();
			await place(
				`Object.assign(document.createElement("button"), { id: "resting" })`,
				"left: 590px; top: 10px; width: 20px; height: 20px",
			);
			await move({ x: 600, y: 20 });
			await answered("control !== null");
			await browser.evaluate(
				`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "hello", version: 1, sequence: ++window.__sequence, values: window.__current, capabilities: [] } }))`,
			);
			await ready(2);
			const before = await answers();
			await browser.evaluate(`document.getElementById("resting").remove()`);
			await frames(4);
			await settled();
			assert.equal(await answers(), before, "no answer after the capability went");
		});

		it("is answered before the first ready once the values came", async () => {
			// An app may give the resting pointer right after its hello (ERNDL-1474: again after each hello it sends).
			await open(areas(DESKTOP.width), DESKTOP, { pointerAtStart: { x: 600, y: 20 } });
			await ready();
			const kinds = (await sent()).map((m) => m.kind);
			assert.ok(kinds.indexOf("pointer") >= 0 && kinds.indexOf("pointer") < kinds.indexOf("ready"), kinds.join());
		});
	});

	describe("an apply of the plugin", () => {
		it("keeps the overlay installed, and the page's own put in the navigator's place since", async () => {
			// Opus and Astra, review round 11: the next code looked for the overlay on the navigator, made a new one
			// over the page's own, and the installed overlay's listeners heard nothing more.
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(`(() => {
				window.__changes = 0;
				navigator.windowControlsOverlay.addEventListener("geometrychange", () => window.__changes++);
				Object.defineProperty(navigator, "windowControlsOverlay", { value: (window.__own = {}), configurable: true });
			})()`);
			const file = join(builtIn, "host-bridge", "web.tsx");
			await writeFile(
				file,
				`${await readFile(file, "utf8")}\n(globalThis as { __kept?: boolean }).__kept = true;\n`,
			);
			await until(t.plugins, (state) => state.dirty.length > 0, within("the edit seen", context, 10_000));
			await t.apply(context);
			await browser.wait("window.__kept === true");
			await ready(2);
			await browser.evaluate(change(areas(DESKTOP.width, 60)));
			assert.equal(await browser.evaluate("navigator.windowControlsOverlay === window.__own"), true);
			assert.equal(await browser.evaluate("window.__changes"), 1);
		});

		it("retires the stopped bridge's waiting answer", async () => {
			// Astra, ready review.
			await open(areas(DESKTOP.width));
			await ready();
			// Hold the frame the bridge waits for after a show: a cancelled wait never runs it.
			await browser.evaluate(`(() => {
				const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
				window.requestAnimationFrame = (callback) => { window.__held = callback; return -427662; };
				window.cancelAnimationFrame = (id) => { if (id === -427662) window.__held = undefined; else cancel(id); };
				${show(areas(DESKTOP.width))};
				window.requestAnimationFrame = request;
			})()`);
			assert.equal(await browser.evaluate("typeof window.__held"), "function");
			const file = join(builtIn, "host-bridge", "web.tsx");
			await writeFile(
				file,
				`${await readFile(file, "utf8")}\n(globalThis as { __stopApply?: boolean }).__stopApply = true;\n`,
			);
			await until(t.plugins, (state) => state.dirty.length > 0, within("the edit seen", context, 10_000));
			await t.apply(context);
			await browser.wait("window.__stopApply === true");
			await ready(2);
			await browser.evaluate("window.__held?.()");
			await frames(4);
			assert.deepEqual(
				(await readies()).map((at) => at.sequence),
				[1, 3],
			);
		});

		it("takes over the current values, the overlay and its listeners, with this code's methods and one bridge", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(
				"window.__overlay = navigator.windowControlsOverlay; window.__method = Object.getOwnPropertyDescriptor(window.__overlay, 'getTitlebarAreaRect').value; window.__changes = 0; window.__overlay.addEventListener('geometrychange', () => window.__changes++)",
			);
			const before = await listeners("pi-host");
			// The pointer resting in the area: the stopped bridge stops answering it.
			const at = { x: 600, y: 20 };
			await move(at);
			await answered("true");
			// A change while no code listens (it came during the apply): the app's current values answer the next code's
			// hello.
			const current: Values = {
				...areas(DESKTOP.width, 60),
				titlebarArea: { x: 90, y: 0, width: 1190, height: 60 },
			};
			await browser.evaluate(`window.__current = ${JSON.stringify(current)}`);
			const file = join(builtIn, "host-bridge", "web.tsx");
			await writeFile(
				file,
				`${await readFile(file, "utf8")}\n(globalThis as { __applied?: boolean }).__applied = true;\n`,
			);
			await until(t.plugins, (state) => state.dirty.length > 0, within("the edit seen", context, 10_000));
			await t.apply(context);
			await browser.wait("window.__applied === true");
			// The new code says hello, and answers the app's hello with its number.
			await ready(2);
			assert.equal((await readies())[1]!.sequence, await browser.evaluate<number>("window.__sequence"));
			// The stopped code said bye, the new code hello at its start: the app learns the bridge's version of the
			// code now running, and asks it about the pointer.
			assert.deepEqual(
				(await sent()).filter((m) => m.kind === "hello" || m.kind === "bye").map((m) => m.kind),
				["hello", "bye", "hello"],
			);
			assert.deepEqual(await set(), expected(current));
			assert.equal(await listeners("pi-host"), before);
			assert.equal(await browser.evaluate("navigator.windowControlsOverlay === window.__overlay"), true);
			assert.equal(
				await browser.evaluate(
					"Object.getOwnPropertyDescriptor(window.__overlay, 'getTitlebarAreaRect').value !== window.__method",
				),
				true,
			);
			assert.equal(await browser.evaluate("window.__changes"), 1);
			// The new code's hello: the app gives it the resting pointer again (its own number); one bridge answers it,
			// once.
			const answersBefore = (await sent()).filter((m) => m.kind === "pointer").length;
			await place(`document.createElement("button")`, "left: 590px; top: 10px; width: 20px; height: 20px");
			await move(at);
			await answered("control !== null");
			await settled();
			assert.equal((await sent()).filter((m) => m.kind === "pointer").length - answersBefore, 1);
			const next = areas(DESKTOP.width, 52);
			await browser.evaluate(change(next));
			assert.deepEqual(await set(), expected(next));
			assert.deepEqual(await overlay(), { emulated: true, visible: true, rect: next.titlebarArea });
			assert.equal(await browser.evaluate("window.__changes"), 2);
			assert.deepEqual(t.errors, []);
			assert.deepEqual(
				browser.console.filter((line) => line.includes("uncaught")),
				[],
			);
		});

		it("that finds no app channel any more takes the layout before off", async () => {
			// Astra, review round 9: the new code returned early and left the one before's layout for good.
			await open(areas(DESKTOP.width));
			await ready();
			// The page's own overlay put in the navigator's place since: it stays (Astra, review round 11).
			await browser.evaluate(
				`window.webkit = undefined; Object.defineProperty(navigator, "windowControlsOverlay", { value: (window.__own = {}), configurable: true })`,
			);
			const file = join(builtIn, "host-bridge", "web.tsx");
			await writeFile(
				file,
				`${await readFile(file, "utf8")}\n(globalThis as { __replaced?: boolean }).__replaced = true;\n`,
			);
			await until(t.plugins, (state) => state.dirty.length > 0, within("the edit seen", context, 10_000));
			await t.apply(context);
			await browser.wait("window.__replaced === true");
			assert.deepEqual(await set(), expected(undefined));
			assert.equal(await browser.evaluate("navigator.windowControlsOverlay === window.__own"), true);
		});

		it("that brings a bridge of another version keeps the layout as it is, says hello in its version and takes nothing of the app's", async () => {
			// ERNDL-1474: the app covers a page whose hello is of another version; the layout stays until an app of the
			// bridge's version answers (Astra, review round 8, pinned the layout given back instead before).
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(`(() => {
				window.__visible = navigator.windowControlsOverlay.visible;
				navigator.windowControlsOverlay.addEventListener("geometrychange", (event) => { window.__visible = event.visible; });
			})()`);
			assert.equal(await browser.evaluate("window.__visible"), true);
			const file = join(builtIn, "host-bridge", "bridge.ts");
			const source = await readFile(file, "utf8");
			const apply = async (code: string) => {
				await writeFile(file, code);
				await until(t.plugins, (state) => state.dirty.length > 0, within("the edit seen", context, 10_000));
				await t.apply(context);
			};
			await apply(source.replace("export const VERSION = 1;", "export const VERSION = 2;"));
			await browser.wait(`window.__sent.at(-1)?.kind === "hello" && window.__sent.at(-1).version === 2`);
			await settled();
			assert.deepEqual(await set(), expected(areas(DESKTOP.width)));
			assert.equal(await browser.evaluate("window.__visible"), true);
			assert.equal(
				await browser.evaluate(`window.__sent.filter((m) => m.kind === "ready").length`),
				1,
				"nothing taken of this version's app",
			);
			// Back to this version: the page takes the app's values again.
			await apply(source);
			await ready(2);
			assert.deepEqual(await set(), expected(areas(DESKTOP.width)));
		});

		it("that removes the bridge says bye after its last answer, and nothing after it, and gives the page back its own layout", async () => {
			// Astra, review round 6: else the app keeps a removed bridge's last free answer for good; round 7: else the
			// removed bridge's last values kept the page's top bar laid out for a window size gone since; rounds 10 and
			// 11: the page's own declaration and navigator property before the bridge's were lost.
			const own = (await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.__before = {};
				window.__beforeGet = () => window.__before;
				Object.defineProperty(navigator, "windowControlsOverlay", { get: window.__beforeGet, enumerable: true, configurable: true });
				new MutationObserver((_, observer) => {
					if (document.documentElement === null) return;
					document.documentElement.style.setProperty("--titlebar-area-width", "420px", "important");
					// An empty custom property: there all the same, no var() fallback for it (Astra, review round 13).
					document.documentElement.style.cssText += "; --safe-area-inset-bottom: !important; padding-bottom: var(--safe-area-inset-bottom, 13px);";
					observer.disconnect();
				}).observe(document, { childList: true, subtree: true });`,
			})) as { identifier: string };
			await open(areas(DESKTOP.width));
			await browser.call("Page.removeScriptToEvaluateOnNewDocument", own);
			await ready();
			await move({ x: 420, y: 16 });
			await answered("control === null");
			// The emulated overlay's listener; declarations of the page's own since, in the bridge's place, one changed
			// only in its priority (Astra, review round 11).
			await browser.evaluate(`(() => {
				navigator.windowControlsOverlay.addEventListener("geometrychange", (event) => { window.__visible = event.visible; });
				// One the bridge's next values write over (Astra, review round 12).
				document.documentElement.style.setProperty("--titlebar-area-height", "33px", "important");
			})()`);
			await browser.evaluate(change(areas(DESKTOP.width - 100, 60)));
			// Made after the bridge's last write (Astra, review round 13: the resize had written over these too).
			await browser.evaluate(`(() => {
				document.documentElement.style.setProperty("--safe-area-inset-left", "7px");
				document.documentElement.style.setProperty("--safe-area-inset-right", "0px", "important");
			})()`);
			await rm(join(builtIn, "host-bridge"), { recursive: true });
			await until(t.plugins, (state) => state.dirty.length > 0, within("the removal seen", context, 10_000));
			await t.apply(context);
			await browser.wait(`window.__sent.at(-1)?.kind === "bye"`);
			assert.equal(await listeners("pi-host"), 0);
			await place(`document.createElement("button")`, "left: 400px; top: 4px; width: 50px; height: 24px");
			await frames(5);
			assert.deepEqual((await sent()).at(-1), { kind: "bye", version: VERSION });
			assert.deepEqual(await set(), {
				...expected(undefined),
				"--titlebar-area-width": "420px",
				"--safe-area-inset-left": "7px",
				"--safe-area-inset-right": "0px",
				"--titlebar-area-height": "33px",
			});
			const priority = (name: string) =>
				browser.evaluate(`document.documentElement.style.getPropertyPriority(${JSON.stringify(name)})`);
			assert.equal(await priority("--titlebar-area-width"), "important");
			assert.equal(await priority("--safe-area-inset-right"), "important");
			assert.equal(await priority("--titlebar-area-height"), "important");
			assert.equal(await priority("--safe-area-inset-bottom"), "important");
			assert.equal(
				await browser.evaluate(`Array.from(document.documentElement.style).includes("--titlebar-area-x")`),
				false,
				"one the page never declared has no declaration again (Astra, review round 14)",
			);
			assert.equal(await browser.evaluate("getComputedStyle(document.documentElement).paddingBottom"), "0px");
			assert.equal(await browser.evaluate("window.__visible"), false, "the emulated overlay's listeners told");
			assert.equal(await browser.evaluate("navigator.windowControlsOverlay === window.__before"), true);
			assert.equal(
				await browser.evaluate(
					`Object.getOwnPropertyDescriptor(navigator, "windowControlsOverlay").get === window.__beforeGet`,
				),
				true,
				"the page's own property as it was, a getter (Astra, review round 12)",
			);
		});
	});
});
