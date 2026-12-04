// How p3 tells the stand-in's loopback requests from everyone else's: the stand-in marks each with a secret of its
// object (random, never stored), the public origin Radius named and the shell that may frame the page; the relay
// `verify` it contributes to Chord's `Http` admits a request only with that secret. Part of the relay stand-in
// (`server.ts` says what it is for).

import { randomBytes, timingSafeEqual } from "node:crypto";
import type { HttpRelay } from "@earendil-works/p3/v1/server";
import type { RequestHead } from "./protocol.ts";

/** The relay's name: Chord's provenance of the requests it verified (`{ kind: "relayed", relay }`). */
export const RELAY = "relay-stand-in";

const SECRET = "x-relay-stand-in-secret";

const ORIGIN = "x-relay-stand-in-origin";

const SHELL = "x-relay-stand-in-shell";

/** Request headers the stand-in never passes on: hop-by-hop ones, the cookie, the handshake's, its own. */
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
	"content-length",
	"cookie",
	"sec-websocket-key",
	"sec-websocket-version",
	"sec-websocket-extensions",
	"sec-websocket-protocol",
	"x-radius-shell-origin",
	SECRET,
	ORIGIN,
	SHELL,
]);

/** The marks on the stand-in's loopback requests, and the relay that recognizes them. */
export class RelayMark {
	readonly #secret = Buffer.from(randomBytes(32).toString("hex"));
	/** Chord's relay: answers a request carrying the secret with its marked origins, any other with `undefined`. */
	readonly relay: HttpRelay = { name: RELAY, verify: (request) => this.#verify(request.headers) };

	/**
	 * The headers of the loopback request for `head`, a channel Radius opened at `publicOrigin`: the browser's without
	 * hop-by-hop ones, its cookie (who it is comes from Radius alone), the forwarded ones and the WebSocket handshake's;
	 * plus the forwarded host (so Chord asks the relays), the secret, the origin and the shell from `x-radius-shell-origin`
	 * when it is `shell`, the one the configuration lets frame the page.
	 */
	headers(head: RequestHead, publicOrigin: string, shell: string): Record<string, string> {
		const headers: Record<string, string> = {};
		let framer = "";
		// The schema checked two strings per pair.
		for (const [raw = "", value = ""] of head.headers) {
			const name = raw.toLowerCase();
			if (name === "x-radius-shell-origin") framer = value;
			if (DROPPED.has(name) || name === "forwarded" || name.startsWith("x-forwarded-")) continue;
			headers[name] = headers[name] === undefined ? value : `${headers[name]}, ${value}`;
		}
		headers["x-forwarded-host"] = new URL(publicOrigin).host;
		headers[SECRET] = this.#secret.toString();
		headers[ORIGIN] = publicOrigin;
		if (framer === shell) headers[SHELL] = shell;
		return headers;
	}

	/** The marked origins of a request carrying the secret. Chord asks only for forwarded requests on loopback. */
	#verify(headers: Headers): { readonly origin: string; readonly framer?: string } | undefined {
		const presented = Buffer.from(headers.get(SECRET) ?? "");
		if (presented.length !== this.#secret.length || !timingSafeEqual(presented, this.#secret)) return undefined;
		// Chord refuses (and reports) an origin that is not exactly one.
		const origin = headers.get(ORIGIN) ?? "";
		const framer = headers.get(SHELL);
		return framer === null ? { origin } : { origin, framer };
	}
}
