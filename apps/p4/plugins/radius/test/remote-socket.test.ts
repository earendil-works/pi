// The registration's WebSocket channels (`remote-socket.ts`) on p4's real server against a fake relay
// (`remote-world.ts`): each pairs on a socket of its own (`pi-server.channel.v1`, a ticket instead of a bearer when
// offered, one bearer retry on a refused ticketed upgrade), pipes both ways and closes with p4's close; one p4
// refuses is refused. A ticket is bounded and secret.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { WebSocket } from "ws";
import { redacted } from "../problems.ts";
import { parseRelayMessage } from "../remote-protocol.ts";
import { named, PUBLIC_ORIGIN } from "./fake-relay.ts";
import { type RemoteWorld, remoteWorld } from "./remote-world.ts";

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

	it("redacts a ticket echoed as a header or a control message", () => {
		const echoed = 'X-Radius-Channel-Ticket: sentinel\r\n{"channel_ticket":"sentinel"}';
		assert.doesNotMatch(redacted(echoed, ""), /sentinel/);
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

	it("pair on a socket of their own, pipe both ways and close with p4's close", async () => {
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

	it("refuses one p4 refuses", async () => {
		await w.online();
		assert.deepEqual(await w.relay.socket("/_test/none", [["Origin", PUBLIC_ORIGIN]]), {
			kind: "refused",
			code: 1011,
		});
	});
});
