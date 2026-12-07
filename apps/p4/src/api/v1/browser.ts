// p4's browser driver for page tests (`/v1/testing`): a headless Chromium (`CHROMIUM_BIN`; on slayer the Playwright
// image's through `chromium-docker`) driven over the DevTools protocol, one page per browser. It opens a URL, sizes
// the viewport (a phone with touch, or a desktop), waits for an expression, clicks and types as a person would (real
// input events), steps through the history as the browser's buttons do, and takes screenshots. The page's console and
// uncaught errors are kept. Browser tests run only when asked (`P4_BROWSER_TESTS=1` with `CHROMIUM_BIN`), never in a
// plain `npm test`. Its waits have no deadline of their own (a deadline races the machine's speed, ERNDL-1412): the
// case's timeout is the hang guard, and a case that times out names the wait it stopped in, with the page's address, its
// console and a screenshot. A DevTools call is such a wait too (a navigation answers once the server did); a closed
// socket fails every call waiting.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, type TestContext } from "node:test";

/** The Chromium binary the tests use, or `undefined`. */
export const CHROMIUM = process.env.CHROMIUM_BIN;

/** Why the browser tests are skipped, or `false` when they were asked for and have a Chromium. */
export const BROWSER_SKIP: string | false =
	process.env.P4_BROWSER_TESTS !== "1"
		? "browser tests run only when asked (P4_BROWSER_TESTS=1)"
		: CHROMIUM === undefined
			? "no CHROMIUM_BIN"
			: false;

/** Where screenshots go: `P4_SHOTS`, else `/tmp/p4-shots/`. */
export const SHOTS = process.env.P4_SHOTS ?? "/tmp/p4-shots/";

/** A viewport: a phone (390x844, touch) or a desktop (1280x900). */
export type Viewport = { readonly width: number; readonly height: number; readonly phone: boolean };

/** The phone's viewport. */
export const PHONE: Viewport = { width: 390, height: 844, phone: true };

/** The desktop's viewport. */
export const DESKTOP: Viewport = { width: 1280, height: 900, phone: false };

/** The waits under way in the running case: what describes each once the case timed out, and what ends it then. */
const waits = new Map<() => Promise<string>, AbortController>();

// Under the test runner (`node --test` runs each file with NODE_TEST_CONTEXT set): a case that timed out prints the waits
// it stopped in, each with what the page showed then. A process a test starts inherits the variable: one importing
// `/v1/testing` that is no test file clears it, else this hook makes it report to the runner on its stdout.
if (process.env.NODE_TEST_CONTEXT !== undefined) {
	afterEach(async (context) => {
		// A hook after each case: its context is the case's, its signal aborted when the case timed out.
		const test = context as TestContext;
		const stopped = [...waits];
		waits.clear();
		if (!test.signal.aborted || stopped.length === 0) return;
		// What the page shows, read while the case still waits (its page open): a page that does not answer within 10 s
		// (a DevTools call among the waits may be what hung) is said so, a report's bound, not a test's wait. Then the
		// waits end, and with them the case's code after its wait (its page's close).
		const unanswered = new Promise<string>((resolve) =>
			setTimeout(() => resolve("  (the page did not answer)"), 10_000).unref(),
		);
		const described = await Promise.all(stopped.map(([describe]) => Promise.race([describe(), unanswered])));
		for (const [, end] of stopped) end.abort(new Error("the case ended"));
		console.error(`${test.name}: stopped waiting in the browser for:\n${described.join("\n")}`);
	});
}

/** One headless Chromium with one page. */
export class Browser {
	readonly #child: ChildProcess;
	readonly #profile: string;
	readonly #socket: WebSocket;
	readonly #pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
	readonly #loaded = new Set<string>();
	#loads = 0;
	#next = 0;
	/** The window's own bars around the page, measured at the start: `size` adds them to the viewport. */
	#bars = { width: 0, height: 0 };
	/** What the page logged, and its uncaught errors, in order. */
	readonly console: string[] = [];
	/** What the page logged as an error (`console.error`), and its uncaught errors, in order. */
	readonly errors: string[] = [];

	private constructor(child: ChildProcess, profile: string, socket: WebSocket) {
		this.#child = child;
		this.#profile = profile;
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

	/** Starts Chromium (`CHROMIUM`) with a fresh profile and attaches to its page. */
	static async start(): Promise<Browser> {
		if (CHROMIUM === undefined) throw new Error("Browser: no CHROMIUM_BIN");
		const profile = await mkdtemp(join(tmpdir(), "p4-browser-"));
		const child = spawn(
			CHROMIUM,
			[
				"--headless=new",
				"--no-sandbox",
				"--no-zygote",
				"--disable-gpu",
				"--disable-dev-shm-usage",
				"--hide-scrollbars",
				"--remote-debugging-address=127.0.0.1",
				"--remote-debugging-port=0",
				`--user-data-dir=${profile}`,
				"about:blank",
			],
			{ stdio: "ignore" },
		);
		try {
			const portFile = join(profile, "DevToolsActivePort");
			// Chromium writes the file in two steps: the port is there once its second line is.
			const lines = await waiting(
				async () => `Chromium's DevTools port (${portFile})`,
				(signal) =>
					poll(
						async () => (await readFile(portFile, "utf8")).split("\n"),
						(read) => read.length > 1,
						signal,
					),
			);
			const port = lines[0];
			const targets = (await waiting(
				async () => `Chromium's DevTools targets (port ${port})`,
				async (signal) => (await fetch(`http://127.0.0.1:${port}/json`, { signal })).json(),
			)) as readonly { readonly type: string; readonly webSocketDebuggerUrl: string }[];
			const target = targets.find(({ type }) => type === "page") ?? targets[0];
			if (target === undefined) throw new Error("Browser: Chromium has no page");
			const socket = new WebSocket(target.webSocketDebuggerUrl);
			await waiting(
				async () => "Chromium's DevTools socket",
				(signal) =>
					new Promise<void>((resolve, reject) => {
						socket.addEventListener("open", () => resolve(), { once: true });
						socket.addEventListener("error", () => reject(new Error("Browser: no DevTools socket")), {
							once: true,
						});
						signal.addEventListener("abort", () => reject(signal.reason), { once: true });
					}),
			);
			const browser = new Browser(child, profile, socket);
			await browser.call("Page.enable");
			await browser.call("Runtime.enable");
			await browser.call("Page.setLifecycleEventsEnabled", { enabled: true });
			browser.#bars = await browser.evaluate<{ width: number; height: number }>(
				"({ width: outerWidth - innerWidth, height: outerHeight - innerHeight })",
			);
			return browser;
		} catch (error) {
			await stop(child);
			await rm(profile, { recursive: true, force: true });
			throw error;
		}
	}

	/**
	 * One DevTools command, its answer. No deadline of its own (a navigation answers once the server did, which a loaded
	 * machine makes slow): a case that times out names the call among its waits and ends it.
	 */
	call(method: string, params: object = {}): Promise<unknown> {
		// A socket that is closing or closed answers nothing: fail at once.
		if (this.#socket.readyState !== WebSocket.OPEN) {
			return Promise.reject(new Error(`Browser: ${method}: the DevTools socket closed`));
		}
		const id = ++this.#next;
		return waiting(
			async () => `  the DevTools call ${method}`,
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

	/**
	 * Sizes the page as `viewport` (a phone with touch emulated), in a window whose page area is at least the viewport:
	 * the emulated viewport alone leaves the window at headless Chromium's 780x580, and a wheel turn outside the window's
	 * real page area reaches the page as an event but scrolls nothing (one low on a desktop page did nothing).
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
		await this.call("Emulation.setTouchEmulationEnabled", { enabled: viewport.phone });
	}

	/** Makes the page see the system's colour scheme as `scheme`. */
	async colorScheme(scheme: "light" | "dark"): Promise<void> {
		await this.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
	}

	/** Navigates to `url` and waits for its document. */
	async open(url: string): Promise<void> {
		const result = (await this.call("Page.navigate", { url })) as { loaderId?: string; errorText?: string };
		if (result.errorText !== undefined) throw new Error(`Browser: ${url}: ${result.errorText}`);
		const loader = result.loaderId;
		// No loader: a navigation within the document (a fragment), which loads nothing.
		if (loader !== undefined)
			await this.#waiting(`the document of ${url}`, (signal) =>
				poll(() => this.#loaded.has(loader), Boolean, signal),
			);
	}

	/** Reloads the page and waits for its new document. */
	async reload(): Promise<void> {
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
			throw new Error(`Browser: ${answer.exceptionDetails.exception?.description ?? expression}`);
		}
		return answer.result.value;
	}

	/**
	 * Waits until `expression` is truthy in the page. No deadline: a case that times out while it waits names it, the page's
	 * address, its console and a screenshot.
	 */
	async wait(expression: string): Promise<void> {
		await this.#waiting(expression, (signal) =>
			poll(() => this.evaluate<boolean>(`Boolean(${expression})`), Boolean, signal),
		);
	}

	/** `wait`'s promise, a wait for `what` that a case that timed out names with what the page showed then. */
	#waiting<T>(what: string, wait: (signal: AbortSignal) => Promise<T>): Promise<T> {
		return waiting(async () => {
			const at = await this.evaluate<string>("location.pathname").catch(() => "?");
			const shot = join(SHOTS, `failure-${process.pid}-${Date.now()}.png`);
			await this.screenshot(shot).catch(() => {});
			return `  ${what} (at ${at}, screenshot ${shot})\n  console:\n${this.console.join("\n")}`;
		}, wait);
	}

	/** The text of the first element `selector` matches (`""` when none). */
	text(selector: string): Promise<string> {
		return this.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
	}

	/**
	 * Clicks the first element `selector` matches at its centre, as a mouse would, once it is visible and on top (scrolled
	 * into view first, as a person would scroll to it).
	 */
	async click(selector: string): Promise<void> {
		const at = JSON.stringify(selector);
		await this.wait(
			`(() => { const e = document.querySelector(${at}); if (e === null || e.disabled) return false;` +
				' e.scrollIntoView({ block: "nearest", inline: "nearest" });' +
				" const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return false;" +
				" const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);" +
				" return hit !== null && (e === hit || e.contains(hit)); })()",
		);
		const { x, y } = await this.evaluate<{ x: number; y: number }>(
			`(() => { const r = document.querySelector(${at}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
		);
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

	/** Closes Chromium (stopped by signals if it doesn't close) and removes its profile. */
	async close(): Promise<void> {
		await this.call("Browser.close").catch(() => {});
		this.#socket.close();
		await stop(this.#child);
		await rm(this.#profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
	}

	/** Shows the history entry `delta` away from the current one, if there is one. */
	async #step(delta: number): Promise<void> {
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

	/** A DevTools message: an answer to a command, or an event. */
	#received(message: Message): void {
		if (message.method === "Page.lifecycleEvent" && message.params?.name === "DOMContentLoaded") {
			this.#loads += 1;
			if (message.params.loaderId !== undefined) this.#loaded.add(message.params.loaderId);
		}
		if (message.method === "Runtime.consoleAPICalled") {
			const text = (message.params?.args ?? []).map(argText).join(" ");
			this.console.push(text);
			if (message.params?.type === "error") this.errors.push(text);
		}
		if (message.method === "Runtime.exceptionThrown") {
			const text = `uncaught: ${message.params?.exceptionDetails?.exception?.description ?? "?"}`;
			this.console.push(text);
			this.errors.push(text);
		}
		if (message.id === undefined) return;
		const waiting = this.#pending.get(message.id);
		this.#pending.delete(message.id);
		if (message.error !== undefined) waiting?.reject(new Error(`DevTools: ${message.error.message}`));
		else waiting?.resolve(message.result);
	}
}

/** How many moves a drag or a swipe makes on its way. */
const STEPS = 10;

/** What DevTools sends (a trust boundary of the test's own: only the fields read here). */
type Message = {
	readonly id?: number;
	readonly result?: unknown;
	readonly error?: { readonly message: string };
	readonly method?: string;
	readonly params?: {
		readonly name?: string;
		readonly type?: string;
		readonly loaderId?: string;
		readonly args?: readonly ConsoleArg[];
		readonly exceptionDetails?: { readonly exception?: { readonly description?: string } };
	};
};

/** A console call's argument as DevTools sends it: a value, or an object's description and preview. */
type ConsoleArg = {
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
 * `wait`'s promise, under way among the case's waits until it settles: `describe` says what it waits for; the signal it
 * gets aborts when the case timed out meanwhile.
 */
async function waiting<T>(describe: () => Promise<string>, wait: (signal: AbortSignal) => Promise<T>): Promise<T> {
	const end = new AbortController();
	waits.set(describe, end);
	try {
		return await wait(end.signal);
	} finally {
		waits.delete(describe);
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
 * Stops Chromium's process once it exits by itself: else SIGTERM (which `docker run` passes on to its container, as
 * `chromium-docker` runs it), then SIGKILL.
 */
async function stop(child: ChildProcess): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once("exit", resolve));
	// Five seconds of grace before each signal: a policy of the stop, not a wait of the test.
	const term = setTimeout(() => child.kill("SIGTERM"), 5_000);
	const kill = setTimeout(() => child.kill("SIGKILL"), 10_000);
	await exited;
	clearTimeout(term);
	clearTimeout(kill);
}
