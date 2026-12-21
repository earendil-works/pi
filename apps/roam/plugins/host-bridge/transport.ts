// How the page's messages reach its host and the host's reach the page (`spec/README.md`, "Transports"): an app's
// channel, else `postMessage` with a parent of another origin (the Radius shell), else no host. Every host message is
// read here, at the boundary, and only then may it pin the framed host's origin or give the departure port.

import type { HostMessage, PageMessage } from "./spec/schemas.ts";
import { CHANNEL, HANDLER, HOST_EVENT, VERSION } from "./spec/wire.ts";

/**
 * A transport to the host: `send` a message; `depart`, the document is hidden: its `bye` goes (framed: on the departure
 * port) and nothing more is taken until `arrive`, its restore from the back-forward cache; `listen` reads each host
 * message with `read` and hands those it takes to `received` with the origin they came from (framed; `undefined` from
 * an app); the function it returns stops it.
 */
export type Transport = {
	send(message: PageMessage): void;
	depart(): void;
	arrive(): void;
	listen<M extends { readonly kind: string }>(
		read: Reader<M>,
		received: (message: M, origin: string | undefined) => void,
	): () => void;
};

/** A bridge's reader of whatever a host sent (a trust boundary): the message it takes, or `undefined`. */
export type Reader<M extends { readonly kind: string }> = (value: unknown) => M | undefined;

/** A message on the framed transport: the envelope that keeps the bridge's messages apart from other `postMessage`s. */
type Framed = { readonly channel: typeof CHANNEL; readonly message: HostMessage | PageMessage };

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
export function appChannel(): Channel | undefined {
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
	/** From the document's `depart` until its `arrive`: its visit has ended, and nothing the host sends is taken. */
	let hidden = false;
	return {
		send,
		depart: () => {
			hidden = true;
			send({ kind: "bye", version: VERSION });
		},
		arrive: () => {
			hidden = false;
		},
		listen: (read, received) => {
			const listener = (event: Event) => {
				if (hidden) return;
				// The app dispatches `HOST_EVENT` as a `CustomEvent`; its `detail` is whatever the app sent (`read` checks it).
				const message = read((event as CustomEvent<unknown>).detail);
				if (message !== undefined) received(message, undefined);
			};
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

/**
 * The framed transport to `parent`. Nothing in the page's HTML names the shell's origin, so the page's `hello` goes to
 * any origin (it carries only the version and the preference), and the first host `hello` taken pins it: from then on
 * messages go to that origin only and come from it only. Nothing else is sent before: every other message answers a
 * host `hello`, and the stop's `bye` with none taken tells nobody anything.
 */
function framedTransport(parent: Window): Transport {
	let origin: string | undefined;
	/** The port the latest host `hello` taken transferred: a hidden document's window is gone, so its `bye` goes here. */
	let departure: MessagePort | undefined;
	/** From the document's `depart` until its `arrive`: nothing taken, so no effect on the origin or the port either. */
	let hidden = false;
	return {
		send: (message) => {
			if (origin !== undefined) post(parent, message, origin);
			else if (message.kind === "hello") post(parent, message, "*");
		},
		depart: () => {
			hidden = true;
			const framed: Framed = { channel: CHANNEL, message: { kind: "bye", version: VERSION } };
			departure?.postMessage(framed);
		},
		arrive: () => {
			hidden = false;
		},
		listen: (read, received) => {
			const listener = (event: MessageEvent<unknown>) => {
				if (hidden || event.source !== parent || (origin !== undefined && event.origin !== origin)) return;
				const envelope = enveloped(event.data);
				if (envelope === undefined) return;
				const message = read(envelope.message);
				if (message === undefined) return;
				if (message.kind === "hello") {
					origin = event.origin;
					if (event.ports.length === 1) {
						departure?.close();
						departure = event.ports[0];
					}
				}
				received(message, event.origin);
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

/** Posts `message` to `parent` in the envelope, for `origin`. */
function post(parent: Window, message: PageMessage, origin: string): void {
	const framed: Framed = { channel: CHANNEL, message };
	parent.postMessage(framed, origin);
}

/**
 * `data` when it is a framed envelope (`{ channel: CHANNEL, message }`, nothing else), or `undefined` for anything else
 * another `postMessage` user sent (a trust boundary: whatever the parent posted; the message is the reader's to check).
 */
function enveloped(data: unknown): { readonly message: unknown } | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const keys = Object.keys(data);
	if (keys.length !== 2 || !("channel" in data) || data.channel !== CHANNEL || !("message" in data)) return undefined;
	return data;
}
