// The registration's WebSocket channels (`remote-socket.ts`) on Pi Roam's real server against a fake relay
// (`remote-world.ts`): each pairs on a socket of its own (`pi-server.channel.v1`, a ticket instead of a bearer when
// offered, one bearer retry on a refused ticketed upgrade), pipes both ways and closes with Pi Roam's close; one
// Pi Roam refuses is refused. A ticket is bounded and secret. A channel that ends closes the loopback socket it paused,
// reading Pi Roam's answer to its close, not waiting out `ws`'s close timer. A socket whose handshake failed ends the
// channel without touching the socket it never had.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { type AddressInfo, createServer as createNetServer } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type WebSocket, WebSocketServer } from "ws";
import { redacted } from "../problems.ts";
import { connectTo } from "../relay-dial.ts";
import { parseRelayMessage } from "../remote-protocol.ts";
import { socketChannel } from "../remote-socket.ts";
import { named, PUBLIC_ORIGIN } from "./fake-relay.ts";
import { type RemoteWorld, remoteWorld } from "./remote-world.ts";
import { textsHost } from "./texts-host.ts";

describe("a channel ticket on the wire", () => {
	it("rejects an overlong ticket and never quotes a ticket in a parse error", () => {
		const open = { version: 2, type: "connection_open", connection_id: randomUUID(), kind: "ws" };
		const message = (length: number) => JSON.stringify({ ...open, channel_ticket: "x".repeat(length) });
		assert.equal(parseRelayMessage(message(256)).kind, "message");
		for (const text of [message(257), message(20).slice(0, -2)]) {
			const parsed = parseRelayMessage(text);
			assert.ok(parsed.kind === "invalid");
			assert.doesNotMatch(parsed.reason, /xxx/);
		}
	});

	it("redacts a ticket echoed as a header or a control message", async () => {
		const texts = await textsHost();
		try {
			const echoed = 'X-Radius-Channel-Ticket: sentinel\r\n{"channel_ticket":"sentinel"}';
			assert.match(redacted(echoed, ""), /^X-Radius-Channel-Ticket: \[redacted\]/);
			assert.doesNotMatch(redacted(echoed, ""), /sentinel/);
		} finally {
			await texts.close();
		}
	});
});

/** A channel socket's next message or its close, in order. */
function reader(socket: WebSocket): () => Promise<{ data: string; binary: boolean } | { closed: number }> {
	const seen: ({ data: string; binary: boolean } | { closed: number })[] = [];
	let wake = () => {};
	socket.on("message", (data: Buffer, binary) => {
		seen.push({ data: binary ? data.toString("hex") : data.toString("utf8"), binary });
		wake();
	});
	socket.on("close", (code) => {
		seen.push({ closed: code });
		wake();
	});
	return async () => {
		while (seen.length === 0) {
			await named(
				new Promise<void>((resolve) => {
					wake = resolve;
				}),
				"a channel's message",
			);
		}
		return seen.shift()!;
	};
}

describe("the WebSocket channels", () => {
	let w: RemoteWorld;

	beforeEach(async () => {
		w = await remoteWorld();
	});

	afterEach(() => w?.close());

	it("ask for channel tickets and pair with the ticket alone, without fetching a bearer", async (t) => {
		await w.online();
		assert.equal((await w.relay.attempt(0)).url.searchParams.get("channel_tickets"), "1");
		const token = t.mock.method(w.access, "token");
		const answer = await w.relay.socket("/_test/echo", [["Origin", PUBLIC_ORIGIN]]);
		assert.equal(answer.kind, "paired", "the ticket header and no Authorization");
		assert.equal(token.mock.callCount(), 0, "no bearer lookup");
	});

	it("retry a ticketed upgrade refused with 401 once with a fresh bearer", async (t) => {
		w.relay.refuseChannelTickets = true;
		await w.online();
		const token = t.mock.method(w.access, "token");
		const answer = await w.relay.socket("/_test/echo", [["Origin", PUBLIC_ORIGIN]]);
		assert.ok(answer.kind === "paired", "paired after the ticketed upgrade was refused");
		assert.equal(token.mock.callCount(), 1, "one bearer lookup");
		const next = reader(answer.socket);
		answer.socket.send("hello");
		assert.deepEqual(await next(), { data: "hello", binary: false });
	});

	it("end after a refused bearer retry and never retry a malformed header", async (t) => {
		await w.online();
		const token = t.mock.method(w.access, "token");
		for (const ticket of ["bad\nheader", "wrong"]) {
			const answer = await w.relay.socket("/_test/echo", [["Origin", PUBLIC_ORIGIN]], { channel_ticket: ticket });
			assert.deepEqual(answer, { kind: "refused", code: 1011 });
			assert.equal(token.mock.callCount(), ticket === "wrong" ? 1 : 0);
		}
	});

	it("pair with a fresh bearer when the relay sends no ticket", async (t) => {
		w.relay.channelTickets = false;
		await w.online();
		const token = t.mock.method(w.access, "token");
		const answer = await w.relay.socket("/_test/echo", [["Origin", PUBLIC_ORIGIN]]);
		assert.equal(answer.kind, "paired", "Authorization and no ticket header");
		assert.equal(token.mock.callCount(), 1, "one bearer lookup");
	});

	it("pair on a socket of their own, pipe both ways and close with Pi Roam's close", async () => {
		await w.online();
		const answer = await w.relay.socket("/_test/echo", [["Origin", PUBLIC_ORIGIN]]);
		assert.equal(answer.kind, "paired");
		const socket = (answer as Extract<typeof answer, { kind: "paired" }>).socket;
		const next = reader(socket);
		socket.send("hello");
		assert.deepEqual(await next(), { data: "hello", binary: false });
		socket.send(Buffer.from([1, 2, 3]));
		assert.deepEqual(await next(), { data: "010203", binary: true });
		socket.send("bye");
		assert.deepEqual(await next(), { closed: 4000 });
	});

	it("refuses one Pi Roam refuses", async () => {
		await w.online();
		assert.deepEqual(await w.relay.socket("/_test/none", [["Origin", PUBLIC_ORIGIN]]), {
			kind: "refused",
			code: 1011,
		});
	});
});

describe("a channel's end", () => {
	// The loopback socket is paused until the channel pairs: closed paused, it never read Pi Roam's answer and held its
	// socket until `ws`'s close timer (30 s) destroyed it.
	it("closes the loopback socket it paused, reading Pi Roam's answer to its close", async (t) => {
		// Only `ws`'s close timer is a `setTimeout` here: mocked, it never fires, so only a read close ends the socket.
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const roam = new WebSocketServer({ host: "127.0.0.1", port: 0 });
		const relay = createServer();
		// The relay refuses the channel's socket: the channel ends before it pairs.
		relay.on("upgrade", (_request, socket) => socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n"));
		try {
			const closed = new Promise<number>((resolve) =>
				roam.once("connection", (socket) => socket.once("close", (code) => resolve(code))),
			);
			await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
			const ended = Promise.withResolvers<void>();
			const url = new URL(`ws://127.0.0.1:${(relay.address() as AddressInfo).port}/channel`);
			socketChannel(
				{
					id: "c1",
					head: { method: "GET", path: "/", headers: [] },
					headers: [],
					target: { host: "127.0.0.1", port: (roam.address() as AddressInfo).port },
					url,
					ticket: undefined,
					bearer: async () => "bearer",
					connection: () => connectTo(url),
				},
				{ data: () => {}, control: () => true, ended: () => ended.resolve() },
				context,
			);
			await named(ended.promise, "the channel's end");
			assert.equal(await named(closed, "Pi Roam's side of the loopback socket closed"), 1011);
		} finally {
			for (const client of roam.clients) client.terminate();
			await new Promise((resolve) => roam.close(resolve));
			relay.closeAllConnections();
			await new Promise((resolve) => relay.close(resolve));
		}
	});

	// `ws` leaves a socket whose handshake failed closing, with no socket of its own: resuming it threw out of the error
	// event and took the server down.
	it("ends when the relay's connection fails before its upgrade, closing the loopback socket", async () => {
		const roam = new WebSocketServer({ host: "127.0.0.1", port: 0 });
		// The relay drops each connection at once: the channel's upgrade request fails.
		const relay = createNetServer((socket) => socket.destroy());
		try {
			const closed = new Promise<number>((resolve) =>
				roam.once("connection", (socket) => socket.once("close", (code) => resolve(code))),
			);
			await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
			const url = new URL(`ws://127.0.0.1:${(relay.address() as AddressInfo).port}/channel`);
			await named(openChannel((roam.address() as AddressInfo).port, url), "the channel's end");
			assert.equal(await named(closed, "Pi Roam's side of the loopback socket closed"), 1011);
		} finally {
			for (const client of roam.clients) client.terminate();
			await new Promise((resolve) => roam.close(resolve));
			await new Promise((resolve) => relay.close(resolve));
		}
	});

	it("ends when the loopback socket's connection fails, refusing the channel", async () => {
		// A port nobody listens on: the loopback upgrade's request fails.
		const free = createNetServer();
		await new Promise<void>((resolve) => free.listen(0, "127.0.0.1", resolve));
		const port = (free.address() as AddressInfo).port;
		await new Promise((resolve) => free.close(resolve));
		const refusals: unknown[] = [];
		await named(
			openChannel(port, new URL("ws://127.0.0.1:1/channel"), (message) => refusals.push(message)),
			"the channel's end",
		);
		assert.deepEqual(refusals, [{ version: 2, type: "connection_close", connection_id: "c1", code: 1011 }]);
	});
});

/** Opens channel `c1` to the loopback `port` with its socket at `url`; settles at the channel's end. */
function openChannel(port: number, url: URL, control: (message: unknown) => void = () => {}): Promise<void> {
	const ended = Promise.withResolvers<void>();
	socketChannel(
		{
			id: "c1",
			head: { method: "GET", path: "/", headers: [] },
			headers: [],
			target: { host: "127.0.0.1", port },
			url,
			ticket: undefined,
			bearer: async () => "bearer",
			connection: () => connectTo(url),
		},
		{
			data: () => {},
			control: (message) => {
				control(message);
				return true;
			},
			ended: () => ended.resolve(),
		},
		context,
	);
	return ended.promise;
}
