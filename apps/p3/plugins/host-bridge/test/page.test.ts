// The host bridge's page side in Chromium (only when asked: `P3_BROWSER_TESTS=1` with `CHROMIUM_BIN`), on p3's real
// server with a copy of the built-in plugins the test edits. The test stands in for the app as the macOS app is one: a
// script that runs before the page's own defines `window.piHost` with the first safe areas and a `piHost` message
// handler (as the Windows app: WebView2's `chrome.webview.postMessage`) that records what the page sends (each message
// checked against the wire format); a change is `window.piHost.safeAreas` set and `pi-host` dispatched. It also counts
// the page's `elementFromPoint` calls.
//
// In a browser the page is left as it is, also one that defines WebView2's channel. The first values are applied before
// the first render, every property from its own value, at the phone's and the desktop's size, light and dark; once the
// page's first contentful paint was reported and the next frame began, it sends its controls and then `ready`, in a
// task after that frame's callbacks; in WebView2 (the Windows app) it sends both through `chrome.webview`; again when
// the page comes back from the back-forward cache, once the app's current values came and two frames began, only once
// when that happens before the first `ready`, and only for the latest of two restores. A change updates the properties
// and the overlay, which fires one `geometrychange`. Malformed values, the first or a change, are ignored and reported,
// the values before them kept. An overlay the page does not let be replaced is reported, the rest works.
//
// The controls: those under the titlebar area, its empty part left free; a link, a role, the outermost `--app-region:
// no-drag`, not a plain element. Followed: a control added, an attribute that shows one after the page settled, a
// control added to a container already over the area (also inside a wrapper of no box), a bar replaced, a resize, a font
// loaded, a scroll and a transition's end, a moved area; with only the body under the area, a scroll of the page. Costs
// nothing: text streaming or a transition ending below the area (no sample, no layout forced per change, also with only
// the body under the area), the same area again, a list unchanged (not sent again); a moving area is sampled once, at
// rest. Clipped to the area and the viewport, both edges, rounded outwards; more than the app takes sent as the whole
// area. An apply of the plugin takes over the current values, the overlay and its listeners, with this code's methods
// and one bridge. Screenshots go to `/tmp/p3-base/shots/` (`P3_SHOTS` names another directory).

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { checkValue, BACKGROUND_CONTEXT as context, until } from "@earendil-works/p3/v1";
import { type TestServer, testServer } from "@earendil-works/p3/v1/testing";
import { within } from "../../../test/until.ts";
import { BROWSER_SKIP, Browser, DESKTOP, PHONE, type Viewport } from "../../chrome/test/browser.ts";
import { MAX_CONTROLS, PageMessage, type Rect, type SafeAreas, VERSION } from "../bridge.ts";

/** The checkout's built-in plugins, which the test copies and edits. */
const BUILT_IN = fileURLToPath(new URL("../../", import.meta.url));

/** Where the screenshots go. */
const SHOTS = process.env.P3_SHOTS ?? "/tmp/p3-base/shots";

/** Safe areas as an app with a `top` px bar and its window buttons at the leading edge gives them for `width`. */
function areas(width: number, top = 52): SafeAreas {
	return {
		version: 1,
		insets: { top, right: 0, bottom: 0, left: 0 },
		titlebarArea: { x: 80, y: 0, width: width - 80, height: top },
		regions: [{ id: "window-controls", x: 19, y: 19, width: 52, height: 14 }],
	};
}

/** The safe-area properties `value` gives, spelled out here (none set: `undefined`). */
function expected(value: SafeAreas | undefined): Record<string, string> {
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
 * How the app's stand-in differs: `webview2`, its handler is WebView2's `chrome.webview` (the Windows app) instead of
 * WebKit's `webkit.messageHandlers.piHost`; `frozenOverlay`, a `navigator.windowControlsOverlay` the page cannot
 * replace.
 */
type AppOptions = {
	readonly webview2?: true;
	readonly frozenOverlay?: true;
	readonly restoredAtRoot?: true;
	readonly valuesAtContentfulPaint?: unknown;
};

/**
 * The app's stand-in, run before the page's scripts: `window.piHost` with `first` (none in a browser), the handler
 * recording the page's messages in `__sent` (for `ready` also whether a frame began after the first contentful paint
 * was reported, whether it came in a task after that frame's callbacks, right after `hello` and a report of the controls
 * sampled in that task, whether they were sampled and reported since the root got content, and the frames begun so far, in `__ready`), the frames begun in
 * `__frames` (and at the first contentful paint, `__contentfulAt`), and the page's `elementFromPoint` calls counted in
 * `__points`. With `restoredAtRoot` the page is restored from the back-forward cache (`pageshow`, persisted) when its
 * root gets content, before its first `ready`; with `valuesAtContentfulPaint` the app sends those values as a change
 * when the first contentful paint is reported (noting the frame in `__changedAt`), while the first wait still runs.
 */
function appScript(first: unknown, options: AppOptions = {}): string {
	return `(() => {
		window.__sent = [];
		window.__ready = [];
		window.__points = 0;
		window.__frames = 0;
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
			window.piHost.safeAreas = valuesAtContentfulPaint;
			dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "safe-areas", safeAreas: valuesAtContentfulPaint } }));
		}).observe({ type: "paint", buffered: true });
		let controlsAt = -1;
		let pointsAtRoot = Infinity;
		let reportedSinceRoot = false;
		const sample = Document.prototype.elementFromPoint;
		let sampledAt;
		let helloAt;
		Document.prototype.elementFromPoint = function (...args) { window.__points++; sampledAt = { frames: window.__frames, inFrame }; return sample.apply(this, args); };
		const record = (message) => {
			window.__sent.push(JSON.parse(JSON.stringify(message)));
			const before = window.__sent.at(-2);
			if (message.kind === "controls" && pointsAtRoot !== Infinity) reportedSinceRoot = true;
			if (message.kind === "controls") controlsAt = window.__frames;
			if (message.kind === "hello") helloAt = { frames: window.__frames, inFrame };
			if (message.kind === "ready") window.__ready.push({ contentful: window.__frames > window.__contentfulAt, afterFrame: !inFrame, controlsFirst: before?.kind === "controls" && controlsAt === window.__frames && sampledAt?.frames === window.__frames && sampledAt?.inFrame === false, helloFirst: window.__sent.at(-3)?.kind === "hello" && helloAt?.frames === window.__frames && helloAt?.inFrame === false, sampled: window.__points > pointsAtRoot, reported: reportedSinceRoot, frames: window.__frames });
		};
		if (${options.webview2 === true}) (window.chrome ??= {}).webview = { postMessage: record };
		else window.webkit = { messageHandlers: { piHost: { postMessage: record } } };
		if (${options.frozenOverlay === true}) Object.defineProperty(navigator, "windowControlsOverlay", { value: Object.freeze({}), configurable: false });
		const first = ${JSON.stringify(first)};
		if (first !== undefined) window.piHost = { safeAreas: first };
		new MutationObserver((_, observer) => {
			if (document.getElementById("root")?.firstElementChild == null) return;
			window.__atFirstRender = document.documentElement.style.getPropertyValue("--safe-area-inset-top");
			pointsAtRoot = window.__points;
			observer.disconnect();
			if (${options.restoredAtRoot === true}) dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
		}).observe(document, { subtree: true, childList: true });
	})()`;
}

/** What an app does for a change: the current value in `window.piHost`, then the message. */
function change(value: unknown): string {
	const json = JSON.stringify(value);
	return `(() => { window.piHost.safeAreas = ${json}; dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "safe-areas", safeAreas: ${json} } })); })()`;
}

/** A page expression: whether `rect` (a page expression) is `r`. */
const isRect = (rect: string, r: Rect) =>
	`(${rect}.x === ${r.x} && ${rect}.y === ${r.y} && ${rect}.width === ${r.width} && ${rect}.height === ${r.height})`;

/** A page expression: the controls the page sent last. */
const LAST_CONTROLS = `window.__sent.filter((m) => m.kind === "controls").at(-1)?.controls`;

/**
 * A page expression awaiting a page timer longer than a sample waits: the page's timers fire in deadline order, so any
 * sample asked for before it has run when it resolves.
 */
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
			`(() => { const o = navigator.windowControlsOverlay; const r = o.getTitlebarAreaRect(); return { emulated: o.emulated === true, visible: o.visible, rect: { x: r.x, y: r.y, width: r.width, height: r.height } }; })()`,
		);

	/** Waits until the page sent `ready` `count` times. */
	const ready = (count = 1) =>
		browser.wait(`window.__sent.filter((message) => message.kind === "ready").length === ${count}`);

	/** What the stand-in recorded at each `ready`. */
	const readies = () =>
		browser.evaluate<
			{
				contentful: boolean;
				afterFrame: boolean;
				controlsFirst: boolean;
				helloFirst: boolean;
				sampled: boolean;
				reported: boolean;
				frames: number;
			}[]
		>("window.__ready");

	/**
	 * What a `ready` must be: after a frame begun since the first contentful paint, in a task, `hello` and its controls
	 * just before, in that task's frame.
	 */
	const READY = {
		contentful: true,
		afterFrame: true,
		controlsFirst: true,
		helloFirst: true,
		sampled: true,
		reported: true,
	};

	/** Waits until `count` more frames began. */
	const frames = async (count: number) => {
		const now = await browser.evaluate<number>("window.__frames");
		await browser.wait(`window.__frames >= ${now + count}`);
	};

	/** Sends the app's values `value` as a change, noting the frame it came in (`__changedAt`). */
	const changeNoted = (value: SafeAreas) => browser.evaluate(`window.__changedAt = window.__frames; ${change(value)}`);

	/** Waits until the controls sent last satisfy `holds` (a page expression over `controls`). */
	const controls = (holds: string) =>
		browser.wait(`(() => { const controls = ${LAST_CONTROLS}; return controls !== undefined && (${holds}); })()`);

	/** Adds the element `make` makes (a page expression) to the page, fixed, styled with `css`. */
	const place = (make: string, css: string, parent = "document.body") =>
		browser.evaluate(
			`(() => { const e = ${make}; e.style.cssText = ${JSON.stringify(`position: fixed; z-index: 99999; ${css}`)}; ${parent}.append(e); })()`,
		);

	/** Waits until the page settled: every sample asked for so far has run. */
	const settled = () => browser.evaluate(SETTLED);

	describe("in a browser", () => {
		const pages = [
			["a page", {}],
			["one that defines WebView2's channel", { webview2: true }],
		] as const;
		for (const [page, app] of pages) {
			it(`leaves ${page} as it is: no bridge, no properties, the browser's own overlay, no messages`, async () => {
				await open(undefined, DESKTOP, app);
				assert.equal(await listeners("pi-host"), 0);
				assert.deepEqual(await set(), expected(undefined));
				// Chromium's own overlay, which WebView2's page has too: the first values replace it.
				assert.equal(
					await browser.evaluate("navigator.windowControlsOverlay instanceof WindowControlsOverlay"),
					true,
				);
				assert.deepEqual(await sent(), []);
			});
		}
	});

	describe("the first values", () => {
		for (const viewport of [PHONE, DESKTOP]) {
			const size = viewport.phone ? "phone" : "desktop";
			it(`are applied before the first render, each property from its own value, at the ${size}'s size, light and dark`, async () => {
				const first: SafeAreas = { ...areas(viewport.width), insets: { top: 52, right: 4, bottom: 6, left: 2 } };
				await open(first, viewport);
				await ready();
				assert.equal(await browser.evaluate("window.__atFirstRender"), "52px");
				assert.deepEqual(await set(), expected(first));
				assert.deepEqual(await overlay(), { emulated: true, visible: true, rect: first.titlebarArea });
				await browser.screenshot(join(SHOTS, `40-host-bridge-${size}.png`));
				await browser.colorScheme("dark");
				await browser.screenshot(join(SHOTS, `40-host-bridge-${size}-dark.png`));
				assert.deepEqual(await set(), expected(first));
				await browser.colorScheme("light");
			});
		}

		it("come after hello and are followed, once the first contentful paint was reported and the next frame began, by its controls, then ready", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			// The bridge said hello first, before anything else, and again right before its controls and ready.
			assert.deepEqual((await sent())[0], { kind: "hello", version: VERSION });
			const kinds = (await sent()).map((m) => m.kind);
			assert.deepEqual(kinds.slice(-3), ["hello", "controls", "ready"]);
			assert.deepEqual(
				(await readies()).map(({ frames: _, ...at }) => at),
				[READY],
			);
		});
	});

	describe("in WebView2 (the Windows app)", () => {
		it("sends its controls, then ready, through chrome.webview", async () => {
			await open(areas(DESKTOP.width), DESKTOP, { webview2: true });
			await ready();
			await sent();
			assert.deepEqual(
				(await readies()).map(({ frames: _, ...at }) => at),
				[READY],
			);
		});
	});

	describe("a page restored from the back-forward cache", () => {
		it("says hello and ready again once the app's current values came and two frames began, its controls reported between, changed or not", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(`dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }))`);
			await browser.evaluate(`dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))`);
			// Nothing before the app's values: a page sampled with the values it was left with would report old controls.
			await settled();
			assert.equal((await sent()).filter((m) => m.kind === "ready").length, 1);
			assert.equal(
				(await sent()).filter((m) => m.kind === "hello").length,
				2,
				"at its start and with its first ready",
			);
			const before = (await sent()).length;
			// The same values as before: the controls are the same, and the app (which had another page's) gets them.
			await changeNoted(areas(DESKTOP.width));
			await ready(2);
			assert.deepEqual(
				(await sent()).slice(before).map((m) => m.kind),
				["hello", "controls", "ready"],
			);
			// The frame with the values painted, then the next one begun.
			const changedAt = await browser.evaluate<number>("window.__changedAt");
			assert.ok((await readies())[1]!.frames - changedAt >= 2);
			// The next change is an ordinary one.
			await browser.evaluate(
				change({ ...areas(DESKTOP.width), titlebarArea: { x: 80, y: 0, width: 200, height: 52 } }),
			);
			await settled();
			assert.equal((await sent()).filter((m) => m.kind === "ready").length, 2);
		});

		it("restored during the first wait, says ready once, two frames after the app's values", async () => {
			// The values come later than the first wait's end, and while it still runs.
			for (const late of [true, false]) {
				const values = areas(DESKTOP.width);
				await open(
					values,
					DESKTOP,
					late ? { restoredAtRoot: true } : { restoredAtRoot: true, valuesAtContentfulPaint: values },
				);
				if (late) {
					// Past the first contentful paint and the frame after it: the first wait ended, and said nothing.
					await browser.wait("window.__frames > window.__contentfulAt + 3");
					assert.equal((await sent()).filter((m) => m.kind === "ready").length, 0);
					await changeNoted(values);
				}
				await ready(1);
				const changedAt = await browser.evaluate<number>("window.__changedAt");
				assert.ok((await readies())[0]!.frames - changedAt >= 2, `values late: ${late}`);
				await frames(4);
				assert.equal((await sent()).filter((m) => m.kind === "ready").length, 1, `values late: ${late}`);
			}
		});

		it("restored again before its ready, says ready only for the second restore, two frames after its values", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			// The second restore and its values in the frame after the first one's values: both waits overlap.
			const values = JSON.stringify(areas(DESKTOP.width));
			await browser.evaluate(`(() => {
				const restore = (noted) => {
					dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
					if (noted) window.__changedAt = window.__frames;
					window.piHost.safeAreas = ${values};
					dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "safe-areas", safeAreas: ${values} } }));
				};
				restore(false);
				requestAnimationFrame(() => restore(true));
			})()`);
			await ready(2);
			const changedAt = await browser.evaluate<number>("window.__changedAt");
			assert.ok((await readies())[1]!.frames - changedAt >= 2);
			assert.deepEqual(
				(await readies()).map(({ frames: _, ...at }) => at),
				[READY, READY],
			);
			await frames(4);
			assert.equal((await sent()).filter((m) => m.kind === "ready").length, 2);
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
			const next: SafeAreas = {
				...areas(DESKTOP.width, 76),
				titlebarArea: { x: 80, y: 24, width: 1200, height: 52 },
			};
			await browser.evaluate(change(next));
			assert.deepEqual(await set(), expected(next));
			assert.deepEqual(await overlay(), { emulated: true, visible: true, rect: next.titlebarArea });
			await browser.evaluate(change(next));
			// The bar away: no titlebar area, the overlay not visible.
			const away: SafeAreas = { ...areas(DESKTOP.width, 0), titlebarArea: { x: 0, y: 0, width: 1280, height: 0 } };
			await browser.evaluate(change(away));
			assert.deepEqual(await browser.evaluate("window.__changes"), [
				[24, true],
				[0, false],
			]);
		});
	});

	describe("malformed values", () => {
		it("are ignored and reported, the first and a change, and the values before them kept", async () => {
			await open({ ...areas(DESKTOP.width), version: 2 });
			await ready();
			assert.deepEqual(await set(), expected(undefined));
			assert.equal(await listeners("pi-host"), 1);
			const good = areas(DESKTOP.width, 40);
			await browser.evaluate(change(good));
			assert.deepEqual(await set(), expected(good));
			await browser.evaluate(change({ ...good, insets: { ...good.insets, top: -1 } }));
			assert.deepEqual(await set(), expected(good));
			assert.deepEqual((await overlay()).rect, good.titlebarArea);
			const reports = browser.console.filter((line) => line.includes("host-bridge: "));
			assert.equal(reports.filter((line) => line.includes("malformed first safe areas")).length, 1);
			assert.equal(reports.filter((line) => line.includes("a malformed message from the app")).length, 1);
		});
	});

	describe("an overlay the page does not let be replaced", () => {
		it("is reported, and the properties, the controls and ready still come", async () => {
			const first = areas(DESKTOP.width);
			await open(first, DESKTOP, { frozenOverlay: true });
			await ready();
			assert.deepEqual(await set(), expected(first));
			await controls("controls.length > 0");
			assert.equal(
				browser.console.filter((line) => line.includes("windowControlsOverlay cannot be emulated")).length,
				1,
			);
		});
	});

	describe("the controls", () => {
		it("are the page's controls under the titlebar area, and its empty part is left to drag the window from", async () => {
			await open(areas(DESKTOP.width));
			const menu = await browser.box("[data-person-menu]");
			const inArea = {
				x: Math.floor(menu.x),
				y: Math.floor(menu.y),
				width: Math.ceil(menu.x + menu.width) - Math.floor(menu.x),
				height: Math.ceil(Math.min(menu.y + menu.height, 52)) - Math.floor(menu.y),
			};
			await controls(`controls.some((r) => ${isRect("r", inArea)})`);
			// Every point of the area with nothing clickable under it is in no reported rectangle.
			const covered = await browser.evaluate<number>(`(() => {
				const controls = ${LAST_CONTROLS};
				let covered = 0;
				for (let y = 2; y < 52; y += 4) for (let x = 82; x < 1280; x += 4) {
					const hit = document.elementFromPoint(x, y);
					if (hit.closest("a[href], button, [role], input") !== null) continue;
					if (controls.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)) covered++;
				}
				return covered;
			})()`);
			assert.equal(covered, 0);
		});

		it("count a link, a role and the outermost element marked --app-region: no-drag, not a plain element", async () => {
			await open(areas(DESKTOP.width));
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
			await controls(
				`${isRect("controls.find((r) => r.x === 400)", { x: 400, y: 0, width: 40, height: 30 })} && ${isRect("controls.find((r) => r.x === 460)", { x: 460, y: 0, width: 40, height: 30 })} && controls.some((r) => r.x === 520) && !controls.some((r) => r.x === 600)`,
			);
			// The marked container is one control, not its child the grid also hits.
			const marked = await browser.evaluate<Rect[]>(`${LAST_CONTROLS}.filter((r) => r.x >= 520 && r.x < 580)`);
			assert.deepEqual(marked, [{ x: 520, y: 0, width: 60, height: 30 }]);
		});

		it("follow a control added under the area, an attribute that shows one, a control added to a container over it (also in a wrapper of no box), and a bar replaced", async () => {
			await open(areas(DESKTOP.width));
			await controls("controls.length > 0");
			await place(`document.createElement("button")`, "left: 300px; top: 4px; width: 40px; height: 20px");
			await controls("controls.some((r) => r.x === 300)");
			await place(
				`Object.assign(document.createElement("button"), { hidden: true })`,
				"left: 360px; top: 4px; width: 40px; height: 20px",
			);
			await settled();
			await browser.evaluate("document.body.lastElementChild.hidden = false");
			await controls("controls.some((r) => r.x === 360)");
			// A container already over the area (a toast kept mounted), its close button added later.
			await place(
				`document.createElement("div")`,
				"left: 420px; top: 0; width: 100px; height: 30px; pointer-events: none",
			);
			await settled();
			await browser.evaluate(
				`(() => { const b = document.createElement("button"); b.style.cssText = "pointer-events: auto; margin-left: 40px; width: 40px; height: 20px"; document.body.lastElementChild.append(b); })()`,
			);
			await controls("controls.some((r) => r.x === 460)");
			// A wrapper of no box of its own (`display: contents`) around a control, added to a fresh container.
			await place(
				`document.createElement("div")`,
				"left: 780px; top: 0; width: 100px; height: 30px; pointer-events: none",
			);
			await settled();
			await browser.evaluate(
				`(() => { const w = document.createElement("div"); w.style.display = "contents"; const b = document.createElement("button"); b.style.cssText = "pointer-events: auto; position: fixed; left: 800px; top: 4px; width: 40px; height: 20px"; w.append(b); document.body.lastElementChild.append(w); })()`,
			);
			await controls("controls.some((r) => r.x === 800)");
			// The bar replaced (a whole-page view, a remount): its parent gets a button where the person menu was not.
			const menuX = Math.floor((await browser.box("[data-person-menu]")).x);
			await browser.evaluate(
				`(() => { const bar = document.querySelector("[data-top-bar]"); const parent = bar.parentElement; bar.remove(); const b = document.createElement("button"); b.style.cssText = "position: fixed; left: 700px; top: 4px; width: 40px; height: 20px"; parent.append(b); })()`,
			);
			await controls(`controls.some((r) => r.x === 700) && !controls.some((r) => r.x === ${menuX})`);
		});

		it("follow a resize, a font loaded, a scroll and a transition's end, and a moved area", async () => {
			await open(areas(DESKTOP.width));
			const wide = Math.floor((await browser.box("[data-person-menu]")).x);
			await controls(`controls.some((r) => r.x === ${wide})`);
			await browser.size({ width: 1000, height: 900, phone: false });
			const narrow = Math.floor((await browser.box("[data-person-menu]")).x);
			await controls(`controls.some((r) => r.x === ${narrow}) && !controls.some((r) => r.x === ${wide})`);
			// Moved by a stylesheet, which makes no mutation: a resize, then a font loaded, tell the page.
			await place(
				`Object.assign(document.createElement("button"), { className: "moved" })`,
				"left: 300px; top: 4px; width: 40px; height: 20px",
			);
			await controls("controls.some((r) => r.x === 300)");
			const move = (left: number) =>
				browser.evaluate(
					`(() => { const sheet = new CSSStyleSheet(); sheet.replaceSync(".moved { left: ${left}px !important }"); document.adoptedStyleSheets = [sheet]; })()`,
				);
			await move(320);
			await browser.evaluate("dispatchEvent(new Event('resize'))");
			await controls("controls.some((r) => r.x === 320)");
			await move(340);
			await browser.evaluate("document.fonts.dispatchEvent(new Event('loadingdone'))");
			await controls("controls.some((r) => r.x === 340)");
			// A strip over the area that scrolls a button into view.
			await place(
				`document.createElement("div")`,
				"left: 500px; top: 0; width: 100px; height: 30px; overflow: hidden",
			);
			await browser.evaluate(
				`(() => { const strip = document.body.lastElementChild; const inner = document.createElement("div"); inner.style.cssText = "width: 400px; height: 30px; position: relative"; const b = document.createElement("button"); b.style.cssText = "position: absolute; left: 250px; width: 40px; height: 20px"; inner.append(b); strip.append(inner); })()`,
			);
			await settled();
			await browser.evaluate("document.body.lastElementChild.scrollLeft = 200");
			await controls("controls.some((r) => r.x === 550)");
			// A transition: the sample its start asks for sees it under way; its end is reported.
			await place(
				`Object.assign(document.createElement("button"), { id: "sliding" })`,
				"left: 650px; top: 4px; width: 40px; height: 20px; transition: transform 300ms linear",
			);
			await controls("controls.some((r) => r.x === 650)");
			await browser.evaluate(`document.getElementById("sliding").style.transform = "translateX(100px)"`);
			await controls("controls.some((r) => r.x === 750)");
			await browser.evaluate(change({ ...areas(1000), titlebarArea: { x: 80, y: 0, width: 200, height: 52 } }));
			await controls(`!controls.some((r) => r.x === ${narrow})`);
		});

		it("cost no sample and no forced layout for text streaming below the area or a transition ending there, and send no unchanged list", async () => {
			await open(areas(DESKTOP.width));
			await controls("controls.length > 0");
			await place(`document.createElement("p")`, "left: 0; top: 400px; width: 400px; height: 40px");
			await settled();
			await browser.call("Performance.enable");
			const layouts = async () =>
				(
					(await browser.call("Performance.getMetrics")) as { metrics: { name: string; value: number }[] }
				).metrics.find((metric) => metric.name === "LayoutCount")!.value;
			const layoutsBefore = await layouts();
			const { points, frames } = await browser.evaluate<{ points: number; frames: number }>(`(async () => {
				const points = window.__points;
				let frames = 0;
				let counting = true;
				const count = () => { if (!counting) return; frames++; requestAnimationFrame(count); };
				requestAnimationFrame(count);
				const below = document.body.lastElementChild;
				for (let i = 0; i < 50; i++) {
					below.textContent = "streaming " + i;
					below.append(document.createElement("span"));
					await new Promise((done) => setTimeout(done, 0));
				}
				below.dispatchEvent(new Event("transitionend", { bubbles: true }));
				await ${SETTLED};
				counting = false;
				return { points: window.__points - points, frames };
			})()`);
			assert.equal(points, 0);
			// At most one layout per frame (the page's own), none forced by the bridge for each of the 50 changes.
			assert.ok(
				(await layouts()) - layoutsBefore <= frames + 2,
				`${(await layouts()) - layoutsBefore} layouts, ${frames} frames`,
			);
			// The same area again asks for no sample.
			const same = await browser.evaluate<number>(
				`(async () => { const p = window.__points; ${change(areas(DESKTOP.width))}; await ${SETTLED}; return window.__points - p; })()`,
			);
			assert.equal(same, 0);
			// A sample that finds the same controls sends nothing.
			const before = (await sent()).length;
			await browser.evaluate("dispatchEvent(new Event('resize'))");
			const sampled = await browser.evaluate<number>(
				`(async () => { const p = window.__points; await ${SETTLED}; return window.__points - p; })()`,
			);
			assert.ok(sampled > 0);
			assert.equal((await sent()).length, before);
		});

		it("sample a moving area once, after it came to rest", async () => {
			await open(areas(DESKTOP.width));
			await controls("controls.length > 0");
			await settled();
			// One sample of the area, for scale.
			const one = await browser.evaluate<number>(
				`(async () => { const p = window.__points; dispatchEvent(new Event("resize")); await ${SETTLED}; return window.__points - p; })()`,
			);
			// A window resized for 250 ms, one frame of it every 25 ms: the area changes each time.
			const moving = await browser.evaluate<number>(`(async () => {
				const p = window.__points;
				const at = ${JSON.stringify(areas(DESKTOP.width))};
				for (let i = 0; i < 10; i++) {
					const next = { ...at, titlebarArea: { ...at.titlebarArea, width: at.titlebarArea.width - (i % 2) } };
					window.piHost.safeAreas = next;
					dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "safe-areas", safeAreas: next } }));
					await new Promise((done) => setTimeout(done, 25));
				}
				await ${SETTLED};
				return window.__points - p;
			})()`);
			assert.ok(moving > 0 && moving < 1.5 * one, `${moving} points, one sample ${one}`);
		});

		it("with nothing but the page's body under the area, follow a scroll of the page and cost no sample for streaming", async () => {
			await open(areas(DESKTOP.width));
			await controls("controls.length > 0");
			// The page's root hidden, a tall body with a button below the area that scrolls with it.
			await browser.evaluate(`(() => {
				document.getElementById("root").style.display = "none";
				document.body.style.minHeight = "3000px";
				const b = document.createElement("button");
				b.style.cssText = "position: absolute; left: 300px; top: 100px; width: 40px; height: 20px";
				document.body.append(b);
			})()`);
			await controls("controls.length === 0");
			await place(`document.createElement("p")`, "left: 0; top: 400px; width: 400px; height: 40px");
			await settled();
			const points = await browser.evaluate<number>(`(async () => {
				const points = window.__points;
				const below = document.body.lastElementChild;
				for (let i = 0; i < 20; i++) {
					below.textContent = "streaming " + i;
					await new Promise((done) => setTimeout(done, 0));
				}
				await ${SETTLED};
				return window.__points - points;
			})()`);
			assert.equal(points, 0);
			await browser.evaluate("scrollTo(0, 80)");
			await controls(`controls.some((r) => ${isRect("r", { x: 300, y: 20, width: 40, height: 20 })})`);
		});

		it("are clipped to the area and the viewport, both edges, rounded outwards", async () => {
			await open(areas(DESKTOP.width));
			// The far edge: 2 px of a button in the area, below the grid's last regular row.
			await place(`document.createElement("button")`, "left: 300px; top: 50px; width: 40px; height: 32px");
			await controls(`controls.some((r) => ${isRect("r", { x: 300, y: 50, width: 40, height: 2 })})`);
			// Fractions: the edges are rounded outwards.
			await place(`document.createElement("button")`, "left: 400.4px; top: 4px; width: 40.2px; height: 20px");
			await controls(`controls.some((r) => ${isRect("r", { x: 400, y: 4, width: 41, height: 20 })})`);
			// The near edge: an area below the menu bar, a button reaching 1 px into it.
			await place(`document.createElement("button")`, "left: 500px; top: 0; width: 40px; height: 25px");
			await browser.evaluate(
				change({ ...areas(DESKTOP.width), titlebarArea: { x: 80, y: 24, width: 1200, height: 52 } }),
			);
			await controls(`controls.some((r) => ${isRect("r", { x: 500, y: 24, width: 40, height: 1 })})`);
			// An area larger than the page: one sample of the viewport (1280 x 900 on an 8 px grid, edges included).
			await settled();
			const before = await browser.evaluate<number>("window.__points");
			await browser.evaluate(
				change({ ...areas(DESKTOP.width), titlebarArea: { x: 0, y: 0, width: 100_000, height: 100_000 } }),
			);
			await place(`document.createElement("button")`, "left: 600px; top: 600px; width: 40px; height: 20px");
			await controls("controls.some((r) => r.x === 600 && r.y === 600)");
			const points = (await browser.evaluate<number>("window.__points")) - before;
			assert.ok(points > 0 && points <= 2 * 162 * 114, String(points));
		});

		it("are sent as the whole area when there are more than the app takes", async () => {
			await open(areas(DESKTOP.width));
			await browser.evaluate(`(() => {
				for (let i = 0; i < ${MAX_CONTROLS + 1}; i++) {
					const b = document.createElement("button");
					b.style.cssText = "position: fixed; z-index: 99999; padding: 0; border: 0; width: 8px; height: 8px; left: " + (100 + (i % 140) * 8) + "px; top: " + Math.floor(i / 140) * 8 + "px";
					document.body.append(b);
				}
			})()`);
			await controls(`controls.length === 1 && ${isRect("controls[0]", { x: 80, y: 0, width: 1200, height: 52 })}`);
		});
	});

	describe("an apply of the plugin", () => {
		it("takes over the current values, the overlay and its listeners, with this code's methods and one bridge", async () => {
			await open(areas(DESKTOP.width));
			await ready();
			await browser.evaluate(
				"window.__overlay = navigator.windowControlsOverlay; window.__method = Object.getOwnPropertyDescriptor(window.__overlay, 'getTitlebarAreaRect').value; window.__changes = 0; window.__overlay.addEventListener('geometrychange', () => window.__changes++)",
			);
			const counts = async () =>
				Promise.all([
					listeners("pi-host"),
					listeners("pageshow"),
					listeners("resize"),
					listeners("scroll"),
					listeners("transitionend"),
					listeners("loadingdone", "document.fonts"),
				]);
			const before = await counts();
			const sentBefore = (await sent()).length;
			// A change while no code listens (it came during the apply): the app's current value is the next code's start.
			const current: SafeAreas = {
				...areas(DESKTOP.width, 60),
				titlebarArea: { x: 90, y: 0, width: 1190, height: 60 },
			};
			await browser.evaluate(`window.piHost.safeAreas = ${JSON.stringify(current)}`);
			const file = join(builtIn, "host-bridge", "web.tsx");
			await writeFile(
				file,
				`${await readFile(file, "utf8")}\n(globalThis as { __applied?: boolean }).__applied = true;\n`,
			);
			await until(t.plugins, (state) => state.dirty.length > 0, within("the edit seen", context, 10_000));
			await t.apply(context);
			await browser.wait("window.__applied === true");
			await ready(2);
			// The new code says hello again, at its start and with its ready: the app learns the bridge's version of the
			// code now running.
			assert.equal((await sent()).filter((m) => m.kind === "hello").length, 4);
			assert.deepEqual(await set(), expected(current));
			assert.deepEqual(await counts(), before);
			assert.equal(await browser.evaluate("navigator.windowControlsOverlay === window.__overlay"), true);
			assert.equal(
				await browser.evaluate(
					"Object.getOwnPropertyDescriptor(window.__overlay, 'getTitlebarAreaRect').value !== window.__method",
				),
				true,
			);
			assert.equal(await browser.evaluate("window.__changes"), 1);
			// The new code never says "no controls" on its way in.
			assert.ok((await sent()).slice(sentBefore).every((m) => m.kind !== "controls" || m.controls.length > 0));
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
	});
});
