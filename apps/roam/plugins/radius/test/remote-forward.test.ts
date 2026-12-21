// This device's forwards on the host link (`remote-forward.ts`, `remote-link.ts`) on Pi Roam's real server against a
// fake relay (`remote-world.ts`), with a program of the case's own on a port of `localhost`: the owner reaches a
// forward, HTTP and WebSocket, bodies both ways, the program seeing its own host and origin, the public origin
// forwarded, its cookies and its `Set-Cookie` (never its own `x-radius-admit`); a redirect to the program's own address
// points at the forward's origin; nobody signed in reaches only a public forward, anyone else none, and an unknown
// forward or Pi Roam's own port looks unknown (404, 1008); another page's WebSocket or post is refused with the owner's
// access; a visitor's channels end once the forward is private, and visitors hold at most 8 WebSockets at once; a port
// nothing listens on answers 502.
// One Pi and host link: no case changes the registration or the relay. Each starts its own program and closes
// its forwards afterwards (a later program may get the same port).

import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Forward, Opened } from "@earendil-works/pi-roam/v1/ports";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type ForwardCarrier, ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { type WebSocket, WebSocketServer } from "ws";
import { ORGANIZATION } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { DeviceForwardsStore } from "../device-forwards.ts";
import { VISITORS } from "../remote-forward.ts";
import { forwardOrigin, named, OWNER, type SocketAnswer } from "./fake-relay.ts";
import { RADIUS_BUILT_INS } from "./radius-world.ts";
import { type RemoteWorld, remoteWorld } from "./remote-world.ts";

let w: RemoteWorld;
let program: Program;

before(async () => {
	w = await remoteWorld({ leaveOut: onlyBuiltIns(...RADIUS_BUILT_INS) });
	await w.online();
});

after(() => w?.close());

beforeEach(async () => {
	program = await startProgram();
});

afterEach(async () => {
	try {
		const { carrier, machine } = await device();
		for (const { forward } of (await carrier.read(machine, context)).forwards)
			await carrier.close(machine, forward, context);
		assert.deepEqual(w.t.errors, []);
	} finally {
		await program?.close();
	}
});

/** Opened by a person in Settings. */
const BY_PERSON: Opened = { kind: "person", person: ids.person("p1") };

/** This device's carrier and its machine id. */
async function device(): Promise<{ carrier: ForwardCarrier; machine: MachineId }> {
	const carrier = (await w.t.host.registry(ForwardCarriers, context)).value.get(ThisDevice.name)!.value;
	const thing: ThingId = await w.t.host.root(
		async (ctx) =>
			until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				within("This device", ctx),
			),
		context,
	);
	// This device's id, as the things layer made it.
	return { carrier, machine: thing as MachineId };
}

/** Opens `port` (the program's by default) as a person, `public` when asked. */
async function forwardOf(options: { readonly port?: number; readonly public?: boolean } = {}): Promise<Forward> {
	const { carrier, machine } = await device();
	return carrier.open(
		machine,
		{ port: options.port ?? program.port, opened: BY_PERSON, ...(options.public ? { public: true } : {}) },
		context,
	);
}

/** `connection_open`'s fields of a channel to `forward` at its origin, as the owner or with no principal. */
function toForward(forward: string, as: "owner" | "anonymous" = "owner"): Readonly<Record<string, unknown>> {
	return as === "owner"
		? { forward, public_origin: forwardOrigin(forward) }
		: { forward, public_origin: forwardOrigin(forward, "public"), principal: undefined };
}

describe("the owner's channels", () => {
	it("reach the program with its own host and origin, the public origin forwarded, the cookies both ways", async () => {
		const { forward } = await forwardOf();
		const origin = forwardOrigin(forward);
		const body = Buffer.alloc(300 * 1024, 97);
		const answer = await w.relay.http(
			{
				method: "POST",
				path: "/echo?x=1",
				headers: [
					["Origin", origin],
					["Cookie", "app=1"],
					["X-Forwarded-For", "203.0.113.9"],
					["X-Pi-Radius-Principal", "someone"],
					["Content-Length", String(body.byteLength)],
				],
				body,
			},
			{ open: toForward(forward), window: 16 * 1024 },
		);
		assert.equal(answer.kind === "response" && answer.status, 200);
		const seen = JSON.parse(answer.kind === "response" ? answer.body.toString("utf8") : "null");
		assert.deepEqual(seen, {
			method: "POST",
			path: "/echo?x=1",
			host: `localhost:${program.port}`,
			origin: `http://localhost:${program.port}`,
			cookie: "app=1",
			forwardedHost: new URL(origin).host,
			forwardedProto: "http",
			forwardedFor: null,
			mark: null,
			bytes: 300 * 1024,
		});
		assert.equal(answer.kind === "response" && answer.headers.get("set-cookie"), "app=2; Path=/");
		assert.equal(answer.kind === "response" && answer.headers.get("x-radius-admit"), null, "a forward admits no one");
		const big = await w.relay.http({ method: "GET", path: "/big" }, { open: toForward(forward), window: 64 * 1024 });
		assert.equal(big.kind === "response" && big.body.byteLength, 1024 * 1024, "a body larger than the window back");
	});

	it("points a redirect to the program's own address at the forward's origin", async () => {
		const { forward } = await forwardOf();
		const answer = await w.relay.http({ method: "GET", path: "/redirect" }, { open: toForward(forward) });
		assert.equal(answer.kind === "response" && answer.status, 302);
		assert.equal(
			answer.kind === "response" && answer.headers.get("location"),
			`${forwardOrigin(forward)}/next?a=1`,
			"the redirect at the forward's origin",
		);
	});

	it("pipe a WebSocket both ways", async () => {
		const { forward } = await forwardOf();
		const answer = await w.relay.socket("/ws", [["Origin", forwardOrigin(forward)]], toForward(forward));
		assert.equal(answer.kind, "paired");
		const socket = (answer as Extract<typeof answer, { kind: "paired" }>).socket;
		socket.send("hello");
		assert.equal(await nextMessage(socket), "hello");
		socket.close();
	});

	it("are refused from another page: its WebSocket, its post", async () => {
		const { forward } = await forwardOf();
		const stranger = forwardOrigin("other", "public");
		assert.equal(
			refusal(await w.relay.socket("/ws", [["Origin", stranger]], toForward(forward))),
			1008,
			"another page's WebSocket refused",
		);
		const post = await w.relay.http(
			{ method: "POST", path: "/echo", headers: [["Origin", stranger]] },
			{ open: toForward(forward) },
		);
		assert.equal(post.kind === "response" && post.status, 403, "another Radius page posts nothing");
		const sibling = await w.relay.socket("/ws", [["Origin", forwardOrigin("sibling1")]], toForward(forward));
		assert.equal(sibling.kind, "paired", "a sibling forward's page may");
		if (sibling.kind === "paired") sibling.socket.close();
	});
});

describe("who reaches a forward", () => {
	it("nobody signed in only once it is public", async () => {
		const { forward } = await forwardOf();
		const hidden = await w.relay.http({ method: "GET", path: "/echo" }, { open: toForward(forward, "anonymous") });
		assert.equal(hidden.kind === "response" && hidden.status, 404, "a private forward looks unknown");
		assert.equal(refusal(await w.relay.socket("/ws", [], toForward(forward, "anonymous"))), 1008);
		const { carrier, machine } = await device();
		await carrier.setPublic(machine, { forward, public: true }, context);
		const shown = await w.relay.http({ method: "GET", path: "/echo" }, { open: toForward(forward, "anonymous") });
		assert.equal(shown.kind === "response" && shown.status, 200, "a public forward answers anyone");
	});

	it("anyone else than the owner never, public or not", async () => {
		const { forward } = await forwardOf({ public: true });
		const other = { kind: "user", id: "principal-2", organization_id: ORGANIZATION };
		for (const principal of [other, { ...OWNER, organization_id: "org-other" }]) {
			const answer = await w.relay.http(
				{ method: "GET", path: "/echo" },
				{ open: { ...toForward(forward), principal } },
			);
			assert.equal(answer.kind === "response" && answer.status, 404, `unknown to ${JSON.stringify(principal)}`);
		}
	});

	it("an unknown forward and Pi Roam's own port look unknown", async () => {
		const unknown = await w.relay.http({ method: "GET", path: "/" }, { open: toForward("nosuch1") });
		assert.equal(unknown.kind === "response" && unknown.status, 404);
		assert.equal(refusal(await w.relay.socket("/", [], toForward("nosuch1"))), 1008);
		// Stored past the carrier, which refuses it: the link never reaches Pi Roam itself.
		const own = await w.t.host.root(
			async (ctx) => (await ctx.get(DeviceForwardsStore, {})).open({ port: w.t.port, opened: BY_PERSON }, ctx),
			context,
		);
		const answer = await w.relay.http({ method: "GET", path: "/" }, { open: toForward(own.forward) });
		assert.equal(answer.kind === "response" && answer.status, 404, "Pi Roam's own port looks unknown");
	});

	it("ends a visitor's WebSocket once the forward is private", async () => {
		const { forward } = await forwardOf({ public: true });
		const answer = await w.relay.socket("/ws", [], toForward(forward, "anonymous"));
		assert.equal(answer.kind, "paired");
		const socket = (answer as Extract<typeof answer, { kind: "paired" }>).socket;
		const closed = new Promise<number>((resolve) => socket.on("close", resolve));
		const { carrier, machine } = await device();
		await carrier.setPublic(machine, { forward, public: false }, context);
		await named(closed, "the visitor's socket closed");
	});

	it("lets visitors hold at most 8 WebSockets at once", async () => {
		const { forward } = await forwardOf({ public: true });
		const sockets: WebSocket[] = [];
		for (let at = 0; at < VISITORS.ws; at++) {
			const answer = await w.relay.socket("/ws", [], toForward(forward, "anonymous"));
			assert.equal(answer.kind, "paired", `visitor ${at + 1}`);
			if (answer.kind === "paired") sockets.push(answer.socket);
		}
		assert.equal(
			refusal(await w.relay.socket("/ws", [], toForward(forward, "anonymous"))),
			1008,
			"the ninth visitor refused",
		);
		const owners = await w.relay.socket("/ws", [], toForward(forward));
		assert.equal(owners.kind, "paired", "the owner's are not counted");
		if (owners.kind === "paired") sockets.push(owners.socket);
		for (const socket of sockets) socket.close();
	});
});

describe("a port nothing listens on", () => {
	it("answers 502 saying so", async () => {
		const port = program.port;
		await program.close();
		const { forward } = await forwardOf({ port });
		const answer = await w.relay.http({ method: "GET", path: "/" }, { open: toForward(forward) });
		assert.equal(answer.kind === "response" && answer.status, 502);
		assert.match(answer.kind === "response" ? answer.body.toString("utf8") : "", /Nothing is listening on port/);
	});
});

/** A program listening on a port of `localhost`: what a forward reaches. */
type Program = { readonly port: number; close(): Promise<void> };

/**
 * Starts the program: `/echo` answers what it got (and sets a cookie), `/big` a MiB, `/redirect` a redirect to its own
 * address, `/ws` echoes WebSocket messages.
 */
async function startProgram(): Promise<Program> {
	const server: Server = createServer((request, response) => {
		const parts: Buffer[] = [];
		request.on("data", (chunk: Buffer) => parts.push(chunk));
		request.on("end", () => {
			if (request.url === "/big") return void response.end(Buffer.alloc(1024 * 1024, 120));
			if (request.url === "/redirect") {
				return void response.writeHead(302, { location: `http://localhost:${port}/next?a=1` }).end();
			}
			const header = (name: string) => request.headers[name] ?? null;
			response.writeHead(200, {
				"content-type": "application/json",
				"set-cookie": "app=2; Path=/",
				"x-radius-admit": "forged",
			});
			response.end(
				JSON.stringify({
					method: request.method,
					path: request.url,
					host: header("host"),
					origin: header("origin"),
					cookie: header("cookie"),
					forwardedHost: header("x-forwarded-host"),
					forwardedProto: header("x-forwarded-proto"),
					forwardedFor: header("x-forwarded-for"),
					mark: header("x-pi-radius-principal"),
					bytes: Buffer.concat(parts).byteLength,
				}),
			);
		});
	});
	const sockets = new WebSocketServer({ server, path: "/ws" });
	sockets.on("connection", (socket) => socket.on("message", (data, binary) => socket.send(data, { binary })));
	await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
	const port = (server.address() as AddressInfo).port;
	let closed: Promise<void> | undefined;
	return {
		port,
		close: () => {
			closed ??= new Promise<void>((resolve) => {
				for (const client of sockets.clients) client.terminate();
				sockets.close();
				server.closeAllConnections();
				server.close(() => resolve());
			});
			return closed;
		},
	};
}

/**
 * A WebSocket channel's refusal code, or `"paired"` (its socket closed): never the answer itself, whose socket an
 * assertion's diff would walk.
 */
function refusal(answer: SocketAnswer): number | undefined | "paired" {
	if (answer.kind === "refused") return answer.code;
	answer.socket.close();
	return "paired";
}

/** `socket`'s next message as text. */
function nextMessage(socket: WebSocket): Promise<string> {
	return named(
		new Promise((resolve) => socket.once("message", (data: Buffer) => resolve(data.toString()))),
		"a message",
	);
}
