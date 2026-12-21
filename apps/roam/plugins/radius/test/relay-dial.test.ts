// The connection dialed ahead for WebSocket channels (`relay-dial.ts`), against a plain TCP server standing in for the
// gateway: dialed only when warmed (one however often), taken by the next channel (the next one dialed then), never
// handed out once the gateway closed it (the channel dials its own, none dialed again until warmed), and ended with the
// link. Each case has a server and a dial of its own.

import assert from "node:assert/strict";
import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import { RelayDial } from "../relay-dial.ts";
import { named } from "./fake-relay.ts";

/** A gateway stand-in: the connections it accepted, in order, and a wait for the next. */
type Gateway = {
	readonly server: Server;
	readonly url: URL;
	readonly accepted: Socket[];
	next(): Promise<Socket>;
};

async function gateway(): Promise<Gateway> {
	const server = createServer();
	const accepted: Socket[] = [];
	const waiting: ((socket: Socket) => void)[] = [];
	server.on("connection", (socket) => {
		accepted.push(socket);
		waiting.shift()?.(socket);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	let read = 0;
	return {
		server,
		url: new URL(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/`),
		accepted,
		next: () => {
			const at = read++;
			if (accepted[at] !== undefined) return Promise.resolve(accepted[at]);
			return named(new Promise<Socket>((resolve) => waiting.push(resolve)), `the gateway's connection ${at + 1}`);
		},
	};
}

/** Whether `client` is the client end of the gateway's `server` side connection. */
function same(client: Socket, server: Socket): boolean {
	return client.localPort === server.remotePort;
}

describe("a connection dialed ahead", () => {
	let g: Gateway;
	let dial: RelayDial;
	const taken: Socket[] = [];

	beforeEach(async () => {
		g = await gateway();
	});

	afterEach(async () => {
		dial?.close();
		for (const socket of taken.splice(0)) socket.destroy();
		for (const socket of g.accepted) socket.destroy();
		await new Promise((resolve) => g.server.close(resolve));
	});

	it("is dialed once when warmed, however often", async () => {
		dial = new RelayDial(g.url);
		dial.warm();
		dial.warm();
		await g.next();
		// A channel taking it dials the next: the gateway's second connection is that one, not another warm's.
		taken.push(dial.take());
		await g.next();
		taken.push(dial.take());
		await g.next();
		assert.equal(g.accepted.length, 3);
	});

	it("is taken by the next channel, and the next one dialed then", async () => {
		dial = new RelayDial(g.url);
		dial.warm();
		const first = await g.next();
		const socket = dial.take();
		taken.push(socket);
		await named(
			new Promise((resolve) => (socket.connecting ? socket.once("connect", resolve) : resolve(0))),
			"taken",
		);
		assert.ok(same(socket, first), "the channel got the connection dialed ahead");
		await g.next();
		assert.equal(g.accepted.length, 2, "one more dialed, no other");
	});

	it("is not handed out once the gateway closed it: the channel dials its own", async () => {
		dial = new RelayDial(g.url);
		dial.warm();
		const first = await g.next();
		const lost = new Promise((resolve) => first.once("close", resolve));
		first.end();
		// The dial destroys its end once it read the gateway's FIN: the gateway's side closes then.
		await named(lost, "the connection dialed ahead dropped");
		const socket = dial.take();
		taken.push(socket);
		const own = await g.next();
		const next = await g.next();
		assert.ok(same(socket, own) || same(socket, next), "a new connection");
		assert.ok(!same(socket, first));
		assert.equal(g.accepted.length, 3, "its loss dialed no other before the take");
	});

	it("ends with the link and dials no other", async () => {
		dial = new RelayDial(g.url);
		dial.warm();
		const first = await g.next();
		const closed = new Promise((resolve) => first.once("close", resolve));
		dial.close();
		await named(closed, "the connection dialed ahead closed");
		dial.warm();
		assert.equal(g.accepted.length, 1);
	});
});
