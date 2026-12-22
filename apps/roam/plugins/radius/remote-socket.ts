// A relayed WebSocket channel on a socket of its own (relay protocol v5), joined to a loopback WebSocket.
// A gateway that predates tickets can refuse the ticketed upgrade during rollout: try once with the bearer. Until the
// channel's socket opens the relay still waits for it, so an earlier end is refused on the host socket, and the
// browser's upgrade fails at once.
//
// Each direction holds back its source while its destination has more than 256 KiB unsent (resumed under 64 KiB), so
// a slow reader slows only its own channel and nothing buffers here without bound.

import type { Socket } from "node:net";
import type { Context } from "@earendil-works/pi-roam/v1";
import { WebSocket } from "@earendil-works/pi-roam/v1/server";
import type { Channel, ChannelSink, LoopbackTarget } from "./remote-channel.ts";
import { CHANNEL_SUBPROTOCOL, type RequestHead } from "./remote-protocol.ts";

/** What opens a WebSocket channel: its id and head, the loopback request's headers, where it goes, the relay's socket. */
export type SocketOpen = {
	readonly id: string;
	readonly head: RequestHead;
	readonly headers: readonly (readonly [string, string])[];
	readonly target: LoopbackTarget;
	/** The channel's socket at the relay. */
	readonly url: URL;
	/** The relay's single-use ticket, absent on older relays. */
	readonly ticket: string | undefined;
	/** A fresh bearer only when there is no ticket or the gateway refused the ticketed upgrade. */
	bearer(context: Context): Promise<string>;
	/** A connection to the relay for the channel's socket, dialed ahead where the link has one (`relay-dial.ts`). */
	connection(): Socket;
};

/** The largest message a channel passes: the relay's own limit. */
export const MESSAGE_MAX_BYTES = 32 * 1024 * 1024;

/** How long each socket's handshake may take: the relay gives a v5 host 15 s to pair a channel. */
const OPEN_MS = 15_000;

/** A WebSocket channel: see the file's head. */
export function socketChannel(open: SocketOpen, sink: ChannelSink, context: Context): Channel {
	const { id } = open;
	const loopback = new WebSocket(
		`ws://${open.target.host}:${open.target.port}${open.head.path}`,
		subprotocols(open.head),
		{
			headers: joined(open.headers),
			maxPayload: MESSAGE_MAX_BYTES,
			perMessageDeflate: false,
			followRedirects: false,
			handshakeTimeout: OPEN_MS,
		},
	);
	let relay: WebSocket | undefined;
	let paired = false;
	let over = false;
	/** Ends the channel: its sockets close with `code`; before pairing the relay is told with `refusal`. */
	const end = (code: number, reason: Buffer | string, refusal: number | undefined) => {
		if (over) return;
		over = true;
		if (!paired && refusal !== undefined) {
			sink.control({ version: 2, type: "connection_close", connection_id: id, code: refusal });
		}
		for (const socket of [loopback, relay]) closeWith(socket, code, reason);
		sink.ended(id);
	};
	// Messages Pi Roam sends before the channel's socket opens: the loopback socket is paused at once, so only what it had
	// parsed already.
	const early: [Buffer, boolean][] = [];
	const hold = (data: Buffer, binary: boolean) => early.push([data, binary]);
	// With this listener `ws` leaves a refused upgrade open: its status refuses the channel, then it is ended.
	loopback.on("unexpected-response", (_request, response) => {
		response.resume();
		const status = response.statusCode ?? 0;
		end(1011, "", status === 401 || status === 403 ? 1008 : 1011);
	});
	loopback.on("error", () => end(1011, "", 1011));
	loopback.on("close", (code, reason) => end(code, reason, 1011));
	loopback.on("open", () => {
		loopback.pause();
		loopback.on("message", hold);
		void pair(open.ticket);
	});
	async function pair(ticket: string | undefined): Promise<void> {
		let channel: WebSocket;
		try {
			const headers: Record<string, string> =
				ticket === undefined
					? { authorization: `Bearer ${await open.bearer(context)}` }
					: { "x-radius-channel-ticket": ticket };
			if (over) return;
			channel = connectRelay(open.url, headers, open.connection);
		} catch {
			// The bearer failed or the relay's ticket isn't a valid header. Never log the credential or retry it.
			end(1011, "", 1011);
			return;
		}
		relay = channel;
		channel.on("error", () => {
			if (channel === relay) end(1011, "", 1011);
		});
		channel.on("close", (code, reason) => {
			if (channel === relay) end(code, reason, 1011);
		});
		channel.once("unexpected-response", (_request, response) => {
			response.resume();
			if (over || paired) return;
			if (ticket === undefined) {
				end(1011, "", 1011);
				return;
			}
			// `ws` leaves a refused upgrade open. Its termination emits error and close, not the retry's.
			relay = undefined;
			channel.terminate();
			void pair(undefined);
		});
		channel.on("open", () => {
			paired = true;
			loopback.off("message", hold);
			loopback.resume();
			pipe(loopback, channel, early);
			pipe(channel, loopback, []);
		});
	}
	return {
		data: () => {},
		credit: () => {},
		close: () => end(1001, "", undefined),
	};
}

/** The channel's socket at `url`, authenticated by `headers`, over a connection from `connection`. */
function connectRelay(url: URL, headers: Record<string, string>, connection: () => Socket): WebSocket {
	return new WebSocket(url, CHANNEL_SUBPROTOCOL, {
		headers,
		createConnection: connection,
		maxPayload: MESSAGE_MAX_BYTES,
		perMessageDeflate: false,
		followRedirects: false,
		handshakeTimeout: OPEN_MS,
	});
}

/** A direction holds back its source above this many unsent bytes, and lets it go below the low mark. */
const HIGH_BYTES = 256 * 1024;

const LOW_BYTES = 64 * 1024;

/**
 * Passes `from`'s messages to `to` unchanged, `first` before them: `from` is paused while `to` has more than
 * `HIGH_BYTES` unsent, and resumed once its sends brought that under `LOW_BYTES`.
 */
function pipe(from: WebSocket, to: WebSocket, first: readonly [Buffer, boolean][]): void {
	let unsent = 0;
	const send = (data: Buffer, binary: boolean) => {
		const bytes = data.byteLength;
		unsent += bytes;
		to.send(data, { binary }, () => {
			unsent -= bytes;
			if (from.isPaused && unsent <= LOW_BYTES) from.resume();
		});
		if (!from.isPaused && unsent > HIGH_BYTES) from.pause();
	};
	for (const [data, binary] of first) send(data, binary);
	from.on("message", send);
}

/**
 * Closes `socket` with `code` as one it may send, and `reason`; a socket still connecting is dropped. A paused socket
 * (the loopback before pairing, a direction held back) is resumed first: else it never reads the answer to its close
 * and `ws` holds it until its close timer (30 s). A closing socket is left to `ws`: one whose handshake failed has no
 * socket to resume (`ws`'s `resume` throws), and one the peer closes is resumed by `ws` itself.
 */
function closeWith(socket: WebSocket | undefined, code: number, reason: Buffer | string): void {
	if (socket === undefined) return;
	if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
	else if (socket.readyState === WebSocket.OPEN) {
		socket.resume();
		socket.close(sendable(code), reason);
	}
}

/**
 * A close code one side reported, as one the other may send: none (1005) is a normal close; one only reported (1006
 * abnormal, 1015 TLS) or not sendable is an internal error.
 */
function sendable(code: number): number {
	if (code === 1005) return 1000;
	const valid = (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1006) || (code >= 3000 && code <= 4999);
	return valid ? code : 1011;
}

/** The browser's subprotocols from `head`'s `sec-websocket-protocol`. */
function subprotocols(head: RequestHead): string[] {
	const protocols: string[] = [];
	// The schema checked two strings per pair.
	for (const [name = "", value = ""] of head.headers) {
		if (name.toLowerCase() !== "sec-websocket-protocol") continue;
		for (const protocol of value.split(",")) if (protocol.trim() !== "") protocols.push(protocol.trim());
	}
	return protocols;
}

/** `headers` as `ws` takes them, without `Host` (it sets its own): a repeated header's values joined, as HTTP allows. */
function joined(headers: readonly (readonly [string, string])[]): Record<string, string> {
	const object: Record<string, string> = {};
	for (const [name, value] of headers) {
		if (name === "host") continue;
		object[name] = object[name] === undefined ? value : `${object[name]}, ${value}`;
	}
	return object;
}
