// The page's side of the host bridge (`bridge.ts`), one per page while this plugin is loaded. In a browser (no
// `window.piHost`) it does nothing and the page stays as it is. In an app it says `hello` at once, applies the first
// safe areas before the page's first render (it starts with the page's host-lifetime objects, which the page renders
// after), applies every change the app sends, tells the app where its controls are in the titlebar area, and, once the
// page has rendered and that frame was painted, its controls and then that it rendered (the app shows the page only
// then: no flash). A page that comes back from the back-forward cache is a new document for the app, which covers it
// and sends it the current values again: once those came, the page says `hello` again and reports its controls and
// that it rendered, so neither is old. A malformed value from the app is ignored and reported: the page keeps the
// values it had.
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

/** The page's bridge to its app: started with the app's first safe areas. */
class PageBridge {
	readonly #overlay: Overlay | undefined;
	readonly #controls: TitlebarControls;
	readonly #cancelRendered: () => void;
	/** Whether the page's first render was painted. */
	#painted = false;
	/** Whether the page came back from the back-forward cache and waits for the app's current values. */
	#restoring = false;
	readonly #restored = (event: PageTransitionEvent): void => {
		if (event.persisted) this.#restoring = true;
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
		if (!this.#restoring) return;
		this.#restoring = false;
		// Not at `pageshow`: the app takes the restored page for a new document only when it commits, after `pageshow`,
		// and forgets a `hello` that came before.
		send({ kind: "hello", version: VERSION });
		this.#announce();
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
		this.#cancelRendered = afterFirstRender(() => {
			this.#painted = true;
			this.#announce();
		});
	}

	/** Stops following the app and the page. */
	stop(): void {
		removeEventListener(HOST_EVENT, this.#received);
		removeEventListener("pageshow", this.#restored);
		this.#controls.stop();
		this.#cancelRendered();
	}

	/**
	 * Tells the app the page is rendered, its controls first (reported even when unchanged: a restored page's are not the
	 * ones the app had last), once both are true: the first render was painted, and a restored page has the app's
	 * current values.
	 */
	#announce(): void {
		if (!this.#painted || this.#restoring) return;
		this.#controls.report();
		send({ kind: "rendered" });
	}

	#apply(areas: SafeAreas): void {
		this.#controls.setArea(areas.titlebarArea);
		applySafeAreas(areas, this.#overlay);
	}
}

/**
 * Calls `done` once the page's root has rendered something and the frame with it was painted (at once when it already
 * had: this plugin applied to a rendered page); the function it returns cancels.
 */
function afterFirstRender(done: () => void): () => void {
	// The base's page template has the root (`src/web/page.tsx`), empty until the page's plugins render.
	const root = document.getElementById("root")!;
	let frame = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	// The animation frame runs before its paint; a task queued from it runs after.
	const afterPaint = () => {
		frame = requestAnimationFrame(() => {
			timer = setTimeout(done, 0);
		});
	};
	const observer = new MutationObserver(() => {
		if (root.firstElementChild === null) return;
		observer.disconnect();
		afterPaint();
	});
	if (root.firstElementChild !== null) afterPaint();
	else observer.observe(root, { childList: true });
	return () => {
		observer.disconnect();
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
