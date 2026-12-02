// The page's side of the host bridge (`bridge.ts`), one per page while this plugin is loaded, over the page's transport
// (`transport.ts`). In a browser tab (no app, no cross-origin parent) it does nothing and the page stays as it is. With
// a host it says `hello` at once, then its route and appearance, and listens to the host. Once values in its version
// came (in an app the first ones, before the page's first render: it starts with the page's host-lifetime objects,
// which the page renders after; framed, the host's first `show`, while the page has rendered already under the host's
// cover: ERNDL-1199, decided 19), it emulates the browser's overlay, applies those values and every change the host
// sends, and answers the app's pointer in the titlebar area with the control under it (`controls.ts`), with the latest
// values' number (a pointer given before, once they came); until then (an app of another version, malformed first
// values, a framed page before its first `show`) the page keeps its own layout and overlay, taking an earlier code's
// off (one it cannot take over: also when the app's global is gone), and answers nothing. It answers `ready` once at
// its start in an app and to each `show` the host sends after a commit or a `hello`: once the page's first frame with
// content is on screen and the frame with the latest values is, with the latest values' number (the host uncovers the
// page only on a `ready` with a number it sent after the document's commit: no flash). A page that comes back from the
// back-forward cache needs nothing of its own in an app (its `show` asks it); framed it says `hello` again, as the
// shell waits for one after the `bye` the page said on its departure port when it was hidden (`transport.ts`). A bridge
// that stops (an apply of the plugin replaced or removed it) says `bye`: the host asks again, so an answer of its about
// the pointer counts no more.
// Removed for good, it also takes the safe areas off the page, which is laid out as in a browser again (Astra, review
// round 7: else a removed bridge's last values stayed). It goes to the routes the host names (`route.ts`) and opens
// its own links under the host's link base (`links.ts`). A malformed message from the host is ignored and reported:
// the page keeps the values it had; one in another version is ignored quietly.

import {
	BACKGROUND_CONTEXT,
	checkValue,
	contribute,
	type FacetHost,
	type P3Principal,
	reportError,
} from "@earendil-works/p3/v1";
import {
	HostMessage,
	HostValues,
	inThisVersion,
	type PageMessage,
	type Point,
	type SafeAreas,
	VERSION,
} from "./bridge.ts";
import { TitlebarControls } from "./controls.ts";
import { HostLinks } from "./links.ts";
import { PageRoute } from "./route.ts";
import { applySafeAreas, emulateOverlay, type Overlay, withdrawLayout } from "./safe-areas.ts";
import { hostTransport, type Transport } from "./transport.ts";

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

/** The page's bridge to its host, or `undefined` without one. */
function pageBridge(): PageBridge | undefined {
	const transport = hostTransport();
	if (transport === undefined) {
		// An earlier code's layout, with the app's global gone since (Astra, review round 9); a browser's page has
		// none.
		withdrawLayout();
		return undefined;
	}
	return new PageBridge(transport);
}

/**
 * What the page keeps once values in its version came: the emulated overlay (none when the page's could not be
 * replaced) and its answers about the app's pointer.
 */
type Started = { readonly overlay: Overlay | undefined; readonly controls: TitlebarControls };

/** The page's bridge to its host over `transport`. */
class PageBridge {
	readonly #transport: Transport;
	readonly #stopListening: () => void;
	readonly #route: PageRoute;
	readonly #links = new HostLinks();
	/** The overlay and the answers about the pointer, once values in this version came. */
	#started: Started | undefined;
	/** The app's latest pointer while no values in this version came: the answers start with it. */
	#pointer: { readonly ask: number; readonly at: Point | null } | undefined;
	readonly #cancelFirst: () => void;
	/** Whether the page's first frame with content is on screen. */
	#shown = false;
	/** Whether the page owes the host `ready`: at its start, and after each `show` until it answered. */
	#owed = true;
	/** The number of the values applied last; 0 before any (the values a document starts with are numbered 0). */
	#sequence = 0;
	/** Whether the frame with the values applied last is on screen, while an answer is owed. */
	#settled = false;
	/** Cancels the wait for the frames after the values applied last. */
	#cancelSettle = (): void => {};
	/**
	 * Framed: the document hidden (a navigation, the back-forward cache) says `bye` on its departure port, one restored
	 * from the back-forward cache `hello`.
	 */
	readonly #hidden = (): void => {
		if (this.#transport.kind === "framed") this.#transport.depart();
	};
	readonly #restored = (event: PageTransitionEvent): void => {
		if (!event.persisted) return;
		this.#greet();
		this.#route.again();
	};

	constructor(transport: Transport) {
		this.#transport = transport;
		this.#greet();
		this.#stopListening = transport.listen((message, origin) => this.#received(message, origin));
		this.#route = new PageRoute((key, title) => this.#send({ kind: "route", version: VERSION, key, title }));
		if (transport.kind === "framed") {
			addEventListener("pagehide", this.#hidden);
			addEventListener("pageshow", this.#restored);
		}
		const values = transport.kind === "app" ? firstValues(transport.first) : undefined;
		if (values === undefined) {
			// The page keeps its own layout and overlay, not an earlier code's of this plugin, which it cannot take
			// over (Astra, review round 8: a bridge of another version kept the one before's for good); framed, the
			// first `show` brings the values.
			withdrawLayout();
		} else {
			this.#apply(values.safeAreas, values.sequence, values.linkBase, undefined);
		}
		this.#cancelFirst = whenShown(() => {
			this.#shown = true;
			this.#answer();
		});
	}

	/** Stops following the host and the page, and tells the host: its answers about the pointer stand no more. */
	stop(): void {
		this.#send({ kind: "bye", version: VERSION });
		this.#stopListening();
		removeEventListener("pagehide", this.#hidden);
		removeEventListener("pageshow", this.#restored);
		this.#route.stop();
		this.#links.stop();
		this.#started?.controls.stop();
		this.#cancelFirst();
		this.#cancelSettle();
	}

	/**
	 * Says `hello`, then the page's appearance: p3 has no light or dark preference of its own (the person's comes with
	 * p4's Preferences, ERNDL-1283), so it follows the system's scheme.
	 */
	#greet(): void {
		this.#send({ kind: "hello", version: VERSION });
		this.#send({ kind: "appearance", version: VERSION, preference: "system" });
	}

	#send(message: PageMessage): void {
		this.#transport.send(message);
	}

	/** Takes a message from the host on `origin` (a trust boundary); the message when it was valid (`transport.ts`). */
	#received(message: unknown, origin: string | undefined): HostMessage | undefined {
		if (!inThisVersion(message)) return undefined;
		const why = checkValue(HostMessage, message);
		if (why !== undefined) {
			reportError("host-bridge: a malformed message from the host", why, BACKGROUND_CONTEXT);
			return undefined;
		}
		// Checked against `HostMessage` just now.
		const checked = message as HostMessage;
		switch (checked.kind) {
			case "pointer":
				if (this.#started === undefined) this.#pointer = { ask: checked.ask, at: checked.at };
				else this.#started.controls.pointer(checked.ask, checked.at);
				return checked;
			case "navigate":
				if (this.#route.go(checked.key, checked.entry)) return checked;
				reportError("host-bridge: the host named no route of the page's", checked.key, BACKGROUND_CONTEXT);
				return undefined;
			case "show":
			case "safe-areas": {
				const { kind, safeAreas, sequence, linkBase } = checked;
				if (kind === "show") this.#owed = true;
				// Values the host sent before the ones applied (the first values read at the start can be newer than a
				// message still on its way): the page keeps the newer ones, and answers a late `show` with them.
				if (sequence > this.#sequence) this.#apply(safeAreas, sequence, linkBase, origin);
				else if (kind === "show") this.#settle();
				return checked;
			}
		}
	}

	/**
	 * Applies values numbered `sequence`, the link base among them as the host on `origin` gave it (the first values
	 * start the overlay and the controls); an answer owed waits for their frame.
	 */
	#apply(areas: SafeAreas, sequence: number, linkBase: string | undefined, origin: string | undefined): void {
		this.#sequence = sequence;
		this.#started ??= {
			overlay: emulateOverlay(),
			controls: new TitlebarControls((ask, control) =>
				this.#send({ kind: "pointer", version: VERSION, sequence: this.#sequence, ask, control }),
			),
		};
		applySafeAreas(areas, this.#started.overlay);
		this.#links.use(linkBase, origin);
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
	 * Answers the host with `ready` and the latest values' number once the page's first frame with content and the
	 * latest values' frame are on screen.
	 */
	#answer(): void {
		// Owed: only a wait for owed values settles, and the first frame with content comes before any answer.
		if (!this.#shown || !this.#settled) return;
		this.#owed = false;
		this.#send({ kind: "ready", version: VERSION, sequence: this.#sequence });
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
 * root, empty until the page's plugins render (`src/web/page.tsx`): the first contentful paint is theirs. A browser
 * that does not report paints (WebKit as Playwright ships it, where Radius's tests run) gives the render instead
 * (`whenRendered`); the macOS app's WKWebView reports them.
 */
function whenShown(done: () => void): () => void {
	// Feature detection: paint timing is missing in some engines, and observing a type an engine lacks reports nothing.
	if (!PerformanceObserver.supportedEntryTypes.includes("paint")) return whenRendered(done);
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
 * `whenShown` without paint timing (Astra, review round 1: the page never said `ready`): once the page's root has
 * content, two frames, the first painting it and the second beginning after that paint, as a reported paint and the
 * next frame are; the function it returns cancels.
 */
function whenRendered(done: () => void): () => void {
	// The base's page template has the root (`src/server.ts`), which the page renders into (`src/web/page.tsx`).
	const root = document.getElementById("root")!;
	let cancelFrames = (): void => {};
	const rendered = new MutationObserver(() => {
		if (root.firstChild === null) return;
		rendered.disconnect();
		cancelFrames = afterFrames(2, done);
	});
	if (root.firstChild === null) rendered.observe(root, { childList: true });
	else cancelFrames = afterFrames(2, done);
	return () => {
		rendered.disconnect();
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
