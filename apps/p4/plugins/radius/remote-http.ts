// A relayed HTTP channel as one loopback request to p4 (`node:http`, not `fetch`: it passes the body's encoding and
// bytes as they are, and streams both ways): the request body goes to p4 as the relay sends it, each part credited back
// once p4's request took it; the response's head goes back as the `response` message, its body as data frames of at
// most 256 KiB within the credit the relay grants (the response is paused while none is left), then `end`. So a
// channel holds at most a part or two in memory whatever its size. A head the relay would refuse (more than 256 header
// pairs, a message of 16 KiB or more, a status outside 200 to 599: one invalid message ends the whole host socket) is
// never sent: only that channel fails, as does one whose loopback request fails.

import { type IncomingMessage, request } from "node:http";
import type { Channel, ChannelSink } from "./remote-channel.ts";
import { type FrameType, HEADERS_MAX, type HostMessage, type RequestHead } from "./remote-protocol.ts";

/** What opens an HTTP channel: its id, its head, the loopback request's headers, p4's port and the relay's window. */
export type HttpOpen = {
	readonly id: string;
	readonly head: RequestHead;
	readonly headers: readonly (readonly [string, string])[];
	readonly port: number;
	readonly window: number;
};

/** The largest data frame's payload the link sends. */
const PART_BYTES = 256 * 1024;

const EMPTY = new Uint8Array(0);

/** An HTTP channel: see the file's head. */
export function httpChannel(open: HttpOpen, sink: ChannelSink): Channel {
	const { id, head } = open;
	let available = open.window;
	const pending: Buffer[] = [];
	let source: IncomingMessage | undefined;
	let ended = false;
	let over = false;
	/** Ends the channel; `code`: tells the relay it failed, with that close code. */
	const end = (code?: number) => {
		if (over) return;
		over = true;
		upstream.destroy();
		if (code !== undefined) sink.control({ version: 2, type: "connection_close", connection_id: id, code });
		sink.ended(id);
	};
	const flush = () => {
		while (pending.length > 0 && available > 0) {
			const chunk = pending[0]!;
			const part = chunk.subarray(0, Math.min(chunk.byteLength, available, PART_BYTES));
			sink.data(id, "binary", part);
			available -= part.byteLength;
			if (part.byteLength === chunk.byteLength) pending.shift();
			else pending[0] = chunk.subarray(part.byteLength);
		}
		if (pending.length > 0) source?.pause();
		else source?.resume();
		if (ended && pending.length === 0 && !over) {
			sink.data(id, "end", EMPTY);
			over = true;
			sink.ended(id);
		}
	};
	const flat = open.headers.flat();
	const upstream = request(
		{ host: "127.0.0.1", port: open.port, method: head.method, path: head.path, headers: flat, setHost: false },
		(response) => {
			source = response;
			const answer = responseHead(id, response);
			if (answer === undefined || !sink.control(answer)) return end(1011);
			response.on("data", (chunk: Buffer) => {
				pending.push(chunk);
				flush();
			});
			response.on("end", () => {
				ended = true;
				flush();
			});
			response.on("error", () => end(1011));
		},
	);
	upstream.on("error", () => end(1011));
	return {
		data: (type: FrameType, payload: Buffer) => {
			if (over) return;
			if (type === "end") {
				upstream.end();
				return;
			}
			const bytes = payload.byteLength;
			// Credited once p4's request took the bytes, not when they arrived: the relay sends no more than it may.
			upstream.write(payload, () => {
				if (!over && bytes > 0) sink.control({ version: 2, type: "credit", connection_id: id, bytes });
			});
		},
		credit: (bytes) => {
			available += bytes;
			flush();
		},
		close: () => {
			if (over) return;
			over = true;
			upstream.destroy();
			sink.ended(id);
		},
	};
}

/**
 * Response headers never passed on: hop-by-hop ones, and cookies (the page's sign-in is not a cookie, and cortex drops
 * them anyway).
 */
const RESPONSE_DROPPED: ReadonlySet<string> = new Set([
	"connection",
	"keep-alive",
	"proxy-connection",
	"transfer-encoding",
	"trailer",
	"upgrade",
	"set-cookie",
]);

/** `response`'s head as the `response` message of channel `id`, or `undefined` when the relay would refuse it. */
function responseHead(id: string, response: IncomingMessage): HostMessage | undefined {
	const status = response.statusCode ?? 0;
	if (status < 200 || status > 599) return undefined;
	const headers: [string, string][] = [];
	const raw = response.rawHeaders;
	for (let at = 0; at + 1 < raw.length; at += 2) {
		const name = raw[at]!;
		if (!RESPONSE_DROPPED.has(name.toLowerCase())) headers.push([name, raw[at + 1]!]);
	}
	if (headers.length > HEADERS_MAX) return undefined;
	return { version: 2, type: "response", connection_id: id, status, headers };
}
