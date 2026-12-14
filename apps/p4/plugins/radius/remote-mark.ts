// How p4 tells the host link's loopback requests from everyone else's: each carries a secret of the remote object
// (random, never stored), the public origin Radius named for its channel, the shell that may frame the page (only
// Radius's own, as cortex names it), and the Radius principal that opened the channel. The relay `verify` contributed
// to Chord's `Http` admits a forwarded request on loopback only with that secret (compared in constant time), as
// relayed from that origin; the sign-in route reads the principal of a request it admitted (`principalOf`). Whatever
// the browser sent under these names is dropped, so only the link sets them.

import { randomBytes, timingSafeEqual } from "node:crypto";
import type { HttpRelay, HttpRequest } from "@earendil-works/p4/v1/server";
import type { RequestHead } from "./remote-protocol.ts";

/** The relay's name: Chord's provenance of the requests it verified (`{ kind: "relayed", relay }`). */
export const RELAY = "pi.radius";

/** The prefix of every mark: a browser's header under it is dropped. */
const PREFIX = "x-pi-radius-";

const SECRET = `${PREFIX}secret`;

const ORIGIN = `${PREFIX}origin`;

const SHELL = `${PREFIX}shell`;

const PRINCIPAL = `${PREFIX}principal`;

const ORGANIZATION = `${PREFIX}organization`;

/** The header in which cortex names the shell that frames the Pi's page (it drops one a browser sent). */
const SHELL_ORIGIN = "x-radius-shell-origin";

/**
 * Request headers never passed on: hop-by-hop ones, the `Host` (loopback's own goes instead), `Expect`, the cookie
 * (who it is comes from Radius alone, and cortex drops cookies anyway), the WebSocket handshake's (the loopback socket
 * makes its own), the shell's.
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
	"cookie",
	"sec-websocket-key",
	"sec-websocket-version",
	"sec-websocket-extensions",
	"sec-websocket-protocol",
	SHELL_ORIGIN,
]);

/** Who opened a channel and where: the public origin Radius named, and the principal (its id and organization). */
export type ChannelMarks = {
	readonly publicOrigin: string;
	readonly principal: string;
	readonly organization: string;
};

/** A principal a relayed request was opened by: its id and its organization's. */
export type MarkedPrincipal = { readonly principal: string; readonly organization: string };

/** The marks on the host link's loopback requests, and the relay that recognizes them. */
export class RemoteMark {
	readonly #secret = Buffer.from(randomBytes(32).toString("hex"));
	/** Chord's relay: answers a request carrying the secret with its marked origins, any other with `undefined`. */
	readonly relay: HttpRelay = { name: RELAY, verify: (request) => this.#verify(request.headers) };

	/**
	 * The loopback request's headers for `head`, a channel `marks` describes, to p4 at `host` (`127.0.0.1:<port>`): the
	 * browser's without the dropped ones, forwarded ones and any mark, in their order (a repeated header stays
	 * repeated); then the forwarded host (so Chord asks the relays) and the marks, the shell only when cortex named
	 * `shell`, the one expected (`undefined`: none may frame the page).
	 */
	headers(head: RequestHead, marks: ChannelMarks, host: string, shell: string | undefined): [string, string][] {
		const headers: [string, string][] = [["host", host]];
		let framer: string | undefined;
		// The schema checked two strings per pair.
		for (const [raw = "", value = ""] of head.headers) {
			const name = raw.toLowerCase();
			if (name === SHELL_ORIGIN && value === shell) framer = shell;
			if (DROPPED.has(name) || name === "forwarded" || name.startsWith("x-forwarded-") || name.startsWith(PREFIX))
				continue;
			headers.push([name, value]);
		}
		headers.push(
			["x-forwarded-host", new URL(marks.publicOrigin).host],
			[SECRET, this.#secret.toString()],
			[ORIGIN, marks.publicOrigin],
			[PRINCIPAL, marks.principal],
			[ORGANIZATION, marks.organization],
		);
		if (framer !== undefined) headers.push([SHELL, framer]);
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

/** The principal that opened `request`'s channel, when this relay admitted it (else `undefined`). */
export function principalOf(request: HttpRequest): MarkedPrincipal | undefined {
	if (request.provenance.kind !== "relayed" || request.provenance.relay !== RELAY) return undefined;
	// Admitted by this relay: its marks were set by the link, a browser's dropped.
	const principal = request.headers.get(PRINCIPAL);
	const organization = request.headers.get(ORGANIZATION);
	return principal === null || organization === null ? undefined : { principal, organization };
}
