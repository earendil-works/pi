// Radius's relay protocol as a `pi-server.host.v2` host speaks it (the relay's `servers/protocol.ts`): the control
// messages, which are JSON text (the relay's, checked here: wire input), and the data frames behind an 18-byte envelope
// (version 2, the frame's type, the channel's UUID). Part of the relay stand-in (`server.ts` says what it is for).

import { arr, checkValue, int, lit, obj, oneOf, opt, type Static, str, union } from "@earendil-works/p3/v1";

/** The oldest host tier: no flow control, no channel sockets. The relay picks the newest offered, so only this one. */
export const HOST_SUBPROTOCOL = "pi-server.host.v2";

/** What the relay says opened a channel: a Radius principal, or a guest it admitted. */
const RelayPrincipal = union([
	obj({
		kind: oneOf("user", "service_account"),
		id: str(),
		organization_id: str(),
		email: opt(str()),
	}),
	obj({ kind: lit("guest"), id: str(), invite: opt(str()) }),
]);

/** A Radius principal of a channel (see `RelayPrincipal`). */
export type RelayPrincipal = Static<typeof RelayPrincipal>;

/** A channel's request head: its method, its path with the query, its headers as name and value pairs. */
const RequestHead = obj({
	method: str({ pattern: "^[A-Z]{1,16}$" }),
	path: str({ pattern: "^/" }),
	headers: arr(arr(str(), { min: 2, max: 2 })),
});

/** A channel's request head (see `RequestHead`). */
export type RequestHead = Static<typeof RequestHead>;

/** The relay's control messages a v2 host gets. */
const RelayMessage = union([
	obj({ version: lit(2), type: oneOf("ping", "pong") }),
	obj({ version: lit(2), type: lit("connection_close"), connection_id: str(), code: opt(int()) }),
	obj({
		version: lit(2),
		type: lit("connection_open"),
		connection_id: str({ pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" }),
		kind: oneOf("ws", "http", "stream"),
		principal: opt(RelayPrincipal),
		public_origin: opt(str()),
		request: opt(RequestHead),
		window: opt(int()),
		forward: opt(str()),
		server_name: opt(str()),
	}),
]);

/** A control message of the relay (see `RelayMessage`). */
export type RelayMessage = Static<typeof RelayMessage>;

/** A control message of the host. */
export type HostMessage =
	| { readonly version: 2; readonly type: "pong" }
	| { readonly version: 2; readonly type: "connection_close"; readonly connection_id: string; readonly code?: number }
	| {
			readonly version: 2;
			readonly type: "response";
			readonly connection_id: string;
			readonly status: number;
			readonly headers: readonly (readonly [string, string])[];
	  };

/** A data frame's type. */
export type FrameType = "binary" | "text" | "end";

/** A data frame: its channel, type and payload. */
export type DataFrame = {
	readonly channel: string;
	readonly type: FrameType;
	readonly payload: Uint8Array<ArrayBuffer>;
};

/** The relay's control message `text`, or why it is none. */
export function parseRelayMessage(
	text: string,
):
	| { readonly kind: "message"; readonly message: RelayMessage }
	| { readonly kind: "invalid"; readonly reason: string } {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		return { kind: "invalid", reason: String(error) };
	}
	const reason = checkValue(RelayMessage, value);
	// Checked just above.
	return reason === undefined ? { kind: "message", message: value as RelayMessage } : { kind: "invalid", reason };
}

const VERSION = 2;

const HEADER_BYTES = 18;

const TYPE_CODES: Readonly<Record<FrameType, number>> = { binary: 1, text: 2, end: 3 };

/** `payload` on channel `channel` as a data frame of `type`. */
export function encodeFrame(channel: string, type: FrameType, payload: Uint8Array): Uint8Array<ArrayBuffer> {
	const frame = new Uint8Array(HEADER_BYTES + payload.byteLength);
	frame[0] = VERSION;
	frame[1] = TYPE_CODES[type];
	frame.set(Buffer.from(channel.replaceAll("-", ""), "hex"), 2);
	frame.set(payload, HEADER_BYTES);
	return frame;
}

const FRAME_TYPES: Readonly<Record<number, FrameType>> = { 1: "binary", 2: "text", 3: "end" };

/** The data frame `frame`, or `undefined` for one of another version or type. */
export function decodeFrame(frame: Uint8Array<ArrayBuffer>): DataFrame | undefined {
	if (frame.byteLength < HEADER_BYTES || frame[0] !== VERSION) return undefined;
	const type = FRAME_TYPES[frame[1] ?? 0];
	if (type === undefined) return undefined;
	const hex = Buffer.from(frame.subarray(2, HEADER_BYTES)).toString("hex");
	const channel = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
	return { channel, type, payload: frame.subarray(HEADER_BYTES) };
}
