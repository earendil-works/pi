// A headless Chromium for the page's browser tests, driven over the DevTools protocol: `CHROMIUM_BIN` (on slayer the
// Playwright image's Chromium through `chromium-docker`). Browser tests run only when asked (`P3_BROWSER_TESTS=1`
// with `CHROMIUM_BIN`), never in a plain `npm test`. One page per
// browser: open a URL, size the viewport (a phone with touch, or a desktop), wait for an expression, click and type as
// a person would (real input events), take screenshots. The page's console and uncaught errors are kept.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventually } from "../../../test/until.ts";

/** The Chromium binary the tests use, or `undefined`. */
export const CHROMIUM = process.env.CHROMIUM_BIN;

/** Why the browser tests are skipped, or `false` when they were asked for and have a Chromium. */
export const BROWSER_SKIP =
	process.env.P3_BROWSER_TESTS !== "1"
		? "browser tests run only when asked (P3_BROWSER_TESTS=1)"
		: CHROMIUM === undefined
			? "no CHROMIUM_BIN"
			: false;

/** A viewport: a phone (390x844, touch) or a desktop (1280x900). */
export type Viewport = { readonly width: number; readonly height: number; readonly phone: boolean };

/** The phone's viewport. */
export const PHONE: Viewport = { width: 390, height: 844, phone: true };

/** The desktop's viewport. */
export const DESKTOP: Viewport = { width: 1280, height: 900, phone: false };

/** How long one DevTools call may take: longer than any wait a test makes (`wait` gives up after 20 s). */
const CALL_TIMEOUT_MS = 60_000;

/** One headless Chromium with one page. */
export class Browser {
	readonly #child: ChildProcess;
	readonly #profile: string;
	readonly #socket: WebSocket;
	readonly #pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
	readonly #loaded = new Set<string>();
	#next = 0;
	/** What the page logged, and its uncaught errors, in order. */
	readonly console: string[] = [];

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
		const profile = await mkdtemp(join(tmpdir(), "p3-browser-"));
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
			const lines = await eventually(
				async () => (await readFile(portFile, "utf8")).split("\n"),
				(read) => read.length > 1,
			);
			const port = lines[0];
			const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as readonly {
				readonly type: string;
				readonly webSocketDebuggerUrl: string;
			}[];
			const target = targets.find(({ type }) => type === "page") ?? targets[0];
			if (target === undefined) throw new Error("Browser: Chromium has no page");
			const socket = new WebSocket(target.webSocketDebuggerUrl);
			await new Promise<void>((resolve, reject) => {
				socket.addEventListener("open", () => resolve(), { once: true });
				socket.addEventListener("error", () => reject(new Error("Browser: no DevTools socket")), { once: true });
			});
			const browser = new Browser(child, profile, socket);
			await browser.call("Page.enable");
			await browser.call("Runtime.enable");
			await browser.call("Page.setLifecycleEventsEnabled", { enabled: true });
			return browser;
		} catch (error) {
			child.kill("SIGKILL");
			await rm(profile, { recursive: true, force: true });
			throw error;
		}
	}

	/** One DevTools command. */
	call(method: string, params: object = {}): Promise<unknown> {
		// A socket that is closing or closed answers nothing: fail at once instead of after the call's timeout.
		if (this.#socket.readyState !== WebSocket.OPEN) {
			return Promise.reject(new Error(`Browser: ${method}: the DevTools socket closed`));
		}
		const id = ++this.#next;
		return new Promise((resolve, reject) => {
			// A page that never answers (stuck in a render loop, Chromium gone) fails the call after a while instead
			// of keeping the test, and with it the whole run, waiting forever.
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new Error(`Browser: ${method} got no answer within ${CALL_TIMEOUT_MS} ms`));
			}, CALL_TIMEOUT_MS);
			this.#pending.set(id, {
				resolve: (value) => {
					clearTimeout(timer);
					resolve(value);
				},
				reject: (error) => {
					clearTimeout(timer);
					reject(error);
				},
			});
			try {
				this.#socket.send(JSON.stringify({ id, method, params }));
			} catch (error) {
				this.#pending.get(id)?.reject(error as Error);
				this.#pending.delete(id);
			}
		});
	}

	/** Signs the browser in for `origin` with `cookie` (`name=value`, as `testServer`'s `cookie` gives it). */
	async signIn(origin: string, cookie: string): Promise<void> {
		const at = cookie.indexOf("=");
		await this.call("Network.setCookie", {
			name: cookie.slice(0, at),
			value: cookie.slice(at + 1),
			url: `${origin}/`,
			httpOnly: true,
			sameSite: "Lax",
		});
	}

	/** The browser's sign-in cookie for `origin` (`name=value`), to sign in with again after a `signOut`. */
	async cookie(origin: string): Promise<string> {
		const { cookies } = (await this.call("Network.getCookies", { urls: [`${origin}/`] })) as {
			readonly cookies: readonly { readonly name: string; readonly value: string }[];
		};
		const [first] = cookies;
		if (first === undefined) throw new Error(`Browser: no cookie for ${origin}`);
		return `${first.name}=${first.value}`;
	}

	/** Forgets every sign-in (the browser's cookies). */
	async signOut(): Promise<void> {
		await this.call("Network.clearBrowserCookies");
	}

	/** Sizes the page as `viewport` (a phone with touch emulated). */
	async size(viewport: Viewport): Promise<void> {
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
		if (loader !== undefined)
			await eventually(
				() => this.#loaded.has(loader),
				(loaded) => loaded,
			);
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

	/** Waits until `expression` is truthy in the page (no deadline: the case's timeout); the failure names it. */
	async wait(expression: string): Promise<void> {
		try {
			await eventually(
				() => this.evaluate<boolean>(`Boolean(${expression})`),
				(passed) => passed,
			);
		} catch (error) {
			const at = await this.evaluate<string>("location.pathname").catch(() => "?");
			// What the page showed when the wait gave up, for whoever reads the failure.
			const shot = join(tmpdir(), `p3-browser-failure-${process.pid}.png`);
			await this.screenshot(shot).catch(() => {});
			throw new Error(
				`waiting for ${expression} (at ${at}, screenshot ${shot}): ${(error as Error).message}\nconsole:\n${this.console.join("\n")}`,
			);
		}
	}

	/** The text of the first element `selector` matches (`""` when none). */
	text(selector: string): Promise<string> {
		return this.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
	}

	/** Clicks the first element `selector` matches at its centre, as a mouse would, once it is visible and on top. */
	async click(selector: string): Promise<void> {
		const at = JSON.stringify(selector);
		await this.wait(
			`(() => { const e = document.querySelector(${at}); if (e === null || e.disabled) return false;` +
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
	async enter(): Promise<void> {
		const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" };
		await this.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
		await this.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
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

	/** Saves a screenshot of the viewport as a PNG at `path`. */
	async screenshot(path: string): Promise<void> {
		const { data } = (await this.call("Page.captureScreenshot", { format: "png" })) as { readonly data: string };
		await writeFile(path, Buffer.from(data, "base64"));
	}

	/** Closes Chromium and removes its profile. */
	async close(): Promise<void> {
		await this.call("Browser.close").catch(() => {});
		this.#socket.close();
		// Its exit, or a kill after 10 s of grace: a Chromium that does not close by itself is ended, not waited for.
		if (this.#child.exitCode === null && this.#child.signalCode === null) {
			const exited = new Promise((resolve) => this.#child.once("exit", resolve));
			const grace = setTimeout(() => this.#child.kill("SIGKILL"), 10_000);
			await exited;
			clearTimeout(grace);
		}
		await rm(this.#profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
	}

	/** A DevTools message: an answer to a command, or an event. */
	#received(message: Message): void {
		if (message.method === "Page.lifecycleEvent" && message.params?.name === "DOMContentLoaded") {
			if (message.params.loaderId !== undefined) this.#loaded.add(message.params.loaderId);
		}
		if (message.method === "Runtime.consoleAPICalled") {
			this.console.push((message.params?.args ?? []).map((arg) => String(arg.value ?? arg.description)).join(" "));
		}
		if (message.method === "Runtime.exceptionThrown") {
			this.console.push(`uncaught: ${message.params?.exceptionDetails?.exception?.description ?? "?"}`);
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
		readonly loaderId?: string;
		readonly args?: readonly { readonly value?: unknown; readonly description?: string }[];
		readonly exceptionDetails?: { readonly exception?: { readonly description?: string } };
	};
};
