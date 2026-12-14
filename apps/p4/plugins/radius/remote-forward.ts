// Where the host link sends a channel naming one of this device's forwards (`remote-link.ts`), as pi-env's forward
// proxy does on a Radius machine, so a program behaves the same behind either: to the forward's port on `localhost`,
// HTTP or WebSocket, never p4's own port. Who: the owner on any forward (unless the request's `Origin` is a page that
// must not use the owner's access, `forward-origin.ts`: 403), nobody signed in only on a public forward, at most
// `VISITORS` of them at once per kind (beyond: 503, or 1008 for a WebSocket); anything else, and an unknown forward,
// looks unknown (404, or 1008 for a WebSocket), so a forward that is not public doesn't show. The request's head as
// the program gets it: `Host` its own `localhost:<port>`, an `Origin` of the forward's public origin its own
// `http://localhost:<port>`, `X-Forwarded-Host` and `-Proto` naming the public origin, the cookies (cortex keeps only
// the forward's own), and no hop-by-hop or client address headers, nor the marks of p4's own channels.

import { ownerAdmitted } from "./forward-origin.ts";
import type { LoopbackTarget } from "./remote-channel.ts";
import type { RequestHead } from "./remote-protocol.ts";

/** A forward as the link routes it: its port, and whether anyone may open it without signing in. */
export type LinkForward = { readonly port: number; readonly public: boolean };

/** Who opened a forward channel: the owner, nobody signed in (a public forward's visitor), or anyone else. */
export type ForwardCaller = "owner" | "anonymous" | "other";

/** A forward channel as the relay opened it, and what the link knows to route it. */
export type ForwardAsk = {
	readonly kind: "http" | "ws";
	readonly head: RequestHead;
	readonly publicOrigin: string;
	readonly caller: ForwardCaller;
	/** The forward it names; `undefined`: this device has none of that id. */
	readonly forward: LinkForward | undefined;
	/** p4's own port, once it listens. */
	readonly ownPort: number | undefined;
	/** The visitors' channels of this kind open now. */
	readonly visitors: number;
};

/**
 * Where a forward channel goes: to the program (`visitor`: counted among the visitors), or answered: unknown (404 /
 * 1008), refused by its `Origin` (403 / 1008), too many visitors (503 / 1008).
 */
export type ForwardRoute =
	| {
			readonly kind: "open";
			readonly target: LoopbackTarget;
			readonly headers: [string, string][];
			readonly visitor: boolean;
	  }
	| { readonly kind: "answer"; readonly status: 403 | 404 | 503; readonly text: string };

/** The most channels of each kind visitors of this device's public forwards have open at once (pi-env's limits). */
export const VISITORS = { ws: 8, http: 32 } as const;

/** What an unknown forward answers. */
const UNKNOWN = { kind: "answer", status: 404, text: "This port forward does not exist (any more).\n" } as const;

const FOREIGN = {
	kind: "answer",
	status: 403,
	text: "This page may not send requests to this port forward.\n",
} as const;

const BUSY = {
	kind: "answer",
	status: 503,
	text: "This port forward has too many visitors right now; try again later.\n",
} as const;

/** Where the forward channel `ask` describes goes (see the file's head). */
export function forwardRoute(ask: ForwardAsk): ForwardRoute {
	const { forward, caller, head } = ask;
	if (forward === undefined || forward.port === ask.ownPort || caller === "other") return UNKNOWN;
	if (caller === "anonymous" && !forward.public) return UNKNOWN;
	if (caller === "owner" && !ownerAdmitted(ask.kind, head.method, valuesOf(head, "origin"), ask.publicOrigin)) {
		return FOREIGN;
	}
	const visitor = caller === "anonymous";
	if (visitor && ask.visitors >= VISITORS[ask.kind]) return BUSY;
	const target = { host: "localhost", port: forward.port } as const;
	return { kind: "open", target, headers: programHeaders(head, ask.publicOrigin, forward.port), visitor };
}

/**
 * Request headers never passed on: hop-by-hop ones, `Expect`, the `Host` (the program's own goes instead), the
 * WebSocket handshake's (the loopback socket makes its own), and the client's address.
 */
const DROPPED: ReadonlySet<string> = new Set([
	"connection",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"proxy-connection",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
	"expect",
	"host",
	"sec-websocket-key",
	"sec-websocket-version",
	"sec-websocket-extensions",
	"sec-websocket-protocol",
	"forwarded",
	"x-real-ip",
]);

/** The prefix of the marks of p4's own channels (`remote-mark.ts`): never on a forward's request. */
const MARKS = "x-pi-radius-";

/** The program's request headers for `head`, a channel at `publicOrigin` to `port` (see the file's head). */
function programHeaders(head: RequestHead, publicOrigin: string, port: number): [string, string][] {
	const own = `localhost:${port}`;
	const headers: [string, string][] = [["host", own]];
	// The schema checked two strings per pair.
	for (const [raw = "", value = ""] of head.headers) {
		const name = raw.toLowerCase();
		if (DROPPED.has(name) || name.startsWith("x-forwarded-") || name.startsWith(MARKS)) continue;
		headers.push([name, name === "origin" && value === publicOrigin ? `http://${own}` : value]);
	}
	const url = new URL(publicOrigin);
	headers.push(["x-forwarded-host", url.host], ["x-forwarded-proto", url.protocol.slice(0, -1)]);
	return headers;
}

/** Every value of header `name` in `head`. */
function valuesOf(head: RequestHead, name: string): string[] {
	// The schema checked two strings per pair.
	return head.headers.filter(([raw = ""]) => raw.toLowerCase() === name).map(([, value = ""]) => value);
}
