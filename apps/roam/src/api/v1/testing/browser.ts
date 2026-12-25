// Pi Roam's browser driver for page tests (`/v1/testing`): a headless Chromium (`CHROMIUM_BIN`) over the DevTools
// protocol. One Chromium per test process, each page (`Browser`) in a browser context and window of its own: a page's
// start costs a context (about 60 ms), not a Chromium (300 ms to start, 100 ms to 900 ms to stop). Outside the test
// runner a Chromium lives while a page of it is open, so a script that closed its pages exits. Browser tests run only
// when asked (`PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), never in a plain `npm test`.
//
// Its waits, DevTools calls among them, have no deadline of their own (a deadline races the machine's speed): the
// case's timeout is the hang guard, and a case that times out names the wait it stopped in, with the page's address,
// its console and a screenshot. A closed socket fails every call waiting.

import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, beforeEach, type TestContext } from "node:test";
import { CaseWaits, isTestFile } from "./case-waits.ts";
import { chromiumPath, NO_CHROMIUM } from "./chromium-path.ts";
import { WARNING_LINE } from "./warning-line.ts";

/**
 * The Chromium binary the tests use (`chromium-path.ts`), or `undefined`: Chromium, or a wrapper that exits only once its Chromium did (it
 * passes a SIGTERM on and waits). A profile is removed once no process runs on it (`removeProfile`), which this machine
 * sees of a Chromium it runs, not of one in a VM: there the wrapper's exit is what says it ended.
 */
export const CHROMIUM = chromiumPath();

/** Why the browser tests are skipped, or `false` when they were asked for and have a Chromium. */
export const BROWSER_SKIP: string | false =
	process.env.PI_ROAM_BROWSER_TESTS !== "1"
		? "browser tests run only when asked (PI_ROAM_BROWSER_TESTS=1)"
		: CHROMIUM === undefined
			? NO_CHROMIUM
			: false;

/** How many times slower each page's CPU runs (`npm test -- <file> --slow-pages 6`): 1, as it is, unless asked. */
const SLOWDOWN = Number(process.env.PI_ROAM_PAGE_SLOWDOWN ?? 1);

/** Where screenshots go: `PI_ROAM_SHOTS`, else `/tmp/pi-roam-shots/`. */
export const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";

/** A viewport: a phone (390x844, touch) or a desktop (1280x900). */
export type Viewport = { readonly width: number; readonly height: number; readonly phone: boolean };

/** The phone's viewport. */
export const PHONE: Viewport = { width: 390, height: 844, phone: true };

/** The desktop's viewport. */
export const DESKTOP: Viewport = { width: 1280, height: 900, phone: false };

/** A page expression: the page has painted its next frame. */
export const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";

/**
 * A page expression: the next idle callback. Once frames stopped, Chromium withheld it for seconds to minutes
 * on a quiet page. A timer and a posted message ran without it; the next frame delivered it. Keep asking for
 * frames only until the callback runs.
 */
export const IDLE = `new Promise((done) => {
	let frame;
	const next = () => { frame = requestAnimationFrame(next); };
	requestIdleCallback(() => {
		cancelAnimationFrame(frame);
		done();
	});
	next();
})`;

/** A page expression: two frames, then an idle callback. */
export const PAINTED_AND_IDLE = `${PAINTED}.then(() => ${IDLE})`;

/** A case's timeout report adds the page's state to the first wait on that page. */
type Report = (what: string, tools: DevTools) => Promise<string>;

/** A browser wait under way: what describes it once its case timed out, and what ends it then. */
type Wait = { readonly describe: (report: Report) => Promise<string>; readonly end: AbortController };

/** The browser waits under way in each running case (each leaves its case's set when it settles). */
const waits = new CaseWaits<Wait>();

/**
 * The descriptions of the waits cases stopped in, from their cases' ends until printed: the page's navigations and its
 * close wait for them, so a case's teardown leaves or closes the page only once what it showed was read.
 */
let stopping: Promise<unknown> = Promise.resolve();

// A case that timed out prints the waits it stopped in, each with what the page showed then.
const underTest = isTestFile();
if (underTest) {
	beforeEach((context) => {
		// A hook before each case: its context is the case's. Its signal aborts when the case ended: a timeout's before
		// the case's afterEach hooks, any other end after them. So the description starts at the abort, not in this
		// driver's afterEach: a suite's own afterEach runs before it, and one that fails (a teardown asserting the page
		// logged no error) skips it. At any other end a wait of the case still under way (one it did not await, beside a
		// failure) is described and ended too.
		const test = context as TestContext;
		waits.start(test);
		test.signal.addEventListener(
			"abort",
			() => {
				const stopped = waits.end(test);
				if (stopped.length > 0) stopping = Promise.all([stopping, describeStopped(test.name, stopped)]);
			},
			{ once: true },
		);
	});
	// The next case starts once the descriptions were printed.
	afterEach(() => stopping);
}

/**
 * Prints the waits `stopped` of case `name`, with what the page shows, read while the case's page is still open (its
 * navigations and close wait for `stopping`): a page that does not answer within 10 s (a DevTools call among the waits
 * may be what hung) is said so, a report's bound, not a test's wait. Then the waits end, and with them the case's code
 * after its wait.
 */
async function describeStopped(name: string, stopped: readonly Wait[]): Promise<void> {
	const seen = new Set<DevTools>();
	const report: Report = async (what, tools) => {
		const line = `  ${what}`;
		// A poll may also have a DevTools call in flight. Diagnose their page just once.
		if (tools.pageState === undefined || seen.has(tools)) return line;
		seen.add(tools);
		return `${line} ${await tools.pageState()}`;
	};
	const described = await Promise.all(stopped.map(({ describe }) => describe(report)));
	for (const { end } of stopped) end.abort(new Error("the case ended"));
	console.error(`${name}: stopped waiting in the browser for:\n${described.join("\n")}`);
}

/** Pages `openPage` gave no service worker, so a wait for one fails instead of hanging in `poll`. */
const withoutWorker = new WeakSet<Browser>();

/** The same hint for a direct read of the registration and for a wait (where `poll` retries a failed read). */
function checkWorker(browser: Browser, expression: string): void {
	if (withoutWorker.has(browser) && /\bnavigator\b/.test(expression) && /\bserviceWorker\b/.test(expression))
		throw new Error(
			'Browser: no service worker to wait for. Add // roam-test: service worker (<why>) to the file or pass serviceWorker: "<why>" to openPage.',
		);
}

/** As in a web view without service workers: the page's own feature check skips registration on each load. */
export async function withoutServiceWorker(browser: Browser): Promise<void> {
	await browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: "delete Navigator.prototype.serviceWorker",
		runImmediately: true,
	});
	withoutWorker.add(browser);
}

/** `renewed`'s part inside `Browser`, whose fields it reads. */
let renew: (browser: Browser, origin: string) => Promise<Browser | undefined>;

/** Where Chromium's own extensions run, in every browser context. */
const EXTENSION = "chrome-extension:";

/** The kinds of target that run on without the page that started them. */
const RUNS_ON: ReadonlySet<string> = new Set(["page", "shared_worker", "service_worker"]);

/**
 * One page in a browser context of its own (cookies, storage, cache and permissions its own, as a fresh profile's)
 * and a window of its own, in the test process's Chromium.
 */
export class Browser {
	/** The page's browser context (DevTools' `browserContextId`): a browser-wide call made for this page names it. */
	readonly context: string;
	/** The page's DevTools target (`targetId`). */
	readonly target: string;
	readonly #chromium: Chromium;
	readonly #devtools: DevTools;
	readonly #loaded = new Set<string>();
	/** The origins its frames showed ("null": `about:blank`, a sandboxed frame, which store nothing). */
	readonly #origins = new Set<string>();
	/** Set once `renewed` gave its context to another page: that page closes it. */
	#handedOn = false;
	/** A dialog or crash, from the events the socket already hears: even a timeout report may get no answer then. */
	#blocked: string | undefined;
	#loads = 0;
	#touch = false;
	/** The window's own bars around the page, measured at the start: `size` adds them to the viewport. */
	#bars = { width: 0, height: 0 };
	/** What the page logged, and its uncaught errors, in order. */
	readonly console: string[] = [];
	/**
	 * What the page logged as an error (`console.error`), its uncaught errors and, unless `allowWarnings` was called,
	 * every line `reportWarning` wrote, in order.
	 */
	readonly errors: string[] = [];
	/** Every line `reportWarning` wrote in the page, in order. */
	readonly warnings: string[] = [];
	/** Why this test lets the page warn (`allowWarnings`), if it does. */
	#warningsAllowed: string | undefined;

	private constructor(chromium: Chromium, context: string, target: string, devtools: DevTools) {
		this.#chromium = chromium;
		this.context = context;
		this.target = target;
		this.#devtools = devtools;
		devtools.pageState = () => this.#pageState();
		devtools.onEvent((message) => this.#received(message));
	}

	/**
	 * Opens a page in a new browser context and window of the process's Chromium (`CHROMIUM`; started at the first
	 * page, again once it ended) and attaches to it. Each page emulates focus, as a focused window's has it: some shells
	 * have no focused window, and a page with another tab of its context in front loses it (`document.hasFocus()`, focus
	 * events, `:focus-visible`). The page socket of a Chromium that died closes before its browser socket does, so a
	 * start that met a dying Chromium starts once more, in the next one.
	 */
	static async start(): Promise<Browser> {
		const chromium = await processChromium();
		try {
			return await Browser.#startIn(chromium);
		} catch (error) {
			if (chromium.usable) throw error;
			return Browser.#startIn(await processChromium());
		}
	}

	static {
		renew = async (browser, origin) => {
			await stopping;
			const chromium = browser.#chromium;
			const alone = (await chromium.targetsOf(browser.context)).filter(({ type }) => type === "page").length === 1;
			if (!alone || [...browser.#origins].some((each) => each !== origin && each !== "null")) {
				await browser.close();
				return undefined;
			}
			// The next page first: a context whose last window closes might go with it.
			const next = await Browser.#pageIn(chromium, browser.context);
			try {
				browser.#handedOn = true;
				browser.#devtools.close();
				await chromium.clear(browser.context, next, origin);
				return next;
			} catch (error) {
				await next.close();
				throw error;
			}
		};
	}

	/** A page in a new browser context of `chromium`; the context disposed again when the page fails to start. */
	static async #startIn(chromium: Chromium): Promise<Browser> {
		const context = await chromium.context();
		try {
			return await Browser.#pageIn(chromium, context);
		} catch (error) {
			// The start's own failure is what the caller hears; a context Chromium can't dispose went with Chromium.
			await chromium.closed(context).catch(() => {});
			throw error;
		}
	}

	/** A page in a new window of `chromium`'s browser context `browserContextId`. */
	static async #pageIn(chromium: Chromium, browserContextId: string): Promise<Browser> {
		const { targetId } = (await chromium.devtools.call("Target.createTarget", {
			url: "about:blank",
			browserContextId,
			newWindow: true,
		})) as { readonly targetId: string };
		const page = `ws://127.0.0.1:${chromium.port}/devtools/page/${targetId}`;
		const devtools = await DevTools.open(page, fileEnd.signal);
		const browser = new Browser(chromium, browserContextId, targetId, devtools);
		pageSockets.set(browser, page);
		await browser.call("Page.enable");
		if (SLOWDOWN > 1) await browser.call("Emulation.setCPUThrottlingRate", { rate: SLOWDOWN });
		await browser.call("Runtime.enable");
		await browser.call("Page.setLifecycleEventsEnabled", { enabled: true });
		await browser.call("Emulation.setFocusEmulationEnabled", { enabled: true });
		browser.#bars = await browser.evaluate<{ width: number; height: number }>(
			"({ width: outerWidth - innerWidth, height: outerHeight - innerHeight })",
		);
		return browser;
	}

	/**
	 * One DevTools command to the page, its answer. No deadline of its own (a navigation answers once the server did,
	 * which a loaded machine makes slow): a case that times out names the call among its waits and ends it.
	 */
	call(method: string, params: object = {}): Promise<unknown> {
		return this.#devtools.call(method, params);
	}

	/** What else its browser context holds that can run code: pages it opened, shared and service workers. */
	async others(): Promise<readonly string[]> {
		const targets = await this.#chromium.targetsOf(this.context);
		return targets
			.filter(
				({ type, targetId, url }) => RUNS_ON.has(type) && targetId !== this.target && !url.startsWith(EXTENSION),
			)
			.map(({ type, url }) => `${type} ${url}`);
	}

	/**
	 * One DevTools command to the browser itself, its answer: what names a browser context (`browserContextId`), which
	 * Chromium takes from no page (since 161).
	 */
	callBrowser(method: string, params: object = {}): Promise<unknown> {
		return this.#chromium.devtools.call(method, params);
	}

	/**
	 * Sizes the page as `viewport` (a phone with touch emulated), in a window whose page area is at least the viewport:
	 * the emulated viewport alone leaves the window at headless Chromium's 780x580, and a wheel turn outside the
	 * window's real page area reaches the page as an event but scrolls nothing.
	 */
	async size(viewport: Viewport): Promise<void> {
		const { windowId } = (await this.call("Browser.getWindowForTarget")) as { readonly windowId: number };
		await this.call("Browser.setWindowBounds", {
			windowId,
			bounds: { width: viewport.width + this.#bars.width, height: viewport.height + this.#bars.height },
		});
		await this.call("Emulation.setDeviceMetricsOverride", {
			width: viewport.width,
			height: viewport.height,
			deviceScaleFactor: 1,
			mobile: viewport.phone,
		});
		// Disabling touch restores the machine's pointer settings, not the mouse Chromium started with. Don't
		// disable it on a desktop page. A test of hover after using a phone needs a new page, not just a resize.
		if (viewport.phone !== this.#touch) {
			await this.call("Emulation.setTouchEmulationEnabled", { enabled: viewport.phone });
			this.#touch = viewport.phone;
		}
	}

	/** Makes the page see the system's colour scheme as `scheme`. */
	async colorScheme(scheme: "light" | "dark"): Promise<void> {
		await this.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
	}

	/**
	 * Navigates to `url` and waits for its document. Like every way off the page (`reload`, `back`, `forward`, `close`),
	 * it first lets the description of a case that stopped in a wait read the page (a teardown's `leave`).
	 */
	async open(url: string): Promise<void> {
		await stopping;
		const result = (await this.call("Page.navigate", { url })) as { loaderId?: string; errorText?: string };
		if (result.errorText !== undefined) throw new Error(`Browser: ${url}: ${result.errorText}`);
		const loader = result.loaderId;
		// No loader: a navigation within the document (a fragment), which loads nothing.
		if (loader !== undefined)
			await this.#waiting(`the document of ${url}`, (signal) =>
				poll(() => this.#loaded.has(loader), Boolean, signal),
			);
	}

	/**
	 * Lets the page warn (`reportWarning`) without an error, for `reason`: the test's own (a probe that reads what it
	 * never uses on purpose).
	 */
	allowWarnings(reason: string): void {
		this.#warningsAllowed = reason;
	}

	/**
	 * Leaves the page for `about:blank` and answers the warnings written meanwhile: the page hides (`pagehide`), so
	 * what its mounted components read and never used is reported (`read-tracker.ts`) before the test's last look at
	 * `errors`.
	 */
	async leave(): Promise<readonly string[]> {
		const before = this.warnings.length;
		await this.open("about:blank");
		return this.warnings.slice(before);
	}

	/** Reloads the page and waits for its new document. */
	async reload(): Promise<void> {
		await stopping;
		const before = this.#loads;
		await this.call("Page.reload");
		await this.#waiting("the reloaded document", (signal) => poll(() => this.#loads > before, Boolean, signal));
	}

	/** Goes one entry back in the history, as the browser's Back button (or a phone's back gesture) does. */
	back(): Promise<void> {
		return this.#step(-1);
	}

	/** Goes one entry forward in the history, as the browser's Forward button does. */
	forward(): Promise<void> {
		return this.#step(1);
	}

	/** The page's history: its entries' URLs and which one is shown. */
	async history(): Promise<{ readonly index: number; readonly urls: readonly string[] }> {
		const { currentIndex, entries } = (await this.call("Page.getNavigationHistory")) as {
			readonly currentIndex: number;
			readonly entries: readonly { readonly url: string }[];
		};
		return { index: currentIndex, urls: entries.map(({ url }) => url) };
	}

	/** The value of `expression` in the page (awaited). */
	async evaluate<T>(expression: string): Promise<T> {
		const answer = (await this.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as {
			readonly result: { readonly value: T };
			readonly exceptionDetails?: { readonly exception?: { readonly description?: string } };
		};
		if (answer.exceptionDetails !== undefined) {
			checkWorker(this, expression);
			throw new Error(`Browser: ${answer.exceptionDetails.exception?.description ?? expression}`);
		}
		return answer.result.value;
	}

	/**
	 * Waits until `expression` is truthy in the page. No deadline: a case that times out while it waits names it, the
	 * page's address, its console and a screenshot.
	 */
	async wait(expression: string): Promise<void> {
		checkWorker(this, expression);
		await this.#waiting(expression, (signal) =>
			poll(() => this.evaluate<boolean>(`Boolean(${expression})`), Boolean, signal),
		);
	}

	/** `wait`'s promise, a wait for `what` that a case that timed out names with what the page showed then. */
	#waiting<T>(what: string, wait: (signal: AbortSignal) => Promise<T>): Promise<T> {
		return waiting((report) => report(what, this.#devtools), wait);
	}

	/** Keep each answer even if the next step hangs: a tab behind another can answer but never paint. */
	async #pageState(): Promise<string> {
		const limit = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 10_000).unref());
		// The browser's socket knows the page and its popups even when the page itself cannot answer.
		const targets = Promise.race([this.#chromium.targetsOf(this.context).catch(() => undefined), limit]);
		const at =
			this.#devtools.open && this.#blocked === undefined
				? await Promise.race([this.evaluate<string>("location.pathname").catch(() => undefined), limit])
				: undefined;
		const details: string[] = [];
		if (at === undefined) {
			details.push(this.#blocked ?? (this.#devtools.open ? "the page did not answer" : "DevTools socket closed"));
		} else {
			const shot = join(SHOTS, `failure-${process.pid}-${Date.now()}.png`);
			const image = await Promise.race([
				this.screenshot(shot).then(
					() => shot,
					() => "failed",
				),
				limit,
			]);
			details.push(`at ${at}`, `screenshot ${image ?? "did not answer"}`);
		}
		for (const target of (await targets) ?? []) {
			if (target.type !== "page") continue;
			// A sign-in tab's query and fragment can include the provider's return data.
			const address = target.url.split(/[?#]/, 1)[0];
			if (target.targetId !== this.target) details.push(`another tab open: ${address}`);
			else if (at === undefined) details.unshift(`at ${address}`);
		}
		return `(${details.join(", ")})\n  console:\n${this.console.join("\n")}`;
	}

	/** The text of the first element `selector` matches (`""` when none). */
	text(selector: string): Promise<string> {
		return this.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
	}

	/**
	 * Clicks the first element `selector` matches at its centre, as a mouse would, once it is visible, on top (scrolled
	 * into view first, as a person would scroll to it) and still: at one place twice in a row, as what is drawn above it
	 * a moment later moves it out from under the press.
	 */
	async click(selector: string): Promise<void> {
		const at = JSON.stringify(selector);
		const place =
			`(() => { const e = document.querySelector(${at}); if (e === null || e.disabled) return null;` +
			' e.scrollIntoView({ block: "nearest", inline: "nearest" });' +
			" const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return null;" +
			" const x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);" +
			" return hit !== null && (e === hit || e.contains(hit)) ? { x, y } : null; })()";
		checkWorker(this, place);
		let last: Place | null = null;
		const still = await this.#waiting(`${selector} to stand still, on top, for a click`, (signal) =>
			poll(
				async () => {
					const before = last;
					last = await this.evaluate<Place | null>(place);
					return last !== null && last.x === before?.x && last.y === before.y ? last : undefined;
				},
				(found) => found !== undefined,
				signal,
			),
		);
		// The poll ends with a place only.
		const { x, y } = still!;
		for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
			await this.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
		}
	}

	/** The box of the first element `selector` matches, in the viewport's pixels. */
	box(selector: string): Promise<{ x: number; y: number; width: number; height: number }> {
		return this.evaluate(
			`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`,
		);
	}

	/**
	 * Drags with the mouse from the centre of the first element `selector` matches to (`x`, `y`), in steps; `held`
	 * runs at the end before the button is released (a screenshot of the drop's indicator).
	 */
	async drag(selector: string, x: number, y: number, held?: () => Promise<void>): Promise<void> {
		const from = await this.box(selector);
		const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
		await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...start });
		await this.call("Input.dispatchMouseEvent", {
			type: "mousePressed",
			...start,
			button: "left",
			buttons: 1,
			clickCount: 1,
		});
		for (let step = 1; step <= STEPS; step++) {
			const at = { x: start.x + ((x - start.x) * step) / STEPS, y: start.y + ((y - start.y) * step) / STEPS };
			await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: "left", buttons: 1 });
		}
		await held?.();
		await this.call("Input.dispatchMouseEvent", {
			type: "mouseReleased",
			x,
			y,
			button: "left",
			buttons: 0,
			clickCount: 1,
		});
	}

	/** Swipes one finger from (`x1`, `y1`) to (`x2`, `y2`), in steps (touch emulated: a phone's viewport). */
	async swipe(x1: number, y1: number, x2: number, y2: number): Promise<void> {
		await this.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x1, y: y1 }] });
		for (let step = 1; step <= STEPS; step++) {
			const point = { x: x1 + ((x2 - x1) * step) / STEPS, y: y1 + ((y2 - y1) * step) / STEPS };
			await this.call("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
		}
		await this.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	}

	/** Focuses the first element `selector` matches and types `text` into it. */
	async type(selector: string, text: string): Promise<void> {
		await this.click(selector);
		await this.call("Input.insertText", { text });
	}

	/** Presses Enter in the focused element. */
	enter(): Promise<void> {
		return this.#key({ key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
	}

	/** Presses Escape in the focused element. */
	escape(): Promise<void> {
		return this.#key({ key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	}

	/**
	 * Waits until the first element `selector` matches has finished appearing (no animation or transition runs on it
	 * or inside it, and it is fully opaque) and is on top: the element at its centre is it or inside it.
	 */
	async settled(selector: string): Promise<void> {
		const at = JSON.stringify(selector);
		// One wait for all three: an element still under something fading out (a dialog's backdrop) is not settled; one
		// that stays under something fails the wait, naming it.
		await this.wait(
			`(() => { const e = document.querySelector(${at}); if (e === null || e.getAnimations({ subtree: true }).length > 0` +
				` || getComputedStyle(e).opacity !== "1") return false; const r = e.getBoundingClientRect();` +
				" const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);" +
				" return hit !== null && (e === hit || e.contains(hit)); })()",
		);
	}

	/** Saves a screenshot of the viewport as a PNG at `path` (its directory made if missing). */
	async screenshot(path: string): Promise<void> {
		const { data } = (await this.call("Page.captureScreenshot", { format: "png" })) as { readonly data: string };
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, Buffer.from(data, "base64"));
	}

	/**
	 * Closes the page and its browser context (its window, cookies and storage go with it); the process's Chromium stays
	 * for the next page.
	 */
	async close(): Promise<void> {
		if (this.#handedOn) return;
		await stopping;
		this.#devtools.close();
		await this.#chromium.closed(this.context);
	}

	/** Shows the history entry `delta` away from the current one, if there is one. */
	async #step(delta: number): Promise<void> {
		await stopping;
		const { currentIndex, entries } = (await this.call("Page.getNavigationHistory")) as {
			readonly currentIndex: number;
			readonly entries: readonly { readonly id: number }[];
		};
		const entry = entries[currentIndex + delta];
		if (entry === undefined) throw new Error(`Browser: no history entry ${delta} from the current one`);
		await this.call("Page.navigateToHistoryEntry", { entryId: entry.id });
	}

	/** Presses and releases one key. */
	async #key(key: object): Promise<void> {
		await this.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
		await this.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
	}

	/** A DevTools event of the page. */
	#received(message: Message): void {
		if (message.method === "Page.javascriptDialogOpening") this.#blocked = `paused by ${message.params?.type} dialog`;
		if (message.method === "Page.javascriptDialogClosed" || message.method === "Inspector.targetReloadedAfterCrash")
			this.#blocked = undefined;
		if (message.method === "Inspector.targetCrashed") this.#blocked = "renderer crashed";
		if (message.method === "Page.frameNavigated" && message.params?.frame !== undefined)
			this.#origins.add(new URL(message.params.frame.url).origin);
		if (message.method === "Page.lifecycleEvent" && message.params?.name === "DOMContentLoaded") {
			this.#loads += 1;
			if (message.params.loaderId !== undefined) this.#loaded.add(message.params.loaderId);
		}
		if (message.method === "Runtime.consoleAPICalled") {
			const text = (message.params?.args ?? []).map(argText).join(" ");
			this.console.push(text);
			if (message.params?.type === "error") this.errors.push(text);
			if (message.params?.type === "warning" && WARNING_LINE.test(text)) {
				this.warnings.push(text);
				if (this.#warningsAllowed === undefined) this.errors.push(text);
			}
		}
		if (message.method === "Runtime.exceptionThrown") {
			const text = `uncaught: ${message.params?.exceptionDetails?.exception?.description ?? "?"}`;
			this.console.push(text);
			this.errors.push(text);
		}
	}
}

/**
 * Closes `browser`'s page and answers a new one in its browser context: a window, a document and DevTools sessions of
 * its own, the context cleared of everything a page of `origin` leaves but what the browser keeps of its files (the
 * HTTP cache and V8's compiled code: the point of keeping it). `undefined`, the context disposed, once a page of it
 * showed another origin or a second page of it opened (a tab, a popup): what those stored isn't known. Internal to
 * `/v1/testing` (`kept-servers.ts`).
 */
export function renewed(browser: Browser, origin: string): Promise<Browser | undefined> {
	return renew(browser, origin);
}

/** Each browser's page target's DevTools address, for a second session on the same page (`pageSession`). */
const pageSockets = new WeakMap<Browser, string>();

/** A DevTools session of its own on a page: commands, its events, its close. */
export type PageSession = Pick<DevTools, "call" | "onEvent" | "close">;

/**
 * A second DevTools session on `browser`'s page, beside the driver's (the hot-swap probe's: no `Runtime.enable` there,
 * which keeps what the page logs). Internal to `/v1/testing`: closed by its opener; it ends with the file's tests.
 */
export async function pageSession(browser: Browser): Promise<PageSession> {
	const page = pageSockets.get(browser);
	if (page === undefined) throw new Error("pageSession: the browser has no page target");
	return DevTools.open(page, fileEnd.signal);
}

/**
 * One DevTools socket: commands answered by their ids, events to one listener; a closed socket fails every call
 * waiting.
 */
class DevTools {
	/** On a page's main socket: what the page showed when the case stopped in one of its waits. */
	pageState: (() => Promise<string>) | undefined;
	readonly #socket: WebSocket;
	readonly #pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
	#next = 0;
	#listener: (message: Message) => void = () => {};

	private constructor(socket: WebSocket) {
		this.#socket = socket;
		socket.addEventListener("message", (event) => this.#received(JSON.parse(String(event.data)) as Message));
		// A closed socket answers nothing more: every call still waiting fails, so no test waits for it forever.
		socket.addEventListener("close", () => {
			for (const [id, waiting] of this.#pending) {
				this.#pending.delete(id);
				waiting.reject(new Error("Browser: the DevTools socket closed"));
			}
		});
	}

	/**
	 * Connects to the DevTools socket at `url`, once it is open; the wait ends, the socket closed, when the case timed
	 * out or `ending` aborts (the file's end, or a Chromium that exited while starting).
	 */
	static async open(url: string, ending: AbortSignal): Promise<DevTools> {
		const socket = new WebSocket(url);
		try {
			await waiting(
				async () => `Chromium's DevTools socket (${url})`,
				(signal) =>
					new Promise<void>((resolve, reject) => {
						const ended = AbortSignal.any([signal, ending]);
						if (ended.aborted) return reject(ended.reason);
						const failed = () => reject(new Error("Browser: no DevTools socket"));
						socket.addEventListener("open", () => resolve(), { once: true });
						socket.addEventListener("error", failed, { once: true });
						ended.addEventListener("abort", () => reject(ended.reason), { once: true });
					}),
			);
		} catch (error) {
			socket.close();
			throw error;
		}
		return new DevTools(socket);
	}

	/** Whether the socket still answers. */
	get open(): boolean {
		return this.#socket.readyState === WebSocket.OPEN;
	}

	/** Tells `listener` every event the socket sends (one listener: the page's). */
	onEvent(listener: (message: Message) => void): void {
		this.#listener = listener;
	}

	/** Tells `ended` once the socket closed. */
	onClose(ended: () => void): void {
		this.#socket.addEventListener("close", ended, { once: true });
	}

	/** One command, its answer; a wait of the case (no deadline of its own). */
	call(method: string, params: object): Promise<unknown> {
		// A socket that is closing or closed answers nothing: fail at once.
		if (!this.open) return Promise.reject(new Error(`Browser: ${method}: the DevTools socket closed`));
		const id = ++this.#next;
		return waiting(
			(report) => report(`the DevTools call ${method}`, this),
			(signal) =>
				new Promise((resolve, reject) => {
					signal.addEventListener(
						"abort",
						() => {
							this.#pending.delete(id);
							reject(signal.reason);
						},
						{ once: true },
					);
					this.#pending.set(id, { resolve, reject });
					try {
						this.#socket.send(JSON.stringify({ id, method, params }));
					} catch (error) {
						this.#pending.get(id)?.reject(error as Error);
						this.#pending.delete(id);
					}
				}),
		);
	}

	/** Closes the socket: the calls still waiting fail. */
	close(): void {
		this.#socket.close();
	}

	/** An answer to a command, or an event. */
	#received(message: Message): void {
		if (message.id === undefined) {
			this.#listener(message);
			return;
		}
		const waiting = this.#pending.get(message.id);
		this.#pending.delete(message.id);
		if (message.error !== undefined) waiting?.reject(new Error(`DevTools: ${message.error.message}`));
		else waiting?.resolve(message.result);
	}
}

/**
 * The test process's Chromium: one process for every page of the process, each page in a browser context of its own.
 * Under the test runner it lives until the file's tests end (the driver's root `after` hook below closes it); outside
 * the runner until its last page closed, so a script that closed its pages exits. A process that dies without either (a
 * SIGKILL) leaves its profile (`pi-roam-browser-*`) in the temporary directory: no hook of its own runs then, and
 * `CHROMIUM_BIN`'s watchdog stops Chromium itself.
 */
class Chromium {
	readonly devtools: DevTools;
	/** Its DevTools port: a page's own socket is on it. */
	readonly port: string;
	/** How many pages are open in it (their contexts not disposed yet). */
	#pages = 0;
	readonly #child: ChildProcess;
	readonly #profile: string;
	/** Its close, once begun: when the file's tests end, its last page closed outside the runner, or it died. */
	#closing: Promise<void> | undefined;

	private constructor(devtools: DevTools, port: string, child: ChildProcess, profile: string) {
		this.devtools = devtools;
		this.port = port;
		this.#child = child;
		this.#profile = profile;
		running.add(this);
		// Gone by itself (a crash, a kill): its process is waited for and its profile removed all the same.
		devtools.onClose(() => void this.close());
	}

	/** Starts Chromium (`CHROMIUM`) on a profile of its own and attaches to the browser. */
	static async start(): Promise<Chromium> {
		if (CHROMIUM === undefined) throw new Error(`Browser: ${NO_CHROMIUM}`);
		const profile = await mkdtemp(join(tmpdir(), "pi-roam-browser-"));
		// The file's tests may have ended while the profile was made: no process starts that nothing would close.
		if (fileEnd.signal.aborted) {
			await rm(profile, { recursive: true, force: true });
			throw fileEnd.signal.reason;
		}
		const child = spawn(
			CHROMIUM,
			[
				"--headless=new",
				// Headless Linux can report no pointer even while dispatching mouse events. Start with a desktop
				// mouse (Blink's hover and fine pointer bits); size(PHONE) overrides it with touch on that page.
				"--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
				"--no-sandbox",
				"--no-zygote",
				"--disable-gpu",
				"--disable-dev-shm-usage",
				// With RenderDocument, DevTools loses the old page's pagehide warnings as leave() opens about:blank. With
				// ScriptStreaming, a page on a new server's port parses all its scripts again on a thread of their own,
				// though this process has them compiled.
				"--disable-features=RenderDocument,ScriptStreaming",
				"--hide-scrollbars",
				// Google Chrome fetches updates of its parts in the background, over the network, and leaves the downloads
				// in the temporary folder when it closes meanwhile.
				"--disable-background-networking",
				"--disable-component-update",
				// No OS keychain for the throwaway profile: on macOS it would prompt "Keychain Not Found", also for a test
				// that points HOME elsewhere.
				"--use-mock-keychain",
				"--password-store=basic",
				"--remote-debugging-address=127.0.0.1",
				"--remote-debugging-port=0",
				`--user-data-dir=${profile}`,
				"about:blank",
			],
			{ stdio: "ignore" },
		);
		const kill = () => child.kill("SIGTERM");
		process.once("exit", kill);
		// The start's waits end once its process exited (it never writes the port then) or the file's tests ended.
		const exited = new AbortController();
		child.once("exit", () => {
			process.removeListener("exit", kill);
			exited.abort(new Error("Browser: Chromium exited before it answered on DevTools"));
		});
		const ending = AbortSignal.any([exited.signal, fileEnd.signal]);
		try {
			const portFile = join(profile, "DevToolsActivePort");
			// Chromium writes the file in two steps: its port, then the browser's socket path; the poll waits for both.
			const lines = await waiting(
				async () => `Chromium's DevTools port (${portFile})`,
				(signal) =>
					poll(
						async () => (await readFile(portFile, "utf8")).split("\n"),
						(read) => read.length > 1,
						AbortSignal.any([signal, ending]),
					),
			);
			const port = lines[0]!;
			const devtools = await DevTools.open(`ws://127.0.0.1:${port}${lines[1]}`, ending);
			return new Chromium(devtools, port, child, profile);
		} catch (error) {
			// A Chromium that never answered has nothing to finish: no grace before its signals.
			await stop(child, 0);
			await removeProfile(profile);
			throw error;
		}
	}

	/** A new browser context for a page; counted until `closed` disposes it. */
	async context(): Promise<string> {
		const { browserContextId } = (await this.devtools.call("Target.createBrowserContext", {})) as {
			readonly browserContextId: string;
		};
		this.#pages++;
		return browserContextId;
	}

	/**
	 * Clears browser context `context` for its page `next`: its other page closes, then the storage of `origin` (`localStorage`, databases, its service workers and their caches), every cookie and
	 * every permission given go. Resolves once none of its other pages and workers is left.
	 */
	async clear(context: string, next: Browser, origin: string): Promise<void> {
		const others = async () => (await this.targetsOf(context)).filter(({ targetId }) => targetId !== next.target);
		for (const { targetId, type } of await others())
			if (type === "page") await this.devtools.call("Target.closeTarget", { targetId });
		await waiting(
			async () => "the closed page of a kept browser context",
			(signal) => poll(others, (left) => left.every(({ type }) => type !== "page"), signal),
		);
		// Stopped, not waited out: a worker with nothing to do runs on for half a minute, its registration gone or not.
		await next.call("ServiceWorker.enable");
		await next.call("ServiceWorker.stopAllWorkers");
		await next.call("ServiceWorker.disable");
		await next.call("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
		await this.devtools.call("Storage.clearCookies", { browserContextId: context });
		await this.devtools.call("Browser.resetPermissions", { browserContextId: context });
		await waiting(
			async () => "the service workers of a kept browser context",
			(signal) => poll(others, (left) => !left.some(({ url }) => url.startsWith(origin)), signal),
		);
	}

	/** The targets (pages, workers, Chromium's own extensions' among them) of browser context `context`. */
	async targetsOf(context: string): Promise<readonly Target[]> {
		const { targetInfos } = (await this.devtools.call("Target.getTargets", {})) as {
			readonly targetInfos: readonly Target[];
		};
		return targetInfos.filter((each) => each.browserContextId === context);
	}

	/** Whether a page can start in it: its socket answers and its close has not begun. */
	get usable(): boolean {
		return this.devtools.open && this.#closing === undefined;
	}

	/**
	 * Disposes a page's browser context (its targets, cookies and storage go with it); outside the test runner, its last
	 * page's close closes Chromium. A Chromium that died took the context with it: nothing is left to dispose.
	 */
	async closed(context: string): Promise<void> {
		this.#pages--;
		if (this.devtools.open) await this.devtools.call("Target.disposeBrowserContext", { browserContextId: context });
		if (this.#pages === 0 && !underTest) await this.close();
	}

	/**
	 * Closes Chromium and removes its profile; once, however often asked. Its process's stop (signals after a grace) is
	 * armed with the close it asks for, so a Chromium that never answers it still ends.
	 */
	close(): Promise<void> {
		this.#closing ??= (async () => {
			const stopped = stop(this.#child, CLOSE_GRACE);
			// The answer is not waited for: the process's exit is (a dead socket fails the call at once).
			if (this.devtools.open) this.devtools.call("Browser.close", {}).catch(() => {});
			await stopped;
			this.devtools.close();
			await removeProfile(this.#profile);
			running.delete(this);
		})();
		return this.#closing;
	}
}

// One Chromium per test process: the process's state, never reloaded (the driver is no plugin), so these two are
// module-level by design.

/** Every Chromium of the process not closed yet (the current one, and one that died while its close runs). */
const running = new Set<Chromium>();

/** The process's Chromium, while one is starting or running; `undefined` before the first page. */
let chromium: Promise<Chromium> | undefined;

/**
 * Aborted when the file's tests end (the driver's root `after` hook began): no Chromium starts after it, as none would
 * be closed before the runner ends the process, and one starting then is cancelled (its waits for the DevTools port and
 * socket end, its process is stopped, its profile removed), as nothing would close it either.
 */
const fileEnd = new AbortController();

/**
 * The process's Chromium: the running one, or a new one (the first page's, or the next once it ended, crashed or was
 * killed, or once its close began). A failed start is forgotten: the next page tries again. Under the runner, none
 * starts once the file's tests ended: a case that timed out and goes on opening pages fails instead.
 */
async function processChromium(): Promise<Chromium> {
	if (fileEnd.signal.aborted) {
		throw new Error("Browser: the file's tests ended (the driver's root after hook ran): no page starts after it");
	}
	chromium ??= Chromium.start();
	const started = chromium;
	const current = await started.catch((error: unknown) => {
		if (chromium === started) chromium = undefined;
		throw error;
	});
	if (current.usable) return current;
	if (chromium === started) chromium = undefined;
	return processChromium();
}

// Under the test runner: the file's Chromium closes when its tests end (this root `after` hook, registered when the
// driver is imported, so the root's first: the file's own root-level `after` hooks run after it), its profile removed,
// and the close of one that died meanwhile ends first, once the last case's description of its waits was printed. A
// start under way (a case that timed out may still open pages) is cancelled and its cleanup waited for; none begins
// after.
if (underTest) {
	after(async () => {
		await stopping;
		fileEnd.abort(new Error("Browser: the file's tests ended"));
		await chromium?.catch(() => {});
		await Promise.all([...running].map((each) => each.close()));
	});
}

/** A DevTools target: a page, a worker. */
type Target = {
	readonly targetId: string;
	readonly type: string;
	readonly url: string;
	readonly browserContextId?: string;
};

/** How many moves a drag or a swipe makes on its way. */
const STEPS = 10;

/** A point of the page. */
type Place = { readonly x: number; readonly y: number };

/** What DevTools sends (a trust boundary of the test's own: only the fields read here). */
type Message = {
	readonly id?: number;
	readonly result?: unknown;
	readonly error?: { readonly message: string };
	readonly method?: string;
	readonly params?: {
		/** A heap snapshot's chunk (`HeapProfiler.addHeapSnapshotChunk`, a `pageSession`'s). */
		readonly chunk?: string;
		readonly name?: string;
		readonly type?: string;
		readonly loaderId?: string;
		readonly frame?: { readonly url: string };
		readonly args?: readonly ConsoleArg[];
		readonly exceptionDetails?: { readonly exception?: { readonly description?: string } };
	};
};

/** A console call's argument as DevTools sends it: a value, or an object's description and preview. */
type ConsoleArg = {
	/** The argument's object in the session that heard it (an enabled Runtime's), to read more of it. */
	readonly objectId?: string;
	readonly value?: unknown;
	readonly description?: string;
	readonly preview?: { readonly properties?: readonly { readonly name: string; readonly value?: string }[] };
};

/** A console argument as text: its value, or an object's description with its previewed properties. */
function argText(arg: ConsoleArg): string {
	if (arg.value !== undefined) return String(arg.value);
	const properties = arg.preview?.properties;
	if (properties === undefined || properties.length === 0) return String(arg.description);
	return `${arg.description} { ${properties.map(({ name, value }) => `${name}: ${value ?? "?"}`).join(", ")} }`;
}

/**
 * `wait`'s promise, under way among its case's waits until it settles (a wait begun in a hook is no case's):
 * `describe` says what it waits for; the signal it gets aborts when the case timed out meanwhile.
 */
async function waiting<T>(describe: Wait["describe"], wait: (signal: AbortSignal) => Promise<T>): Promise<T> {
	const underWay: Wait = { describe, end: new AbortController() };
	const ofCase = waits.current();
	ofCase?.add(underWay);
	try {
		return await wait(underWay.end.signal);
	} finally {
		ofCase?.delete(underWay);
	}
}

/**
 * Reads `read` every 10 ms until `done` accepts its value, which it answers; a read that throws counts as not done.
 * Rejects once `signal` aborts.
 */
async function poll<T>(read: () => T | Promise<T>, done: (value: T) => boolean, signal: AbortSignal): Promise<T> {
	for (;;) {
		signal.throwIfAborted();
		try {
			const value = await read();
			if (done(value)) return value;
		} catch {
			// Not done yet.
		}
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

/**
 * Removes a stopped Chromium's `profile` once no process runs on it. Chromium's own process ending is not enough:
 * killed (a crash, a SIGKILL), it leaves its helpers (renderer, network, storage) running for a moment, and one of them
 * writing into the profile then makes its folder again after the removal. They end by themselves once their browser is
 * gone, so this waits for them, up to `CLOSE_GRACE`, and signals none: they are found by a pattern, and nothing found
 * by a pattern is killed (process.md "Check"). One still running then is reported, and the profile removed all the
 * same.
 */
async function removeProfile(profile: string): Promise<void> {
	const until = Date.now() + CLOSE_GRACE;
	for (let running = await helpersOf(profile); running.length > 0; running = await helpersOf(profile)) {
		if (Date.now() >= until) {
			console.error(`Browser: processes ${running.join(", ")} still run on ${profile}: it is removed all the same`);
			break;
		}
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/**
 * The pids of the processes running on `profile`: those whose command line has `--user-data-dir=<profile>` as a whole
 * argument (`pgrep -f`, macOS and Linux; Chromium passes it to every helper). None on Windows, which has no pgrep, nor
 * where Chromium runs in a VM (Docker Desktop: no process here names the profile); a container on Linux shows its
 * processes here, and they are waited for as any. A pgrep that fails (missing, refused) is reported, and answers none:
 * the profile is removed without waiting.
 */
function helpersOf(profile: string): Promise<number[]> {
	if (process.platform === "win32") return Promise.resolve([]);
	// The profile's path as a pattern, its own characters none read as an operator, ending the argument: never another
	// profile whose path starts with it.
	const pattern = `--user-data-dir=${profile.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}( |$)`;
	return new Promise((resolve) => {
		execFile("pgrep", ["-f", "--", pattern], (error, stdout) => {
			// pgrep exits 1 when nothing matches: none running. Any other failure says nothing of them.
			if (error !== null && error.code !== 1)
				console.error(
					`Browser: pgrep failed (${error.message}): ${profile} is removed without waiting for its processes`,
				);
			resolve(
				stdout
					.split("\n")
					.filter((line) => line !== "")
					.map(Number),
			);
		});
	});
}

/** The grace a closing Chromium gets to exit by itself after `Browser.close`, and a SIGTERMed one before SIGKILL. */
const CLOSE_GRACE = 5_000;

/**
 * Stops Chromium's process once it exits by itself within `grace` ms: else SIGTERM (which `docker run` passes on to its
 * container, as `chromium-docker` runs it), then SIGKILL `CLOSE_GRACE` later.
 */
async function stop(child: ChildProcess, grace: number): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once("exit", resolve));
	// Graces before each signal: a policy of the stop, not a wait of the test.
	const term = setTimeout(() => child.kill("SIGTERM"), grace);
	const kill = setTimeout(() => child.kill("SIGKILL"), grace + CLOSE_GRACE);
	await exited;
	clearTimeout(term);
	clearTimeout(kill);
}
