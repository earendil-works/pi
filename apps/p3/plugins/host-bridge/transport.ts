// The host bridge's transports (`bridge.ts`, "Transports"): how the page's messages reach its host and the host's reach
// the page. An app (`window.piHost`, the window's own property, defined before the page's scripts: the macOS app with
// WebKit's handler, the Windows app with WebView2's channel) always wins, also when its page is framed. Without one, a
// page framed by a parent of another origin speaks `postMessage` with that parent: the Radius shell, the only framer
// the Pi's CSP allows (`frame-ancestors` from the relay's verified framer). Anything else (a tab, a same-origin parent
// such as an artifact preview) has no host and no transport.
//
// Framed, the transport does not know its parent's origin: nothing is put into the page's HTML (ERNDL-1199, decided
// 17). It posts `hello` for any origin (it carries only the version) and takes the parent's messages from any origin
// until one is valid (the bridge says so); from then on it posts to that origin only and takes only its messages.
// Messages sent before that wait, the latest of each kind, and go once the origin is known; a `hello` starts over (it
// clears what waits), and a `bye` never waits: one sent then clears what waits and goes nowhere, so a document hidden
// before the shell answered and restored from the back-forward cache never says a `bye` after its next `hello` (Opus
// and Astra, review round 1). A valid `show` that transfers one port gives the document its departure port (the latest
// only; `depart` says `bye` there, `bridge.ts`), closed when the transport stops.

import { CHANNEL, type Framed, HANDLER, HOST_EVENT, type HostMessage, type PageMessage, VERSION } from "./bridge.ts";

/**
 * A transport: `app` with the app's first values (`window.piHost`, whatever it holds), or `framed`, which also says
 * `bye` on its departure port when the document is hidden (`depart`). `listen` hands each message (unchecked: a trust
 * boundary) to `received` with the origin it came from (framed; `undefined` from an app); the function it returns stops
 * listening.
 */
export type Transport =
	| {
			readonly kind: "app";
			readonly first: unknown;
			send(message: PageMessage): void;
			listen(received: Received): () => void;
	  }
	| {
			readonly kind: "framed";
			send(message: PageMessage): void;
			/** Says `bye` on the departure port only; nothing before the first `show` (the host showed nothing yet). */
			depart(): void;
			listen(received: Received): () => void;
	  };

/** Takes a host's message from `origin` (`undefined`: the app's); the message checked, or `undefined`: no valid one. */
export type Received = (message: unknown, origin: string | undefined) => HostMessage | undefined;

/** The page's transport to its host, or `undefined` without a host (a browser tab, a same-origin frame). */
export function hostTransport(): Transport | undefined {
	// A trust boundary: the app's global, or whatever else the page put there. Only the window's own property counts:
	// an element with the id `piHost` is found under that name too (the window's named properties), but is no app's.
	if (Object.hasOwn(globalThis, "piHost")) {
		const global: unknown = Reflect.get(globalThis, "piHost");
		// Any other value of the global is no app's, but no page of a framing host has one either.
		return typeof global === "object" && global !== null ? appTransport(global) : undefined;
	}
	const parent = crossOriginParent();
	return parent === undefined ? undefined : framedTransport(parent);
}

/** The app's transport: WebKit's handler or WebView2's channel one way, `HOST_EVENT` on `window` the other. */
function appTransport(first: object): Transport {
	return {
		kind: "app",
		first,
		send: (message) => {
			type Channel = { postMessage(message: unknown): void };
			// Feature detection: the app's channel, which the web view puts there in the app only.
			const page = globalThis as {
				readonly webkit?: { readonly messageHandlers?: Record<string, Channel> };
				readonly chrome?: { readonly webview?: Channel };
			};
			(page.webkit?.messageHandlers?.[HANDLER] ?? page.chrome?.webview)?.postMessage(message);
		},
		listen: (received) => {
			const listener = (event: Event) => void received((event as CustomEvent<unknown>).detail, undefined);
			addEventListener(HOST_EVENT, listener);
			return () => removeEventListener(HOST_EVENT, listener);
		},
	};
}

/** The page's parent when it is a window of another origin (its location cannot be read), else `undefined`. */
function crossOriginParent(): Window | undefined {
	if (window.parent === window) return undefined;
	try {
		// Readable only on the page's own origin: a same-origin parent is no host.
		void window.parent.location.href;
		return undefined;
	} catch {
		return window.parent;
	}
}

/** The framed transport to `parent` (see the header). */
function framedTransport(parent: Window): Transport {
	let origin: string | undefined;
	/** What waits for the parent's origin: the latest message of each kind. */
	const waiting = new Map<PageMessage["kind"], PageMessage>();
	/** The port the latest valid `show` transferred, where this document says `bye` when it is hidden. */
	let departure: MessagePort | undefined;
	const post = (message: PageMessage, to: string) => {
		const framed: Framed = { channel: CHANNEL, message };
		parent.postMessage(framed, to);
	};
	return {
		kind: "framed",
		send: (message) => {
			if (message.kind === "hello") {
				waiting.clear();
				post(message, "*");
			} else if (origin !== undefined) post(message, origin);
			else if (message.kind === "bye") waiting.clear();
			else {
				// Map order is the first insertion's: a later message of a kind replaces it in its place.
				waiting.set(message.kind, message);
			}
		},
		depart: () => {
			const framed: Framed = { channel: CHANNEL, message: { kind: "bye", version: VERSION } };
			departure?.postMessage(framed);
		},
		listen: (received) => {
			const listener = (event: MessageEvent<unknown>) => {
				if (event.source !== parent || (origin !== undefined && event.origin !== origin)) return;
				const message = enveloped(event.data);
				const taken = message === undefined ? undefined : received(message, event.origin);
				if (taken === undefined) return;
				if (taken.kind === "show" && event.ports.length === 1) {
					departure?.close();
					departure = event.ports[0];
				}
				if (origin !== undefined) return;
				origin = event.origin;
				for (const waited of waiting.values()) post(waited, origin);
				waiting.clear();
			};
			addEventListener("message", listener);
			return () => {
				removeEventListener("message", listener);
				departure?.close();
				departure = undefined;
			};
		},
	};
}

/**
 * The message in a framed envelope (`{ channel: CHANNEL, message }`, nothing else), or `undefined` for anything else
 * another `postMessage` user sent (a trust boundary: whatever the parent posted).
 */
function enveloped(data: unknown): unknown {
	if (typeof data !== "object" || data === null) return undefined;
	const keys = Object.keys(data);
	if (keys.length !== 2 || !("channel" in data) || data.channel !== CHANNEL || !("message" in data)) return undefined;
	return data.message;
}
