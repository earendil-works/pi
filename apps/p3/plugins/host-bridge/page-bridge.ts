// The page's side of the host bridge (`bridge.ts`), one per page while this plugin is loaded. In a browser (no
// `window.piHost`) it does nothing and the page stays as it is. In an app it says `hello` at once, applies the first
// safe areas before the page's first render (it starts with the page's host-lifetime objects, which the page renders
// after), applies every change the app sends, tells the app where its controls are in the titlebar area, and, once the
// page's first frame with content is on screen, `hello` again, its controls and then `ready` (the app uncovers the page
// only then: no flash). A page that comes back from the back-forward cache is a new document for the app, which covers
// it and sends it the current values again: once those came and the frame with them is on screen, the page says
// `hello`, its controls and `ready`, so neither is old. A malformed value from the app is ignored and reported: the
// page keeps the values it had. Known limit: an apply of this plugin between a restore's `pageshow` and the app's
// values starts a bridge that knows nothing of the restore: it says `ready` without waiting for those values, so the
// page may show one frame with the values it had (ERNDL-1202).

import {
	BACKGROUND_CONTEXT,
	checkValue,
	contribute,
	type FacetHost,
	type P3Principal,
	reportError,
} from "@earendil-works/p3/v1";
import { HANDLER, HOST_EVENT, HostMessage, type PageMessage, SafeAreas, VERSION } from "./bridge.ts";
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
	return new PageBridge((global as { readonly safeAreas?: unknown }).safeAreas);
}

/**
 * Where a page restored from the back-forward cache is: none restored (or its `ready` sent), waiting for the app's
 * current values, or for the frames after them.
 */
type Restore =
	| { readonly kind: "none" }
	| { readonly kind: "values" }
	| { readonly kind: "frames"; readonly cancel: () => void };

/** The page's bridge to its app: started with the app's first safe areas. */
class PageBridge {
	readonly #overlay: Overlay | undefined;
	readonly #controls: TitlebarControls;
	readonly #cancelFirst: () => void;
	/** Whether the page's first frame with content is on screen. */
	#shown = false;
	#restore: Restore = { kind: "none" };
	readonly #restored = (event: PageTransitionEvent): void => {
		if (!event.persisted) return;
		// A restore supersedes one still waiting: only the latest may say `ready`, after its own values.
		this.#cancelRestore();
		this.#restore = { kind: "values" };
	};
	readonly #received = (event: Event): void => {
		const message = (event as CustomEvent<unknown>).detail;
		const why = checkValue(HostMessage, message);
		if (why !== undefined) {
			reportError("host-bridge: a malformed message from the app", why, BACKGROUND_CONTEXT);
			return;
		}
		// Checked against `HostMessage` just now.
		this.#apply((message as HostMessage).safeAreas);
		if (this.#restore.kind !== "values") return;
		// The frame with the app's values painted, then the next one begun: that frame is on screen (see `whenShown`).
		const cancel = afterFrames(2, () => {
			this.#restore = { kind: "none" };
			this.#announce();
		});
		this.#restore = { kind: "frames", cancel };
	};

	constructor(first: unknown) {
		send({ kind: "hello", version: VERSION });
		this.#overlay = emulateOverlay();
		this.#controls = new TitlebarControls((controls) => send({ kind: "controls", controls }));
		addEventListener(HOST_EVENT, this.#received);
		addEventListener("pageshow", this.#restored);
		const why = checkValue(SafeAreas, first);
		// Checked against `SafeAreas` just now.
		if (why === undefined) this.#apply(first as SafeAreas);
		else reportError("host-bridge: malformed first safe areas from the app", why, BACKGROUND_CONTEXT);
		this.#cancelFirst = whenShown(() => {
			this.#shown = true;
			this.#announce();
		});
	}

	/** Stops following the app and the page. */
	stop(): void {
		removeEventListener(HOST_EVENT, this.#received);
		removeEventListener("pageshow", this.#restored);
		this.#controls.stop();
		this.#cancelFirst();
		this.#cancelRestore();
	}

	/**
	 * Tells the app the page is ready, `hello` and its controls first (reported even when unchanged: a restored page's
	 * are not the ones the app had last), once both are true: the first frame with content is on screen, and a restored
	 * page's frame with the app's current values is too. `hello` again: the app learns of a commit from a navigation
	 * event it handles in a task of its own, and forgets a `hello` that reached it before (one sent as the document
	 * started); a frame later the commit is behind it.
	 */
	#announce(): void {
		if (!this.#shown || this.#restore.kind !== "none") return;
		send({ kind: "hello", version: VERSION });
		this.#controls.report();
		send({ kind: "ready" });
	}

	#cancelRestore(): void {
		if (this.#restore.kind === "frames") this.#restore.cancel();
	}

	#apply(areas: SafeAreas): void {
		this.#controls.setArea(areas.titlebarArea);
		applySafeAreas(areas, this.#overlay);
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
