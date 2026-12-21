// A relayed HTTP channel as one loopback request, to Pi Roam itself or to a forward's program (`LoopbackTarget`).
// `node:http`, not `fetch`: it passes the body's encoding and bytes as they are, and streams both ways. Each request
// part is credited back once Pi Roam's request took it; the response body goes as data frames of at most 256 KiB within
// the relay's credit (paused while none is left). So a channel holds at most a part or two in memory whatever its size.
//
// A head the relay would refuse (more than 256 header pairs, a message of 16 KiB or more, a status outside 200 to 599)
// is never sent: one invalid message ends the whole host socket, so only that channel fails.
//
// Pi Roam's page passes without cookies; to a joining channel with `x-radius-admit` once Pi Roam signed its admission
// in (the relay then admits it and cortex sets its cookie); a forward's program with its cookies (cortex keeps them to
// its forward's own origin), a `Location` at its loopback address pointed at the forward's public origin, and 502 when
// unreachable.

import { type IncomingMessage, request } from "node:http";
import type { Channel, ChannelSink, LoopbackTarget } from "./remote-channel.ts";
import { type FrameType, HEADERS_MAX, type HostMessage, type RequestHead } from "./remote-protocol.ts";

/**
 * What opens an HTTP channel: its id, its head, the loopback request's headers, where it goes, the relay's window and
 * how the response's head passes on.
 */
export type HttpOpen = {
	readonly id: string;
	readonly head: RequestHead;
	readonly headers: readonly (readonly [string, string])[];
	readonly target: LoopbackTarget;
	readonly window: number;
	readonly pass: ResponsePass;
};

/**
 * How a response's head passes on: Pi Roam's page (cookies dropped, and any admit header: only the link sets it);
 * Pi Roam's page to a joining channel (`admit`), as the page, with `x-radius-admit: <admission>` added when `admits`
 * says, once the response came, that Pi Roam signed the admission's identity in for it; or a forward's program
 * answering for the forward at `origin` (the channel's public origin; its own admit header dropped too).
 */
export type ResponsePass =
	| { readonly kind: "page" }
	| { readonly kind: "admit"; readonly admission: string; readonly admits: () => boolean }
	| { readonly kind: "forward"; readonly origin: string };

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
	const { target, pass } = open;
	const upstream = request(
		{ host: target.host, port: target.port, method: head.method, path: head.path, headers: flat, setHost: false },
		(response) => {
			source = response;
			// Asked once Pi Roam answered: it records an admission before it answers.
			const admit = pass.kind === "admit" && pass.admits() ? pass.admission : undefined;
			const answer = responseHead(id, response, target, pass, admit);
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
	upstream.on("error", () => {
		if (source !== undefined || pass.kind === "page" || over) return end(1011);
		over = true;
		upstream.destroy();
		textAnswer(id, 502, `Nothing is listening on port ${target.port} of this machine.\n`, sink);
		sink.ended(id);
	});
	return {
		data: (type: FrameType, payload: Buffer) => {
			if (over) return;
			if (type === "end") {
				upstream.end();
				return;
			}
			const bytes = payload.byteLength;
			// Credited once Pi Roam's request took the bytes, not when they arrived: the relay sends no more than it may.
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

/** Response headers never passed on: hop-by-hop ones. */
const HOP_BY_HOP: ReadonlySet<string> = new Set([
	"connection",
	"keep-alive",
	"proxy-connection",
	"transfer-encoding",
	"trailer",
	"upgrade",
]);

/** The page's cookie header: its sign-in is no cookie, and cortex drops a page's cookies anyway. */
const SET_COOKIE = "set-cookie";

/** The header that asks the relay to admit a joining channel's admission (only ever the link's). */
const ADMIT = "x-radius-admit";

/**
 * `response`'s head as the `response` message of channel `id` (from `target`, passed as `pass` says, admitting
 * `admit` when there is one), or `undefined` when the relay would refuse it.
 */
function responseHead(
	id: string,
	response: IncomingMessage,
	target: LoopbackTarget,
	pass: ResponsePass,
	admit: string | undefined,
): HostMessage | undefined {
	const status = response.statusCode ?? 0;
	if (status < 200 || status > 599) return undefined;
	const headers: [string, string][] = [];
	const raw = response.rawHeaders;
	for (let at = 0; at + 1 < raw.length; at += 2) {
		const name = raw[at]!;
		const lower = name.toLowerCase();
		if (HOP_BY_HOP.has(lower) || lower === ADMIT) continue;
		if (pass.kind !== "forward") {
			if (lower !== SET_COOKIE) headers.push([name, raw[at + 1]!]);
		} else {
			headers.push([
				name,
				lower === "location" ? publicLocation(raw[at + 1]!, target.port, pass.origin) : raw[at + 1]!,
			]);
		}
	}
	if (admit !== undefined) headers.push([ADMIT, admit]);
	if (headers.length > HEADERS_MAX) return undefined;
	return { version: 2, type: "response", connection_id: id, status, headers };
}

/**
 * `location` pointing at the forward's `origin` when it points at the program's own loopback address
 * (`http://localhost:<port>` or `http://127.0.0.1:<port>`, followed by nothing, `/` or `?`), else as it is.
 */
export function publicLocation(location: string, port: number, origin: string): string {
	for (const own of [`http://localhost:${port}`, `http://127.0.0.1:${port}`]) {
		if (!location.startsWith(own)) continue;
		const rest = location.slice(own.length);
		if (rest === "" || rest.startsWith("/") || rest.startsWith("?")) return origin + rest;
	}
	return location;
}

/** Answers channel `id` with `status` and the plain text `text` (a few bytes: within any window the relay grants). */
export function textAnswer(id: string, status: number, text: string, sink: ChannelSink): void {
	const headers = [["content-type", "text/plain; charset=utf-8"]] as const;
	sink.control({ version: 2, type: "response", connection_id: id, status, headers });
	sink.data(id, "binary", Buffer.from(text, "utf8"));
	sink.data(id, "end", EMPTY);
}
