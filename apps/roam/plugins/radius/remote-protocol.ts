// Radius's relay protocol as the host link speaks it (`pi-server.host.v6`, Radius's gateway `servers/protocol.ts`).
// The relay's control messages are wire input, checked here. The relay checks the host's as strictly: one it refuses
// ends the whole host socket, so `controlText` measures each before it goes.

import { arr, checkValue, int, lit, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { open } from "./radius-api.ts";

/**
 * The host subprotocol this Pi offers, the only one: the relay picks the newest a host offers, Radius is a service
 * that always speaks it, and one tier keeps one code path (credit for HTTP, a socket per WebSocket channel).
 */
export const HOST_SUBPROTOCOL = "pi-server.host.v6";

/** The subprotocol of a WebSocket channel's own socket to the relay. */
export const CHANNEL_SUBPROTOCOL = "pi-server.channel.v1";

/** The relay's channel ids: canonical lowercase UUIDs (version 4). */
const CHANNEL_ID = "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";

/**
 * What the relay says opened a channel: a Radius user (`joining`: with a join grant, valid only under the join prefix)
 * or service account; an admission (`guest`, its id); or an anonymous request under the join prefix (`joining`, the id
 * of the admission it may become).
 */
const RelayPrincipal = union([
	open(
		obj({
			kind: lit("user"),
			// A Radius user id: an opaque tagged string (`usr_…`), up to 128 characters.
			id: str({ min: 1, max: 128 }),
			organization_id: str({ min: 1 }),
			email: opt(str()),
			joining: opt(lit(true)),
		}),
	),
	open(obj({ kind: lit("service_account"), id: str({ min: 1 }), organization_id: str({ min: 1 }) })),
	open(obj({ kind: lit("guest"), id: str({ min: 1 }) })),
	open(obj({ kind: lit("joining"), id: str({ min: 1 }) })),
]);

/** A Radius principal of a channel (see `RelayPrincipal`). */
export type RelayPrincipal = Static<typeof RelayPrincipal>;

/** The most header pairs a request or response head carries (the relay's limit both ways). */
export const HEADERS_MAX = 256;

/** A channel's request head: its method, its path with the query, its headers as name and value pairs. */
const RequestHead = obj({
	method: str({ pattern: "^[A-Z]{1,16}$" }),
	path: str({ pattern: "^/", max: 8192 }),
	headers: arr(arr(str(), { min: 2, max: 2 }), { max: HEADERS_MAX }),
});

/** A channel's request head (see `RequestHead`). */
export type RequestHead = Static<typeof RequestHead>;

/** The relay's control messages a v6 host gets; a field a newer relay adds is ignored. */
const RelayMessage = union([
	open(obj({ version: lit(2), type: oneOf("ping", "pong") })),
	open(
		obj({
			version: lit(2),
			type: lit("connection_close"),
			connection_id: str({ pattern: CHANNEL_ID }),
			code: opt(int()),
		}),
	),
	open(
		obj({
			version: lit(2),
			type: lit("credit"),
			connection_id: str({ pattern: CHANNEL_ID }),
			bytes: int({ min: 1 }),
		}),
	),
	open(
		obj({
			version: lit(2),
			type: lit("connection_open"),
			connection_id: str({ pattern: CHANNEL_ID }),
			kind: oneOf("ws", "http", "stream"),
			channel_ticket: opt(str({ max: 256 })),
			principal: opt(RelayPrincipal),
			public_origin: opt(str()),
			request: opt(RequestHead),
			window: opt(int({ min: 1 })),
			forward: opt(str()),
			server_name: opt(str()),
		}),
	),
]);

/** A control message of the relay (see `RelayMessage`). */
export type RelayMessage = Static<typeof RelayMessage>;

/** A channel the relay opened (see `RelayMessage`). */
export type ChannelOpen = Extract<RelayMessage, { type: "connection_open" }>;

/** A control message of the host. */
export type HostMessage =
	| { readonly version: 2; readonly type: "ping" | "pong" }
	| { readonly version: 2; readonly type: "connection_close"; readonly connection_id: string; readonly code: number }
	| { readonly version: 2; readonly type: "credit"; readonly connection_id: string; readonly bytes: number }
	| {
			readonly version: 2;
			readonly type: "response";
			readonly connection_id: string;
			readonly status: number;
			readonly headers: readonly (readonly [string, string])[];
	  };

/** The relay's limit on a control message, in UTF-8 bytes; one at or over it ends the host socket. */
const CONTROL_MAX_BYTES = 16 * 1024;

/** `message` as the text the host socket sends, or `undefined` when the relay would refuse it as too large. */
export function controlText(message: HostMessage): string | undefined {
	const text = JSON.stringify(message);
	return Buffer.byteLength(text) < CONTROL_MAX_BYTES ? text : undefined;
}

/** The relay's control message `text`, or why it is none. */
export function parseRelayMessage(
	text: string,
):
	| { readonly kind: "message"; readonly message: RelayMessage }
	| { readonly kind: "invalid"; readonly reason: string } {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		// A JSON error can quote the input, including a channel ticket, in the server's log.
		return { kind: "invalid", reason: "invalid relay JSON" };
	}
	const reason = checkValue(RelayMessage, value);
	// Checked just above.
	return reason === undefined ? { kind: "message", message: value as RelayMessage } : { kind: "invalid", reason };
}

/** A data frame's type. */
export type FrameType = "binary" | "text" | "end";

/** A data frame: its channel, type and payload. */
export type DataFrame = { readonly channel: string; readonly type: FrameType; readonly payload: Buffer };

const VERSION = 2;

const HEADER_BYTES = 18;

const TYPE_CODES: Readonly<Record<FrameType, number>> = { binary: 1, text: 2, end: 3 };

/** `payload` on channel `channel` as a data frame of `type`. */
export function encodeFrame(channel: string, type: FrameType, payload: Uint8Array): Buffer {
	const frame = Buffer.allocUnsafe(HEADER_BYTES + payload.byteLength);
	frame[0] = VERSION;
	frame[1] = TYPE_CODES[type];
	frame.write(channel.replaceAll("-", ""), 2, "hex");
	frame.set(payload, HEADER_BYTES);
	return frame;
}

const FRAME_TYPES: Readonly<Record<number, FrameType>> = { 1: "binary", 2: "text", 3: "end" };

/** The data frame `frame`, or `undefined` for one of another version or type. */
export function decodeFrame(frame: Buffer): DataFrame | undefined {
	if (frame.byteLength < HEADER_BYTES || frame[0] !== VERSION) return undefined;
	const type = FRAME_TYPES[frame[1] ?? 0];
	if (type === undefined) return undefined;
	const hex = frame.toString("hex", 2, HEADER_BYTES);
	const channel = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
	return { channel, type, payload: frame.subarray(HEADER_BYTES) };
}
