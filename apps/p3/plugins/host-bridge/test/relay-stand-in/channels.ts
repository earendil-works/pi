// A relayed channel as a loopback connection to p3: an HTTP channel is one `fetch` once its request body ended, its
// response sent back as the `response` head, data frames and `end`; a WebSocket channel is one loopback WebSocket piped
// both ways, its ends closed together. Part of the relay stand-in (`server.ts` says what it is for).

import type { FrameType, HostMessage, RequestHead } from "./protocol.ts";

/** What a channel sends back through the host link: data frames, control messages, and that it is over. */
export type ChannelSink = {
	data(channel: string, type: FrameType, payload: Uint8Array): void;
	control(message: HostMessage): void;
	/** Channel `channel` is over: the link forgets it (it already said so, or tells the relay with `close`). */
	ended(channel: string): void;
};

/** An open channel as the host link drives it: the relay's data frames for it, and the relay's close of it. */
export type Channel = { data(type: FrameType, payload: Uint8Array<ArrayBuffer>): void; close(): void };

/** What opens a channel: its id, its request head, the loopback request's headers and p3's port. */
export type ChannelOpen = {
	readonly id: string;
	readonly head: RequestHead;
	readonly headers: Readonly<Record<string, string>>;
	readonly port: number;
};

/** An HTTP channel: its request body collected until `end`, then fetched from p3 on loopback and sent back. */
export function httpChannel(open: ChannelOpen, sink: ChannelSink): Channel {
	const body: Uint8Array[] = [];
	const abort = new AbortController();
	return {
		data: (type, payload) => {
			if (type !== "end") {
				body.push(payload);
				return;
			}
			fetchFromP3(open, body, abort.signal, sink).then(
				() => sink.ended(open.id),
				() => {
					if (abort.signal.aborted) return;
					sink.control({ version: 2, type: "connection_close", connection_id: open.id, code: 1011 });
					sink.ended(open.id);
				},
			);
		},
		close: () => abort.abort(),
	};
}

/** The relay's data messages are bounded; a response body goes in parts of at most this size. */
const PART_BYTES = 256 * 1024;

const EMPTY = new Uint8Array(0);

/** Fetches `open`'s request from p3 with `body` and sends the response back: its head, its body, `end`. */
async function fetchFromP3(
	open: ChannelOpen,
	body: readonly Uint8Array[],
	signal: AbortSignal,
	sink: ChannelSink,
): Promise<void> {
	const { id, head } = open;
	const response = await fetch(`http://127.0.0.1:${open.port}${head.path}`, {
		method: head.method,
		headers: open.headers,
		body: head.method === "GET" || head.method === "HEAD" ? undefined : Buffer.concat(body),
		redirect: "manual",
		signal,
	});
	const headers: [string, string][] = [];
	response.headers.forEach((value, name) => {
		if (!RESPONSE_DROPPED.has(name)) headers.push([name, value]);
	});
	sink.control({ version: 2, type: "response", connection_id: id, status: response.status, headers });
	const reader = response.body?.getReader();
	for (let read = await reader?.read(); read !== undefined && !read.done; read = await reader?.read()) {
		for (let at = 0; at < read.value.byteLength; at += PART_BYTES) {
			sink.data(id, "binary", read.value.subarray(at, at + PART_BYTES));
		}
	}
	sink.data(id, "end", EMPTY);
}

/**
 * Response headers the stand-in drops: hop-by-hop ones, cookies (the page's sign-in is Radius's), and the body's
 * encoding and length, since `fetch` decoded the body.
 */
const RESPONSE_DROPPED: ReadonlySet<string> = new Set([
	"connection",
	"keep-alive",
	"transfer-encoding",
	"trailer",
	"upgrade",
	"set-cookie",
	"content-encoding",
	"content-length",
]);

const ENCODER = new TextEncoder();

/** A WebSocket channel: a loopback WebSocket to p3 with the browser's subprotocols, its messages piped both ways. */
export function socketChannel(open: ChannelOpen, sink: ChannelSink): Channel {
	const protocols = subprotocols(open.head);
	// Node's WebSocket (undici) takes headers in its init; the DOM type knows only protocols.
	const init = { protocols, headers: open.headers } as unknown as string[];
	const socket = new WebSocket(`ws://127.0.0.1:${open.port}${open.head.path}`, init);
	socket.binaryType = "arraybuffer";
	const queued: { readonly type: FrameType; readonly payload: Uint8Array<ArrayBuffer> }[] = [];
	let closed = false;
	socket.onopen = () => {
		for (const { type, payload } of queued.splice(0)) send(socket, type, payload);
	};
	socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
		if (typeof event.data === "string") sink.data(open.id, "text", ENCODER.encode(event.data));
		else sink.data(open.id, "binary", new Uint8Array(event.data));
	};
	socket.onclose = (event) => {
		if (closed) return;
		closed = true;
		const code = sendable(event.code) ? { code: event.code } : {};
		sink.control({ version: 2, type: "connection_close", connection_id: open.id, ...code });
		sink.ended(open.id);
	};
	return {
		data: (type, payload) => {
			if (type === "end") return;
			if (socket.readyState === WebSocket.CONNECTING) queued.push({ type, payload });
			else if (socket.readyState === WebSocket.OPEN) send(socket, type, payload);
		},
		close: () => {
			closed = true;
			socket.close();
		},
	};
}

/** The browser's subprotocols from `head`'s `sec-websocket-protocol`. */
function subprotocols(head: RequestHead): string[] {
	const protocols: string[] = [];
	for (const [name = "", value = ""] of head.headers) {
		if (name.toLowerCase() !== "sec-websocket-protocol") continue;
		for (const protocol of value.split(",")) if (protocol.trim() !== "") protocols.push(protocol.trim());
	}
	return protocols;
}

const DECODER = new TextDecoder();

/** Sends a relayed frame on the loopback socket as the type it came as. */
function send(socket: WebSocket, type: FrameType, payload: Uint8Array<ArrayBuffer>): void {
	if (type === "text") socket.send(DECODER.decode(payload));
	else socket.send(payload);
}

/** Whether a close code may be sent in a close frame (1005 and 1006 only describe a close that had none). */
function sendable(code: number): boolean {
	return (
		(code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) || (code >= 3000 && code < 5000)
	);
}
