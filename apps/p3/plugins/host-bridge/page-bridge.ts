// The page's side of the host bridge (`bridge.ts`), one per page while this plugin is loaded. In a browser (no
// `window.piHost`) it does nothing and the page stays as it is. In an app it says `hello` at once, applies the first
// values before the page's first render (it starts with the page's host-lifetime objects, which the page renders
// after), applies every change the app sends, and tells the app where its controls are in the titlebar area and when
// the values it applied are on screen: `ready` with their number, once the page's first frame with content is on
// screen, and again after each newer values message, once their frame is (the app uncovers the page only on a `ready`
// with a number it sent after the document's commit: no flash). A page that comes back from the back-forward cache
// needs nothing of its own: the app sends it the current values again, and it answers like any newer values. Its
// controls carry the number of the values they were sampled with. A malformed value from the app is ignored and
// reported: the page keeps the values it had.

import {
	BACKGROUND_CONTEXT,
	checkValue,
	contribute,
	type FacetHost,
	type P3Principal,
	reportError,
} from "@earendil-works/p3/v1";
import { HANDLER, HOST_EVENT, HostMessage, HostValues, type PageMessage, type SafeAreas, VERSION } from "./bridge.ts";
import { TitlebarControls } from "./controls.ts";
import { applySafeAreas, emulateOverlay, type Overlay } from "./safe-areas.ts";

/** Serves the page's side of the host bridge on `host` (Chord's: this page's). */
export function servePageBridge(host: FacetHost<P3Principal>): void {
	contribute(host, "host-bridge.page", (self) => {
		self.open(
			async () => pageBridge(),
			(bridge) => bridge?.stop(),
		);
	});
}

/** The page's bridge to its app, or `undefined` in a browser. */
function pageBridge(): PageBridge | undefined {
	// A trust boundary: the app's global, or whatever else the page put there.
	const global = (globalThis as { readonly piHost?: unknown }).piHost;
	if (typeof global !== "object" || global === null) return undefined;
	return new PageBridge(global);
}

/** The page's bridge to its app: started with the app's first values. */
class PageBridge {
	readonly #overlay: Overlay | undefined;
	readonly #controls: TitlebarControls;
	readonly #cancelFirst: () => void;
	/** Whether the page's first frame with content is on screen. */
	#shown = false;
	/** Whether the page said `ready` before: its controls were sampled for it and are followed since. */
	#announced = false;
	/** The number of the values applied last; 0 before any (the values a document starts with are numbered 0). */
	#sequence = 0;
	/** Whether the frame with the values applied last is on screen: it was painted and the next one began. */
	#settled = false;
	/** Cancels the wait for the frames after the values applied last. */
	#cancelSettle = (): void => {};
	readonly #received = (event: Event): void => {
		const message = (event as CustomEvent<unknown>).detail;
		const why = checkValue(HostMessage, message);
		if (why !== undefined) {
			reportError("host-bridge: a malformed message from the app", why, BACKGROUND_CONTEXT);
			return;
		}
		// Checked against `HostMessage` just now.
		const { safeAreas, sequence } = message as HostMessage;
		// Values the app sent before the ones applied (the first values read at the start can be newer than a message
		// still on its way): the page keeps the newer ones.
		if (sequence <= this.#sequence) return;
		this.#apply(safeAreas, sequence);
	};

	constructor(first: unknown) {
		send({ kind: "hello", version: VERSION });
		this.#overlay = emulateOverlay();
		this.#controls = new TitlebarControls((controls) =>
			send({ kind: "controls", sequence: this.#sequence, controls }),
		);
		addEventListener(HOST_EVENT, this.#received);
		const why = checkValue(HostValues, first);
		if (why === undefined) {
			// Checked against `HostValues` just now.
			const { safeAreas, sequence } = first as HostValues;
			this.#apply(safeAreas, sequence);
		} else {
			reportError("host-bridge: malformed first values from the app", why, BACKGROUND_CONTEXT);
		}
		this.#cancelFirst = whenShown(() => {
			this.#shown = true;
			this.#announce();
		});
	}

	/** Stops following the app and the page. */
	stop(): void {
		removeEventListener(HOST_EVENT, this.#received);
		this.#controls.stop();
		this.#cancelFirst();
		this.#cancelSettle();
	}

	/**
	 * Tells the app the values applied last are on screen, once the page's first frame with content is and their own
	 * frame is: `ready` with their number, its controls first, with that number (the app takes controls only with a
	 * number it waits for): sampled for the first `ready`, the list found last for the next once it is current (the
	 * controls follow the page's changes themselves; a sample waiting runs first).
	 */
	#announce(): void {
		if (!this.#shown || !this.#settled) return;
		if (!this.#announced) this.#controls.report();
		else if (!this.#controls.current) {
			// A sample is waiting (the area moved, the page changed): `ready` once it ran, with the list it found.
			this.#controls.whenCurrent(() => this.#announce());
			return;
		} else this.#controls.again();
		this.#announced = true;
		send({ kind: "ready", version: VERSION, sequence: this.#sequence });
	}

	/**
	 * Applies values numbered `sequence`; `ready` follows once their frame was painted and the next one began (see
	 * `whenShown`). Only the latest values' `ready` is sent: newer ones cancel the wait for the frames of these.
	 */
	#apply(areas: SafeAreas, sequence: number): void {
		this.#sequence = sequence;
		this.#controls.setArea(areas.titlebarArea);
		applySafeAreas(areas, this.#overlay);
		this.#settled = false;
		this.#cancelSettle();
		this.#cancelSettle = afterFrames(2, () => {
			this.#settled = true;
			this.#announce();
		});
	}
}

/**
 * Calls `done` once the page's first frame with content is on screen (a frame later when it already was: this plugin
 * applied to a rendered page); the function it returns cancels. Events only, never a wait of a set time (ERNDL-1202):
 * the first contentful paint was reported, which Chromium (WebView2) does only once that frame is on screen; then the
 * next frame began, which WebKit does only once the app took the frame before (a message sent right after a paint can
 * reach the app before that frame does: measured, 7 starts in 10 on macOS). The base's page template has only the
 * root, empty until the page's plugins render (`src/web/page.tsx`): the first contentful paint is theirs.
 */
function whenShown(done: () => void): () => void {
	let cancelFrames = (): void => {};
	// Buffered: a paint before this bridge started (an apply of the plugin) is reported too.
	const paints = new PerformanceObserver((list, observer) => {
		if (list.getEntriesByName("first-contentful-paint").length === 0) return;
		observer.disconnect();
		cancelFrames = afterFrames(1, done);
	});
	paints.observe({ type: "paint", buffered: true });
	return () => {
		paints.disconnect();
		cancelFrames();
	};
}

/**
 * Calls `done` in a task after `count` frames began, each after the paint of the one before (a task queued from an
 * animation frame runs after that frame's paint); the function it returns cancels.
 */
function afterFrames(count: number, done: () => void): () => void {
	let frame = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const step = (left: number) => {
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

/** Sends `message` to the app: WebKit's handler (the macOS app) or WebView2's channel (the Windows app). */
function send(message: PageMessage): void {
	type Channel = { postMessage(message: unknown): void };
	// Feature detection: the app's channel, which the web view puts there in the app only.
	const page = globalThis as {
		readonly webkit?: { readonly messageHandlers?: Record<string, Channel> };
		readonly chrome?: { readonly webview?: Channel };
	};
	(page.webkit?.messageHandlers?.[HANDLER] ?? page.chrome?.webview)?.postMessage(message);
}
