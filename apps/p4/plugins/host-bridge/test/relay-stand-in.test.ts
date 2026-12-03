// The relay stand-in (`relay-stand-in/`, a dev-only stand-in for p4's Radius plugin, ERNDL-721, used by ERNDL-1199's
// local end-to-end run) on p4's real server, against a fake relay of the test's own: an HTTP server that answers the
// gateway's `/v1/context` for the token and accepts the host socket only with the token, `pi-server.host.v2` and
// `bridge=pi-host`, then speaks the relay's side of the protocol (control messages, data frames). A test plugin answers
// a request's body and headers and echoes on a socket; the probe plugin answers who signed in.
//
// The stand-in connects; the owner's HTTP channel for `/` comes back 200, framable by the shell only, without cookies;
// a relayed visit of the stand-in's sign-in route goes on to a fresh owner link, whose sign-in is the machine's owner
// (a relayed request carrying its token is the owner; one carrying none is refused, 401); the route refuses a request
// not relayed (403); a relayed request's cookie and forwarded headers are not passed on, its body is; a WebSocket
// channel echoes text and binary and closes with p4's close; a channel of no principal, another principal, a guest, a
// forward or a stream is refused with 1008; a forwarded request on loopback without the stand-in's secret is refused
// (403).
// The owner's `/chord` link (its token as the page offers it) stays open as the owner and ends when the host link
// drops. Replaced by another host (1012), the stand-in connects without `replace=1` (refused with 409 while that host is
// there) until it is the host again; then a lost link reconnects with `replace=1`.
//
// Every wait is named, with no deadline of its own (the case's timeout ends it and prints it), and a reply pending when
// the host socket closes fails (Astra's review round 1: a fixture that stopped sending `end` left a case waiting for
// ever, and the server never closed).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	LINK_PROTOCOL,
	type P4Principal,
	TOKEN_PROTOCOL,
	until,
	type WebSocketLike,
	webSocketLink,
} from "@earendil-works/p4/v1";
import { type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { type WebSocket, WebSocketServer } from "ws";
import { within } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { Me } from "../../things/me.ts";

/** The fixture, copied for each run as a Pi's user root gets it: Chord loads no plugin inside another (the host bridge). */
const STAND_IN = fileURLToPath(new URL("./relay-stand-in", import.meta.url));

const PROBE = fileURLToPath(new URL("../../../test/plugins/probe", import.meta.url));

const TOKEN = "radius-test-token";

const OWNER = { kind: "user", id: "user-owner", organization_id: "org-1" } as const;

const SHELL = "http://radius.localhost:8787";

const PUBLIC_ORIGIN = "http://pi-test.radius.localhost:8787";

/** The stand-in's sign-in route, its provider's page. */
const SIGN_IN_ROUTE = "/_p4/sign-in/relay-stand-in/";

/**
 * A test plugin: `POST /_test/echo` answers what the request carried; the socket `/_test/echo` echoes, `bye` closes.
 * Both public: they show what the relay passes on, the sign-in cases who it signs in.
 */
const ECHO_PLUGIN = `import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Http } from "@earendil-works/p4/v1/server";
export default defineFacet((host) => {
	contribute(host, "relay-echo", (self) => {
		self.contribute(Http, {
			routes: {
				"POST /_test/echo": {
					public: true,
					handler: async (request) => {
						let body = "";
						for await (const chunk of request.body()) body += new TextDecoder().decode(chunk);
						return { kind: "json", value: { body, origin: request.origin, provenance: request.provenance,
							cookie: request.headers.get("cookie"), forwarded: request.headers.get("x-forwarded-for") } };
					},
				},
			},
			sockets: {
				"/_test/echo": {
					public: true,
					handler: (socket) => {
						socket.on("message", (data, binary) => {
							if (!binary && String(data) === "bye") socket.close(4000, "bye");
							else socket.send(binary ? data : String(data), { binary });
						});
					},
				},
			},
		});
	});
});
`;

/** What a relayed HTTP channel gave back: the response head and body, or the relay's close with its code. */
type HttpAnswer =
	| { readonly kind: "response"; readonly status: number; readonly headers: Headers; readonly body: Buffer }
	| { readonly kind: "closed"; readonly code: number | undefined };

/**
 * `promise`, a wait named `what` (`within`): no deadline of its own; a case that timed out ends it, rejecting, and
 * prints it among the waits it began.
 */
function named<T>(promise: Promise<T>, what: string): Promise<T> {
	const signal = within(what, context).abortSignal!;
	const ended = new Promise<never>((_, reject) =>
		signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
	);
	return Promise.race([promise, ended]);
}

/** A channel's listener in the fake relay: what the stand-in sent on it, and the host socket's loss. */
type ChannelListener = { message(message: Relayed): void; gone(error: Error): void };

/** A connect attempt the fake relay saw: its URL, and whether it refused it (another host is connected). */
type Attempt = { readonly url: URL; readonly refused: boolean; readonly protocol: string };

/**
 * The relay's side: the host socket the stand-in opened, and what each channel got back. While `occupied` (another host
 * of the server id is connected) it refuses a connect without `replace=1` with 409, as the relay does.
 */
class FakeRelay {
	readonly server: Server;
	readonly #sockets = new WebSocketServer({
		noServer: true,
		handleProtocols: (offered) => (offered.has("pi-server.host.v2") ? "pi-server.host.v2" : false),
	});
	readonly attempts: Attempt[] = [];
	occupied = false;
	#attempted: (() => void)[] = [];
	#host: WebSocket | undefined;
	#connected: PromiseWithResolvers<WebSocket> = Promise.withResolvers();
	readonly #listeners = new Map<string, ChannelListener>();
	#pong: PromiseWithResolvers<void> = Promise.withResolvers();

	constructor(serverId: string) {
		this.server = createServer((request, response) => {
			const authorized = request.headers.authorization === `Bearer ${TOKEN}`;
			if (request.url !== "/v1/context" || !authorized) return void response.writeHead(401).end();
			response.writeHead(200, { "content-type": "application/json" });
			response.end(
				JSON.stringify({
					actor: { principal_id: OWNER.id, principal_kind: OWNER.kind },
					organization: { id: OWNER.organization_id, slug: "org" },
				}),
			);
		});
		this.server.on("upgrade", (request: IncomingMessage, socket, head) => {
			const url = new URL(request.url ?? "/", "http://relay");
			if (
				url.pathname !== `/v1/servers/${serverId}/connect` ||
				url.searchParams.get("bridge") !== "pi-host" ||
				request.headers.authorization !== `Bearer ${TOKEN}`
			) {
				socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
				return;
			}
			if (this.occupied && url.searchParams.get("replace") !== "1") {
				this.#attempt({ url, refused: true, protocol: "" });
				socket.end("HTTP/1.1 409 Conflict\r\n\r\n");
				return;
			}
			this.#sockets.handleUpgrade(request, socket, head, (ws) => {
				this.#attempt({ url, refused: false, protocol: ws.protocol });
				this.#accepted(ws);
			});
		});
	}

	/** The host socket once the stand-in is connected (now or on its next connect). */
	connected(): Promise<WebSocket> {
		return named(this.#connected.promise, "the stand-in's connect");
	}

	/** Connect attempt `index` (counted from the first), once the stand-in made it. */
	async attempt(index: number): Promise<Attempt> {
		while (this.attempts.length <= index) {
			await named(new Promise<void>((resolve) => this.#attempted.push(resolve)), `connect attempt ${index}`);
		}
		return this.attempts[index]!;
	}

	/** Opens an HTTP channel for `request` (as the owner unless `open` says otherwise) and reads the answer. */
	async http(
		request: { method: string; path: string; headers?: [string, string][]; body?: string },
		open: Partial<Record<"principal" | "forward" | "kind", unknown>> = {},
	): Promise<HttpAnswer> {
		const host = await this.connected();
		const id = randomUUID();
		const head = { method: request.method, path: request.path, headers: request.headers ?? [] };
		const chunks: Buffer[] = [];
		let response: { status: number; headers: [string, string][] } | undefined;
		const answer = new Promise<HttpAnswer>((resolve, reject) => {
			this.#listeners.set(id, {
				message: (message) => {
					if (message.kind === "close") resolve({ kind: "closed", code: message.code });
					else if (message.kind === "response") response = message;
					else if (message.type !== "end") chunks.push(message.payload);
					else if (response !== undefined) {
						const headers = new Headers(response.headers);
						resolve({ kind: "response", status: response.status, headers, body: Buffer.concat(chunks) });
					}
				},
				gone: reject,
			});
		});
		host.send(JSON.stringify(opening(id, "http", head, open)));
		if (request.body !== undefined) host.send(frame(id, 1, Buffer.from(request.body)));
		host.send(frame(id, 3, Buffer.alloc(0)));
		try {
			return await named(answer, `the answer to ${request.method} ${request.path}`);
		} finally {
			this.#listeners.delete(id);
		}
	}

	/** Opens a WebSocket channel to `path`: send text or binary, read what comes back, and how it closed. */
	async socket(path: string, headers: [string, string][]): Promise<RelayedSocket> {
		const host = await this.connected();
		const id = randomUUID();
		const received: Relayed[] = [];
		let failure: Error | undefined;
		let wake = () => {};
		this.#listeners.set(id, {
			message: (message) => {
				received.push(message);
				wake();
			},
			gone: (error) => {
				failure = error;
				wake();
			},
		});
		host.send(JSON.stringify(opening(id, "ws", { method: "GET", path, headers }, {})));
		const next = async (): Promise<Relayed> => {
			while (received.length === 0) {
				if (failure !== undefined) throw failure;
				await new Promise<void>((resolve) => {
					wake = resolve;
				});
			}
			return received.shift()!;
		};
		return {
			send: (type, payload) => host.send(frame(id, type === "text" ? 2 : 1, Buffer.from(payload))),
			next: () => named(next(), `a message on ${path}`),
		};
	}

	/** Opens a WebSocket channel to `path` as a socket Chord's `webSocketLink` takes, as a browser's page has it. */
	async chordSocket(path: string, headers: [string, string][]): Promise<WebSocketLike> {
		const host = await this.connected();
		const id = randomUUID();
		const socket = new RelayedSocketLike(
			(payload) => host.send(frame(id, 1, Buffer.from(payload))),
			() => host.send(JSON.stringify({ version: 2, type: "connection_close", connection_id: id, code: 1000 })),
		);
		this.#listeners.set(id, { message: (message) => socket.relayed(message), gone: () => socket.gone() });
		host.send(JSON.stringify(opening(id, "ws", { method: "GET", path, headers }, {})));
		return socket;
	}

	/** Drops the host socket as a lost network does: no close handshake. */
	drop(): void {
		this.#host?.terminate();
	}

	/** Closes the host socket as the relay does when another host of the server id replaced it. */
	replaced(): void {
		this.occupied = true;
		this.#host?.close(1012, "Server host replaced");
	}

	/** Sends the relay's ping on the host socket and waits for the stand-in's pong. */
	async ping(): Promise<void> {
		this.#pong = Promise.withResolvers();
		(await this.connected()).send(JSON.stringify({ version: 2, type: "ping" }));
		await named(this.#pong.promise, "the pong");
	}

	#attempt(attempt: Attempt): void {
		this.attempts.push(attempt);
		for (const wake of this.#attempted.splice(0)) wake();
	}

	#accepted(ws: WebSocket): void {
		this.#host = ws;
		this.#connected.resolve(ws);
		ws.on("close", () => this.#lost(ws));
		ws.on("message", (data: Buffer, binary) => {
			if (binary) {
				const channel = idOf(data.subarray(2, 18));
				const type = data[1] === 3 ? "end" : data[1] === 2 ? "text" : "binary";
				this.#listeners.get(channel)?.message({ kind: "data", type, payload: data.subarray(18) });
				return;
			}
			const message = JSON.parse(String(data)) as {
				type: string;
				connection_id?: string;
				code?: number;
				status?: number;
				headers?: [string, string][];
			};
			if (message.type === "pong") this.#pong.resolve();
			const listener = this.#listeners.get(message.connection_id ?? "");
			if (message.type === "connection_close") listener?.message({ kind: "close", code: message.code });
			if (message.type === "response") {
				listener?.message({ kind: "response", status: message.status ?? 0, headers: message.headers ?? [] });
			}
		});
	}

	/** The host socket `ws` closed: every channel's pending reply fails, and the next connect is waited for. */
	#lost(ws: WebSocket): void {
		if (this.#host !== ws) return;
		this.#host = undefined;
		this.#connected = Promise.withResolvers();
		const listeners = [...this.#listeners.values()];
		this.#listeners.clear();
		for (const listener of listeners) listener.gone(new Error("the host socket closed"));
	}

	/** Closes the host socket and the server, its connections cut. */
	async close(): Promise<void> {
		this.#host?.terminate();
		for (const client of this.#sockets.clients) client.terminate();
		this.#sockets.close();
		this.server.closeAllConnections();
		await new Promise((resolve) => this.server.close(resolve));
	}
}

/** What the stand-in sent on a channel. */
type Relayed =
	| { readonly kind: "data"; readonly type: "binary" | "text" | "end"; readonly payload: Buffer }
	| { readonly kind: "response"; readonly status: number; readonly headers: [string, string][] }
	| { readonly kind: "close"; readonly code: number | undefined };

/** A relayed WebSocket channel as the relay drives it. */
type RelayedSocket = {
	send(type: "text" | "binary", payload: string | Uint8Array): void;
	next(): Promise<Relayed>;
};

/** A relayed WebSocket channel as a browser's socket: open at once (the stand-in queues until p4 accepts), binary. */
class RelayedSocketLike implements WebSocketLike {
	readyState = 1;
	binaryType = "arraybuffer";
	readonly #send: (payload: Uint8Array) => void;
	readonly #close: () => void;
	readonly #listeners = new Map<string, Set<(event: { readonly data: unknown }) => void>>();

	constructor(send: (payload: Uint8Array) => void, close: () => void) {
		this.#send = send;
		this.#close = close;
	}

	send(data: Uint8Array<ArrayBuffer>): void {
		this.#send(data);
	}

	close(): void {
		if (this.readyState === 3) return;
		this.#close();
		this.#closed();
	}

	addEventListener(type: string, listener: (event: { readonly data: unknown }) => void): void {
		const listeners = this.#listeners.get(type) ?? new Set();
		this.#listeners.set(type, listeners.add(listener));
	}

	removeEventListener(type: string, listener: (event: { readonly data: unknown }) => void): void {
		this.#listeners.get(type)?.delete(listener);
	}

	/** The host socket is gone: the channel with it. */
	gone(): void {
		this.#closed();
	}

	/** What the stand-in sent on the channel: a binary message, or its close. */
	relayed(message: Relayed): void {
		if (message.kind === "close") this.#closed();
		else if (message.kind === "data" && message.type === "binary") {
			const data = message.payload.buffer.slice(
				message.payload.byteOffset,
				message.payload.byteOffset + message.payload.byteLength,
			);
			for (const listener of this.#listeners.get("message") ?? []) listener({ data });
		}
	}

	#closed(): void {
		if (this.readyState === 3) return;
		this.readyState = 3;
		for (const listener of this.#listeners.get("close") ?? []) listener({ data: undefined });
	}
}

/** A `connection_open` of channel `id` as the owner, with `open`'s fields over it. */
function opening(id: string, kind: string, request: object, open: object): object {
	return {
		version: 2,
		type: "connection_open",
		connection_id: id,
		kind,
		principal: OWNER,
		public_origin: PUBLIC_ORIGIN,
		request,
		...open,
	};
}

/** A data frame of channel `id`. */
function frame(id: string, type: number, payload: Buffer): Buffer {
	return Buffer.concat([Buffer.from([2, type]), Buffer.from(id.replaceAll("-", ""), "hex"), payload]);
}

/** A channel's UUID from its 16 bytes. */
function idOf(bytes: Buffer): string {
	const hex = bytes.toString("hex");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

describe("the relay stand-in", { timeout: 120_000 }, () => {
	let root: string;
	let relay: FakeRelay;
	let t: TestServer;

	before(async () => {
		root = await realpath(await mkdtemp(join(tmpdir(), "p4-relay-stand-in-")));
		const serverId = randomUUID();
		relay = new FakeRelay(serverId);
		await new Promise<void>((resolve) => relay.server.listen(0, "127.0.0.1", resolve));
		const gateway = `http://127.0.0.1:${(relay.server.address() as AddressInfo).port}`;
		const dataDir = join(root, "pi");
		await mkdir(dataDir, { mode: 0o700 });
		await writeFile(
			join(dataDir, "relay-stand-in.json"),
			JSON.stringify({ gateway, serverId, token: TOKEN, name: "Test Pi", shell: SHELL }),
		);
		const standIn = join(root, "relay-stand-in");
		await cp(STAND_IN, standIn, { recursive: true });
		const echo = join(root, "relay-echo");
		await mkdir(echo);
		await writeFile(
			join(echo, "package.json"),
			JSON.stringify({ name: "relay-echo", private: true, type: "module" }),
		);
		await writeFile(join(echo, "server.ts"), ECHO_PLUGIN);
		t = await testServer({ dataDir, plugins: [standIn, PROBE, echo] }, context);
	});

	after(async () => {
		try {
			await t?.close(context);
		} finally {
			await relay?.close();
			await rm(root, { recursive: true, force: true });
		}
	});

	/**
	 * Signs the owner in as a relayed page does: its visit of the stand-in's route answers a page that goes to a fresh
	 * owner link on the public origin, whose page posts the fragment's token; the sign-in's token it answers.
	 */
	async function relayedSignIn(): Promise<string> {
		const visit = await relay.http({ method: "GET", path: SIGN_IN_ROUTE, headers: [["Accept", "text/html"]] });
		assert.equal(visit.kind === "response" && visit.status, 200);
		const page = visit.kind === "response" ? visit.body.toString("utf8") : "";
		const to = /location\.replace\(("[^"]*")\)/.exec(page)?.[1];
		assert.ok(to !== undefined, page);
		const link = new URL(JSON.parse(to) as string, PUBLIC_ORIGIN);
		assert.equal(link.pathname, "/_p4/sign-in/owner/");
		const redeemed = await relay.http({
			method: "POST",
			path: link.pathname,
			headers: [
				["Origin", PUBLIC_ORIGIN],
				["Content-Type", "application/json"],
			],
			body: JSON.stringify({ token: link.hash.slice(1) }),
		});
		assert.equal(redeemed.kind === "response" && redeemed.status, 200);
		const answer = JSON.parse(redeemed.kind === "response" ? redeemed.body.toString("utf8") : "null") as {
			readonly token: string;
			readonly open: string;
		};
		assert.equal(answer.open, "/");
		return answer.token;
	}

	it("connects as a v2 host that speaks the host bridge, with its name, replacing a host left behind", async () => {
		await relay.connected();
		const connect = await relay.attempt(0);
		assert.equal(connect.protocol, "pi-server.host.v2");
		assert.equal(connect.url.searchParams.get("name"), "Test Pi");
		assert.equal(connect.url.searchParams.get("replace"), "1");
		await relay.ping();
	});

	it("answers the owner's channel for / with the page, framable by the shell only, without cookies", async () => {
		const answer = await relay.http({
			method: "GET",
			path: "/",
			headers: [
				["Host", "pi-test.radius.localhost:8787"],
				["Accept", "text/html"],
				["X-Radius-Shell-Origin", SHELL],
			],
		});
		assert.equal(answer.kind, "response");
		assert.equal(answer.status, 200);
		const csp = answer.headers.get("content-security-policy") ?? "";
		assert.match(csp, /frame-ancestors http:\/\/radius\.localhost:8787(;|$)/);
		assert.equal(answer.headers.get("set-cookie"), null);
		assert.match(answer.body.toString("utf8"), /<!doctype html>/i);
	});

	it("frames the page for no other shell than the configured one", async () => {
		const answer = await relay.http({
			method: "GET",
			path: "/",
			headers: [["X-Radius-Shell-Origin", "http://elsewhere.localhost:8787"]],
		});
		assert.equal(answer.kind, "response");
		assert.match(answer.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
	});

	it("signs the owner in through a relayed visit of its sign-in route: a fresh owner link's sign-in", async () => {
		const owner = await t.host.root(async (ctx) => (await ctx.get(ThingsStore, {})).machineOwner({}, ctx), context);
		const principal = (token?: string) => {
			const headers: [string, string][] = token === undefined ? [] : [["Authorization", `Bearer ${token}`]];
			return relay.http({ method: "GET", path: "/_probe/principal", headers });
		};
		// A relayed request carrying no sign-in is no one: the probe's route needs a principal.
		const nobody = await principal();
		assert.equal(nobody.kind === "response" && nobody.status, 401);
		const token = await relayedSignIn();
		const answer = await principal(token);
		assert.equal(answer.kind === "response" && answer.status, 200);
		assert.deepEqual(JSON.parse(answer.kind === "response" ? answer.body.toString("utf8") : "null"), {
			kind: "person",
			id: owner.person,
			name: owner.name,
			signIn: token.slice(0, token.indexOf(".")),
		});
	});

	it("refuses its sign-in route to a request not relayed: direct, or forwarded on loopback without the secret", async () => {
		const forwarded = {
			"x-forwarded-host": "pi-test.radius.localhost:8787",
			"x-relay-stand-in-origin": PUBLIC_ORIGIN,
		};
		for (const headers of [{}, forwarded]) {
			const response = await fetch(`http://127.0.0.1:${t.port}${SIGN_IN_ROUTE}`, { headers });
			assert.equal(response.status, 403, JSON.stringify(headers));
		}
	});

	it("passes the body on, and neither the cookie nor the browser's forwarded headers", async () => {
		const answer = await relay.http({
			method: "POST",
			path: "/_test/echo",
			headers: [
				["Origin", PUBLIC_ORIGIN],
				["Cookie", "p4=stolen"],
				["X-Forwarded-For", "203.0.113.9"],
				["Content-Type", "text/plain"],
			],
			body: "hello through the relay",
		});
		assert.equal(answer.kind, "response");
		assert.equal(answer.status, 200);
		assert.deepEqual(JSON.parse(answer.body.toString("utf8")), {
			body: "hello through the relay",
			origin: PUBLIC_ORIGIN,
			provenance: { kind: "relayed", relay: "relay-stand-in", origin: PUBLIC_ORIGIN },
			cookie: null,
			forwarded: null,
		});
	});

	it("pipes a WebSocket channel both ways and closes it with p4's close", async () => {
		const socket = await relay.socket("/_test/echo", [["Origin", PUBLIC_ORIGIN]]);
		socket.send("text", "hello");
		assert.deepEqual(await socket.next(), { kind: "data", type: "text", payload: Buffer.from("hello") });
		socket.send("binary", new Uint8Array([1, 2, 3]));
		assert.deepEqual(await socket.next(), { kind: "data", type: "binary", payload: Buffer.from([1, 2, 3]) });
		socket.send("text", "bye");
		assert.deepEqual(await socket.next(), { kind: "close", code: 4000 });
	});

	it("refuses a channel of no principal, another principal, a guest, a forward and a stream with 1008", async () => {
		const other = { kind: "user", id: "user-other", organization_id: "org-1", email: "other@example.com" };
		const guest = { kind: "guest", id: randomUUID() };
		const opens = [
			{ principal: undefined },
			{ principal: other },
			{ principal: guest },
			{ forward: "fwd1" },
			{ kind: "stream" },
		];
		for (const open of opens) {
			const answer = await relay.http({ method: "GET", path: "/" }, open);
			assert.deepEqual(answer, { kind: "closed", code: 1008 }, JSON.stringify(open));
		}
	});

	it("refuses a forwarded request on loopback without the stand-in's secret", async () => {
		for (const secret of [undefined, "0".repeat(64)]) {
			const response = await fetch(`http://127.0.0.1:${t.port}/_probe/principal`, {
				headers: {
					"x-forwarded-host": "pi-test.radius.localhost:8787",
					"x-relay-stand-in-origin": PUBLIC_ORIGIN,
					...(secret === undefined ? {} : { "x-relay-stand-in-secret": secret }),
				},
			});
			assert.equal(response.status, 403);
		}
	});
	// Last but one: it drops the host socket (the stand-in reconnects after its backoff).
	it("keeps the owner's /chord link open as the owner, and ends it when the host link drops", async () => {
		const token = await relayedSignIn();
		const client = createHost<P4Principal>({ onError: (error) => console.error(error) });
		try {
			// The subprotocols the page's link offers: p4's, then its sign-in's token.
			const socket = await relay.chordSocket("/chord", [
				["Origin", PUBLIC_ORIGIN],
				["Sec-WebSocket-Protocol", `${LINK_PROTOCOL}, ${TOKEN_PROTOCOL}${token}`],
			]);
			client.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
			await named(client.load([], context), "the client's load");
			const owner = await t.host.root(
				async (ctx) => (await ctx.get(ThingsStore, {})).machineOwner({}, ctx),
				context,
			);
			const me = await until((await named(client.get(Me, {}, context), "Me")).me, () => true, within("Me", context));
			assert.deepEqual(me, { kind: "person", id: owner.person, name: owner.name, owner: true });
			const held = t.host.references(Me);
			assert.equal((await until(held, (all) => all.length === 1, within("the hold", context))).length, 1);
			relay.drop();
			await until(held, (all) => all.length === 0, within("the link's end on p4", context));
		} finally {
			await named(client.close(context), "the client's close");
		}
	});

	// Astra's review round 1 (S6): two stand-ins with one configuration took the server from each other for ever.
	it("waits without replace=1 after another host replaced it, and replaces again once it is the host", async () => {
		await relay.connected();
		const from = relay.attempts.length;
		relay.replaced();
		const waiting = await relay.attempt(from);
		assert.equal(waiting.url.searchParams.get("replace"), null);
		assert.equal(waiting.refused, true);
		relay.occupied = false;
		// The stand-in's backoff: 1 s after the close, 2 s after the refusal.
		const taken = await relay.attempt(from + 1);
		assert.equal(taken.url.searchParams.get("replace"), null);
		assert.equal(taken.refused, false);
		await relay.connected();
		relay.drop();
		const again = await relay.attempt(from + 2);
		assert.equal(again.url.searchParams.get("replace"), "1");
		await relay.connected();
	});
});
