// The page's side of the host bridge (`bridge.ts`; the rules: ERNDL-1474, section 4), one per page while this plugin
// is loaded, over the page's transport (`transport.ts`). In a browser tab (no app, no cross-origin parent) it does
// nothing and the page stays as it is. With a host it says `hello` at once, with its light or dark preference, and
// then waits for the host's `hello`; the page renders meanwhile as in a browser, under the host's cover. Each host
// `hello` brings the values and the capabilities (a change before the first is ignored): the page emulates the
// browser's overlay and applies the values (`safe-areas.ts`), follows the capabilities (the pointer's answers,
// `controls.ts`; the route, `route.ts`), opens its own links under the link base and tells it on (`links.ts`), and owes
// `ready`: once its first frame with content is on screen and the frame with the latest values is, it answers once,
// with the latest values' number. A change of the values is applied and not answered.
//
// It says `bye` when the document is hidden (a navigation, a reload, the back-forward cache; framed on the departure
// port) and when it stops (an apply of the plugin replaced or removed it). A hidden document's visit ends with its
// `bye` (ERNDL-1474, section 4): no route, no answer about the pointer and no `ready` owed from then on, the values
// before the next host `hello` not applied; the values applied, their number and the framed host's origin stay. A
// document restored from the back-forward cache says `hello` again and speaks nothing else until the host's `hello`
// answers it. Removed for good, it takes the values off the page, which is laid out as in a browser again. A bridge
// replaced by an apply keeps the layout as it is until the next code's host `hello`. A message in another version, or
// of a kind the page does not know, is ignored quietly; a known one that does not fit is ignored and reported.

import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/p4/v1";
import {
	type Appearance,
	type Capability,
	type HostMessage,
	type PageMessage,
	readHostMessage,
	type Values,
	VERSION,
} from "./bridge.ts";
import { TitlebarControls } from "./controls.ts";
import { HostLinks } from "./links.ts";
import { PageRoute } from "./route.ts";
import { applySafeAreas, emulateOverlay, type Overlay, withdrawLayout } from "./safe-areas.ts";
import { hostTransport, type Transport } from "./transport.ts";

/**
 * Starts the page's bridge to its host, telling `linkBase` the host's link base at each change (`null`: none);
 * `undefined` without a host. `stop` ends it (the web facet, `web.tsx`; the shared stand-in, `test/fixture/`, starts
 * it alone).
 */
export function pageBridge(linkBase: (base: string | null) => void): { stop(): void } | undefined {
	const transport = hostTransport();
	if (transport === undefined) {
		// An earlier code's layout, with the host gone since; a browser's page has none.
		withdrawLayout();
		return undefined;
	}
	return new PageBridge(transport, linkBase);
}

/**
 * What the page keeps once the host's values came: the emulated overlay (none when the page's could not be replaced)
 * and its answers about the host's pointer.
 */
type Started = { readonly overlay: Overlay | undefined; readonly controls: TitlebarControls };

/**
 * The page's light or dark preference. p4 has no theme preference yet (target §16's `chrome.theme`, ERNDL-1283,
 * planned): the page follows the system's scheme, so `appearance` is never sent; with the preference the bridge sends
 * it on each change.
 */
const APPEARANCE: Appearance = "system";

/** The page's bridge to its host over `transport`. */
class PageBridge {
	readonly #transport: Transport;
	readonly #stopListening: () => void;
	readonly #links: HostLinks;
	/** The overlay and the answers about the pointer, once the host's values came. */
	#started: Started | undefined;
	/** Whether this visit's handshake is answered: from a host `hello` until the document is hidden. */
	#answered = false;
	/** The capabilities the host named in its latest `hello`. */
	#capabilities: ReadonlySet<string> = new Set();
	/** The page's route as the host sees it, while the host speaks `route`. */
	#route: PageRoute | undefined;
	readonly #cancelFirst: () => void;
	/** Whether the page's first frame with content is on screen. */
	#shown = false;
	/** Whether the page owes the host `ready`: after each host `hello` until it answered. */
	#owed = false;
	/** The number of the values applied last; 0 before any (the host's numbers start at 1). */
	#sequence = 0;
	/** Whether the frame with the values applied last is on screen, while an answer is owed. */
	#settled = false;
	/** Cancels the wait for the frames after the values applied last. */
	#cancelSettle = (): void => {};
	readonly #hidden = (): void => {
		this.#endVisit();
		this.#transport.depart();
	};
	readonly #restored = (event: PageTransitionEvent): void => {
		if (event.persisted) this.#greet();
	};

	constructor(transport: Transport, linkBase: (base: string | null) => void) {
		this.#transport = transport;
		this.#links = new HostLinks(linkBase);
		this.#stopListening = transport.listen((message, origin) => this.#received(message, origin));
		addEventListener("pagehide", this.#hidden);
		addEventListener("pageshow", this.#restored);
		this.#greet();
		this.#cancelFirst = whenShown(() => {
			this.#shown = true;
			this.#answer();
		});
	}

	/** Stops following the host and the page, and tells the host: its answers stand no more. */
	stop(): void {
		this.#send({ kind: "bye", version: VERSION });
		this.#stopListening();
		removeEventListener("pagehide", this.#hidden);
		removeEventListener("pageshow", this.#restored);
		this.#route?.stop();
		this.#links.stop();
		this.#started?.controls.stop();
		this.#cancelFirst();
		this.#cancelSettle();
	}

	/**
	 * Ends the visit's handshake: its route, its answers about the pointer and an owed `ready` (ERNDL-1474, section 4:
	 * the host forgets them at `bye`); the values applied, their number and the transport's origin stay for the next.
	 */
	#endVisit(): void {
		this.#answered = false;
		this.#capabilities = new Set();
		this.#route?.stop();
		this.#route = undefined;
		this.#started?.controls.stop();
		this.#owed = false;
		this.#cancelSettle();
	}

	#greet(): void {
		this.#send({ kind: "hello", version: VERSION, appearance: APPEARANCE });
	}

	#send(message: PageMessage): void {
		this.#transport.send(message);
	}

	/** Takes a message from the host on `origin` (a trust boundary); the message when it was valid (`transport.ts`). */
	#received(message: unknown, origin: string | undefined): HostMessage | undefined {
		const reading = readHostMessage(message);
		if (reading.kind === "report") {
			reportError("host-bridge: a malformed message from the host", reading.why, BACKGROUND_CONTEXT);
			return undefined;
		}
		if (reading.kind !== "take") return undefined;
		const checked = reading.message;
		switch (checked.kind) {
			case "hello":
				this.#hello(checked.values, checked.sequence, new Set(checked.capabilities), origin);
				return checked;
			case "values":
				// Before the visit's host `hello` the values are not this visit's (ERNDL-1474, section 4): a change on its
				// way into a new document, or one for the visit a hidden document ended; the `hello` brings the values.
				if (!this.#answered) return undefined;
				if (checked.sequence > this.#sequence) this.#apply(checked.values, checked.sequence, origin);
				return checked;
			case "pointer":
				if (this.#started === undefined || !this.#answered || !this.#speaks("pointer")) return undefined;
				this.#started.controls.pointer(checked.ask, checked.at);
				return checked;
			case "navigate":
				if (this.#route === undefined) return undefined;
				if (this.#route.go(checked.key, checked.entry)) return checked;
				reportError("host-bridge: the host named no route of the page's", checked.key, BACKGROUND_CONTEXT);
				return undefined;
		}
	}

	/**
	 * The host's `hello`: its capabilities from now on, its values applied when newer than the page's, and `ready`
	 * owed (with the page's newer number when the values are older).
	 */
	#hello(values: Values, sequence: number, capabilities: ReadonlySet<string>, origin: string | undefined): void {
		this.#answered = true;
		this.#capabilities = capabilities;
		this.#owed = true;
		if (sequence > this.#sequence) this.#apply(values, sequence, origin);
		else this.#settle();
		// A host that no longer names `pointer` gets no answer more, also not for a pointer that rests (Astra, review of
		// ERNDL-1084's migration, round 30); one that names it again gives the pointer again.
		if (!this.#speaks("pointer")) this.#started?.controls.stop();
		if (!this.#speaks("route")) {
			this.#route?.stop();
			this.#route = undefined;
		} else if (this.#route === undefined) {
			this.#route = new PageRoute((key, title, entry) =>
				this.#send({ kind: "route", version: VERSION, key, title, entry }),
			);
		} else {
			// A new handshake: the host forgot what the document reported before.
			this.#route.again();
		}
	}

	#speaks(capability: Capability): boolean {
		return this.#capabilities.has(capability);
	}

	/**
	 * Applies values numbered `sequence`, the link base among them as the host on `origin` gave it (the first values
	 * start the overlay and the controls); an answer owed waits for their frame.
	 */
	#apply(values: Values, sequence: number, origin: string | undefined): void {
		this.#sequence = sequence;
		this.#started ??= {
			overlay: emulateOverlay(),
			controls: new TitlebarControls((ask, control) =>
				this.#send({ kind: "pointer", version: VERSION, sequence: this.#sequence, ask, control }),
			),
		};
		applySafeAreas(values, this.#started.overlay);
		this.#links.use(values.linkBase, origin);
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
		if (!this.#owed || !this.#shown || !this.#settled) return;
		this.#owed = false;
		this.#send({ kind: "ready", version: VERSION, sequence: this.#sequence });
	}
}

/**
 * Calls `done` once the page's first frame with content is on screen (a frame later when it already was: this plugin
 * applied to a rendered page); the function it returns cancels. Events only, never a wait of a set time: the first
 * contentful paint was reported, which Chromium (WebView2) does only once that frame is on screen; then the next frame
 * began, which WebKit does only once the app took the frame before (a message sent right after a paint can reach the
 * app before that frame does: measured, 7 starts in 10 on macOS). The base's page template has only the root, empty
 * until the page's plugins render (`src/web/page.tsx`): the first contentful paint is theirs. A browser that does not
 * report paints (WebKit as Playwright ships it, where Radius's tests run) gives the render instead (`whenRendered`);
 * the macOS app's WKWebView reports them.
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
 * `whenShown` without paint timing: once the page's root has content, two frames, the first painting it and the
 * second beginning after that paint, as a reported paint and the next frame are; the function it returns cancels.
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
