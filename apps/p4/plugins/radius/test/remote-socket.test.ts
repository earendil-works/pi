// The registration's WebSocket channels (`remote-socket.ts`) on p4's real server against a fake relay
// (`remote-world.ts`): each pairs on a socket of its own (the bearer, `pi-server.channel.v1`), pipes both ways and
// closes with p4's close; one p4 refuses is refused.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { WebSocket } from "ws";
import { named, PUBLIC_ORIGIN } from "./fake-relay.ts";
import { type RemoteWorld, remoteWorld } from "./remote-world.ts";

let w: RemoteWorld;

beforeEach(async () => {
	w = await remoteWorld();
});

afterEach(() => w?.close());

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
	it("pair on a socket of their own, pipe both ways and close with p4's close", async () => {
		await w.connected();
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
		await w.connected();
		assert.deepEqual(await w.relay.socket("/_test/none", [["Origin", PUBLIC_ORIGIN]]), {
			kind: "refused",
			code: 1011,
		});
	});
});
