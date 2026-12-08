// The host bridge's transports (ERNDL-1474, section 7): how the page's messages reach its host and the host's reach the
// page. An app's channel (WebKit's handler `piHost`, the macOS app; WebView2's `chrome.webview`, the Windows app)
// always wins, also when its page is framed; its messages come as `HOST_EVENT` on `window`. Without one, a page framed
// by a parent of another origin speaks `postMessage` with that parent: the Radius shell, the only framer the Pi's CSP
// allows (`frame-ancestors` from the relay's verified framer). Anything else (a tab, a same-origin parent such as an
// artifact preview) has no host and no transport.
//
// Framed, the transport does not know its parent's origin: nothing is put into the page's HTML. It posts `hello` for
// any origin (it carries only the version and the preference) and takes the parent's messages from any origin until a
// valid host `hello` came (the bridge says so); from then on it posts to that origin only and takes only its messages.
// Messages sent before that wait, the latest of each kind, and go once the origin is known (a `hello` once known goes
// there too); a `hello` starts over (it clears what waits), and a `bye` never waits: one sent then clears what waits
// and goes nowhere, so a document hidden before the shell answered and restored from the back-forward cache never says
// a `bye` after its next `hello`. Each valid host `hello` that transfers one port gives the document its departure port
// (the latest only): a hidden document's window is gone by the time its message arrives (it comes with no `source`), so
// its `bye` goes there (`depart`).

import type { Framed, HostMessage, PageMessage } from "./bridge.ts";
import { CHANNEL, HANDLER, HOST_EVENT, VERSION } from "./wire.ts";

/**
 * A transport to the host: `send` a message; `depart`, the `bye` of a document being hidden (framed: on the departure
 * port); `listen` hands each host message (unchecked: a trust boundary) to `received` with the origin it came from
 * (framed; `undefined` from an app), and the function it returns stops listening.
 */
export type Transport = {
	send(message: PageMessage): void;
	depart(): void;
	listen(received: Received): () => void;
};

/**
 * Takes a host's message from `origin` (`undefined`: the app's); the kind of the message when it was valid (a `hello`
 * fixes a framed host's origin), or `undefined`: no valid one.
 */
export type Received = (message: unknown, origin: string | undefined) => Taken | undefined;

/** A valid host message, as far as the transport reads it. */
export type Taken = { readonly kind: HostMessage["kind"] };

/** The page's transport to its host, or `undefined` without a host (a browser tab, a same-origin frame). */
export function hostTransport(): Transport | undefined {
	const channel = appChannel();
	if (channel !== undefined) return appTransport(channel);
	const parent = crossOriginParent();
	return parent === undefined ? undefined : framedTransport(parent);
}

/** Where the page posts its messages to an app. */
type Channel = { postMessage(message: unknown): void };

/** The app's channel, if the page is shown by an app: WebKit's handler or WebView2's channel. */
function appChannel(): Channel | undefined {
	// Feature detection: the web view puts the channel there in an app only. An element named `webkit` or `chrome` is
	// no channel (it has no such member).
	const page = globalThis as {
		readonly webkit?: { readonly messageHandlers?: Record<string, Channel | undefined> };
		readonly chrome?: { readonly webview?: Channel };
	};
	const channel = page.webkit?.messageHandlers?.[HANDLER] ?? page.chrome?.webview;
	return typeof channel?.postMessage === "function" ? channel : undefined;
}

/** The app's transport: its channel one way, `HOST_EVENT` on `window` the other. */
function appTransport(channel: Channel): Transport {
	const send = (message: PageMessage) => channel.postMessage(message);
	return {
		send,
		depart: () => send({ kind: "bye", version: VERSION }),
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
	/** The port the latest valid host `hello` transferred, where this document says `bye` when it is hidden. */
	let departure: MessagePort | undefined;
	const post = (message: PageMessage, to: string) => {
		const framed: Framed = { channel: CHANNEL, message };
		parent.postMessage(framed, to);
	};
	return {
		send: (message) => {
			if (message.kind === "hello") {
				waiting.clear();
				// Once the shell's origin is known, only to it (a restored document's `hello` too).
				post(message, origin ?? "*");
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
				if (taken.kind === "hello" && event.ports.length === 1) {
					departure?.close();
					departure = event.ports[0];
				}
				// Only the host's `hello` fixes its origin (ERNDL-1474, section 7).
				if (origin !== undefined || taken.kind !== "hello") return;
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
