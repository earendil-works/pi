// The page's side of the host bridge (`bridge.ts`), one per page while this plugin is loaded. In a browser (no
// `window.piHost`) it does nothing and the page stays as it is. In an app it says `hello` at once and listens to the
// app. Once values in its version came (the first ones, before the page's first render: it starts with the page's
// host-lifetime objects, which the page renders after), it emulates the browser's overlay, applies those values and
// every change the app sends, and answers the app's pointer in the titlebar area with the control under it
// (`controls.ts`), with the latest values' number (a pointer given before, once they came); until then (an app of
// another version, malformed first values) the page keeps its own layout and overlay, taking an earlier code's off (one
// it cannot take over: also when the app's global is gone), and answers nothing. It answers `ready` once at its start
// and to each `show` the app sends after a commit: once the page's first frame with content is on screen and the frame
// with the latest values is, with the latest values' number (the app uncovers the page only on a `ready` with a number
// it sent after the document's commit: no flash). A page that comes back from the back-forward cache needs nothing of
// its own: the app's `show` asks it. A bridge that stops (an apply of the plugin replaced or removed it) says `bye`:
// the app asks again, so an answer of its about the pointer counts no more. Removed for good, it also takes the safe
// areas off the page, which is laid out as in a browser again (Astra, review round 7: else a removed bridge's last
// values stayed). A malformed message from the app is ignored and reported: the page keeps the values it had; one in
// another version is ignored quietly.

import {
	BACKGROUND_CONTEXT,
	checkValue,
	contribute,
	type FacetHost,
	type P3Principal,
	reportError,
} from "@earendil-works/p3/v1";
import {
	HANDLER,
	HOST_EVENT,
	HostMessage,
	HostValues,
	inThisVersion,
	type PageMessage,
	type Point,
	type SafeAreas,
	VERSION,
} from "./bridge.ts";
import { TitlebarControls } from "./controls.ts";
import { applySafeAreas, emulateOverlay, type Overlay, withdrawLayout } from "./safe-areas.ts";

/** Serves the page's side of the host bridge on `host` (Chord's: this page's). */
export function servePageBridge(host: FacetHost<P3Principal>): void {
	contribute(host, "host-bridge.page", (self) => {
		self.open(
			async () => pageBridge(),
			(bridge, reason) => {
				bridge?.stop();
				// The plugin removed (`end`); replaced (`reload`), the next code takes the layout over as it is.
				if (reason.kind === "end") withdrawLayout();
			},
		);
	});
}

/** The page's bridge to its app, or `undefined` in a browser. */
function pageBridge(): PageBridge | undefined {
	// A trust boundary: the app's global, or whatever else the page put there.
	const global = (globalThis as { readonly piHost?: unknown }).piHost;
	if (typeof global !== "object" || global === null) {
		// An earlier code's layout, with the app's global gone since (Astra, review round 9); a browser's page has
		// none.
		withdrawLayout();
		return undefined;
	}
	return new PageBridge(global);
}

/**
 * What the page keeps once values in its version came: the emulated overlay (none when the page's could not be
 * replaced) and its answers about the app's pointer.
 */
type Started = { readonly overlay: Overlay | undefined; readonly controls: TitlebarControls };

/** The page's bridge to its app, given the app's first values (`window.piHost`, whatever it holds). */
class PageBridge {
	/** The overlay and the answers about the pointer, once values in this version came. */
	#started: Started | undefined;
	/** The app's latest pointer while no values in this version came: the answers start with it. */
	#pointer: { readonly ask: number; readonly at: Point | null } | undefined;
	readonly #cancelFirst: () => void;
	/** Whether the page's first frame with content is on screen. */
	#shown = false;
	/** Whether the page owes the app `ready`: at its start, and after each `show` until it answered. */
	#owed = true;
	/** The number of the values applied last; 0 before any (the values a document starts with are numbered 0). */
	#sequence = 0;
	/** Whether the frame with the values applied last is on screen, while an answer is owed. */
	#settled = false;
	/** Cancels the wait for the frames after the values applied last. */
	#cancelSettle = (): void => {};
	readonly #received = (event: Event): void => {
		const message = (event as CustomEvent<unknown>).detail;
		if (!inThisVersion(message)) return;
		const why = checkValue(HostMessage, message);
		if (why !== undefined) {
			reportError("host-bridge: a malformed message from the app", why, BACKGROUND_CONTEXT);
			return;
		}
		// Checked against `HostMessage` just now.
		const checked = message as HostMessage;
		if (checked.kind === "pointer") {
			if (this.#started === undefined) this.#pointer = { ask: checked.ask, at: checked.at };
			else this.#started.controls.pointer(checked.ask, checked.at);
			return;
		}
		const { kind, safeAreas, sequence } = checked;
		if (kind === "show") this.#owed = true;
		// Values the app sent before the ones applied (the first values read at the start can be newer than a message
		// still on its way): the page keeps the newer ones, and answers a late `show` with them.
		if (sequence > this.#sequence) this.#apply(safeAreas, sequence);
		else if (kind === "show") this.#settle();
	};

	constructor(first: unknown) {
		send({ kind: "hello", version: VERSION });
		addEventListener(HOST_EVENT, this.#received);
		const values = firstValues(first);
		if (values === undefined) {
			// The page keeps its own layout and overlay, not an earlier code's of this plugin, which it cannot take
			// over (Astra, review round 8: a bridge of another version kept the one before's for good).
			withdrawLayout();
		} else {
			this.#apply(values.safeAreas, values.sequence);
		}
		this.#cancelFirst = whenShown(() => {
			this.#shown = true;
			this.#answer();
		});
	}

	/** Stops following the app and the page, and tells the app: its answers about the pointer stand no more. */
	stop(): void {
		send({ kind: "bye", version: VERSION });
		removeEventListener(HOST_EVENT, this.#received);
		this.#started?.controls.stop();
		this.#cancelFirst();
		this.#cancelSettle();
	}

	/**
	 * Applies values numbered `sequence` (the first ones start the overlay and the controls); an answer owed waits for
	 * their frame.
	 */
	#apply(areas: SafeAreas, sequence: number): void {
		this.#sequence = sequence;
		this.#started ??= {
			overlay: emulateOverlay(),
			controls: new TitlebarControls((ask, control) =>
				send({ kind: "pointer", version: VERSION, sequence: this.#sequence, ask, control }),
			),
		};
		applySafeAreas(areas, this.#started.overlay);
		// A pointer the app gave before (Astra, review round 9: malformed first values, valid ones later).
		if (this.#pointer !== undefined) this.#started.controls.pointer(this.#pointer.ask, this.#pointer.at);
		this.#pointer = undefined;
		if (this.#owed) this.#settle();
	}

	/**
	 * Waits until the frame with the values applied last was painted and the next one began (see `whenShown`), then
	 * answers. Only the latest values' frame counts: newer ones cancel the wait for these.
	 */
	#settle(): void {
		this.#settled = false;
		this.#cancelSettle();
		this.#cancelSettle = afterFrames(2, () => {
			this.#settled = true;
			this.#answer();
		});
	}

	/**
	 * Answers the app with `ready` and the latest values' number once the page's first frame with content and the
	 * latest values' frame are on screen.
	 */
	#answer(): void {
		// Owed: only a wait for owed values settles, and the first frame with content comes before any answer.
		if (!this.#shown || !this.#settled) return;
		this.#owed = false;
		send({ kind: "ready", version: VERSION, sequence: this.#sequence });
	}
}

/**
 * The app's first values, or `undefined`: an app of another version (the page says `hello`, which tells the app), or
 * malformed values (reported).
 */
function firstValues(first: unknown): HostValues | undefined {
	if (!inThisVersion(first)) return undefined;
	const why = checkValue(HostValues, first);
	if (why === undefined) {
		// Checked against `HostValues` just now.
		return first as HostValues;
	}
	reportError("host-bridge: malformed first values from the app", why, BACKGROUND_CONTEXT);
	return undefined;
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
