// A fake Radius relay for the registration's tests (`remote.test.ts`): an HTTP server on a loopback port that is the
// Pi's gateway, answering Radius's sign-in side (`test/radius-stand-in.ts`, so the Pi signs in through the real plugin;
// its `/v1/context` names the principal the relay knows as the owner), and speaking the relay's side of protocol v6:
// the host socket (`/v1/servers/<id>/connect`, only `pi-server.host.v6` and a bearer Radius takes now; 409 while
// another host holds the server unless `replace=1`; a refusal a case sets: 401, 403, 429 with `Retry-After`), control
// messages and data frames on it, an HTTP channel's request body sent within its window and its response's credit
// granted as a case reads it, and a WebSocket channel paired with the socket the Pi opens for it
// (`/v1/servers/<id>/channels/<connection>`, `pi-server.channel.v1`, a single-use ticket for a host that asked for
// `channel_tickets=1`, the bearer otherwise or when a case turns tickets off). Its upgrade answer names the
// forwards' origin templates (`x-radius-forward-origin`, `x-radius-public-forward-origin`) unless a case clears them,
// as an older gateway, and the Pi's own addresses (`x-radius-origin`, `x-radius-join-url`) unless a case clears them; a case opens a forward's channel by naming it (`forward`, the forward's public origin, no
// principal for a visitor) in `open`. It takes the Pi's access reports (`PUT /v1/servers/<id>/access`, 204 unless a
// case sets another status) and its renames (`PUT /v1/servers/<id>/name`, 204 unless a case sets another status). What
// the cases check is kept: every connect attempt, every access report and rename, the most
// unacknowledged response bytes of a channel. Every wait is named (`within`), with no deadline of its own, and a reply pending when
// the host socket closes fails.

import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { type WebSocket, WebSocketServer } from "ws";
import { ORGANIZATION, oauthStandIn, type StandInOAuth } from "../../../test/radius-stand-in.ts";
import { SHELL } from "./relay-names.ts";

/** The principal the oauth stand-in's `/v1/context` names: the owner as the relay names a channel's principal. */
export const OWNER = { kind: "user", id: "principal-1", organization_id: ORGANIZATION } as const;

export { SHELL };

/** The public origin the relay names for the Pi's channels. */
export const PUBLIC_ORIGIN = "http://pi-test.radius.localhost:8787";

/** Where the Pi's invite links start at Radius: the shell's join address with the Pi's handle. */
export const JOIN_URL = `${SHELL}/j/h4ndl3`;

/** The label Radius makes this Pi's forward origins with. */
const LABEL = "0123456789abcdef0123456789abcdef";

/** The forwards' origin templates the relay names, Radius's own (`{forward}` the forward's id). */
export const FORWARD_ORIGINS = {
	forward: `http://fwd--${LABEL}--{forward}.radius.localhost:8787`,
	publicForward: `http://pub--${LABEL}--{forward}.radius.localhost:8787`,
} as const;

/** Forward `forward`'s origin: the owner's, or with `"public"` anyone's. */
export function forwardOrigin(forward: string, which: "owner" | "public" = "owner"): string {
	return (which === "owner" ? FORWARD_ORIGINS.forward : FORWARD_ORIGINS.publicForward).replace("{forward}", forward);
}

/** A connect attempt the relay saw: its URL, the bearer and subprotocols it came with, whether it was refused. */
export type Attempt = {
	readonly url: URL;
	readonly bearer: string;
	readonly protocols: string;
	readonly refused: number | undefined;
	readonly at: number;
};

/** An access report the Pi sent: the server id, the bearer, the body's users and admissions. */
export type AccessReport = {
	readonly server: string;
	readonly bearer: string;
	readonly users: readonly string[];
	readonly admissions: readonly string[];
};

/** A rename the Pi sent (`PUT /v1/servers/<id>/name`): the server id, the bearer, the body's name. */
export type Rename = { readonly server: string; readonly bearer: string; readonly name: string };

/** What a relayed HTTP channel gave back: the response head and body, or the Pi's close with its code. */
export type HttpAnswer =
	| { readonly kind: "response"; readonly status: number; readonly headers: Headers; readonly body: Buffer }
	| { readonly kind: "closed"; readonly code: number | undefined };

/** What a WebSocket channel came to: the Pi's socket for it, paired, or the Pi's refusal with its code. */
export type SocketAnswer =
	| { readonly kind: "paired"; readonly socket: WebSocket }
	| { readonly kind: "refused"; readonly code: number | undefined };

/** How an HTTP channel is opened: its window (the relay grants credit each time the Pi used it up), and more fields. */
export type HttpOptions = {
	readonly window?: number;
	/** Fields of `connection_open` over the owner's. */
	readonly open?: Readonly<Record<string, unknown>>;
	/** Opened by an anonymous joiner: the principal `{ kind: "joining", id }`, the channel's own id (as Radius does). */
	readonly joining?: true;
};

/** A request a case sends through an HTTP channel. */
export type HttpRequestHead = {
	readonly method: string;
	readonly path: string;
	readonly headers?: readonly [string, string][];
	readonly body?: Buffer;
};

/** A channel's listener in the relay: what the Pi sent on it, and the host socket's loss. */
type Listener = { message(message: Sent): void; gone(error: Error): void };

/** What the Pi sent on a channel. */
type Sent =
	| { readonly kind: "data"; readonly type: "binary" | "text" | "end"; readonly payload: Buffer }
	| { readonly kind: "response"; readonly status: number; readonly headers: [string, string][] }
	| { readonly kind: "credit"; readonly bytes: number }
	| { readonly kind: "close"; readonly code: number | undefined };

/** The relay's side: the gateway, its state (change it freely), what it saw, and its moves. */
export class FakeRelay {
	readonly oauth: StandInOAuth;
	readonly attempts: Attempt[] = [];
	/** Whether another host holds the server: a connect without `replace=1` is refused with 409. */
	occupied = false;
	/** While set, a connect of the host is left unanswered until it settles. */
	holding: PromiseWithResolvers<void> | undefined;
	/** Whether to issue tickets when the host asks; off for an older relay. */
	channelTickets = true;
	/** Simulate a ticketed upgrade reaching an older gateway: refuse it with 401, then require a bearer. */
	refuseChannelTickets = false;
	/** The forwards' origin templates its upgrade answer names; `undefined`: none, as an older gateway. */
	origins: { readonly forward: string; readonly publicForward: string } | undefined = FORWARD_ORIGINS;
	/** The Pi's addresses its upgrade answer names; `undefined`: none. */
	addresses: { readonly origin: string; readonly joinUrl: string } | undefined = {
		origin: PUBLIC_ORIGIN,
		joinUrl: JOIN_URL,
	};
	/** The access reports the Pi sent, in order. */
	readonly reports: AccessReport[] = [];
	/** The renames the Pi sent, in order. */
	readonly renames: Rename[] = [];
	/** The status renames are answered with. */
	renameStatus = 204;
	/** The status access reports are answered with. */
	reportStatus = 204;
	/** While set, an access report is answered only once it settles (taken at once otherwise). */
	reportsHeld: Promise<void> | undefined;
	/** For each access report, how many earlier ones were not answered yet when it came. */
	readonly pendingAt: number[] = [];
	#unanswered = 0;
	/**
	 * The next connects' refusal (a status, `Retry-After` for 429, and whether its body stalls: cut short and left
	 * open), until a case clears it.
	 */
	refusing: { readonly status: number; readonly retryAfter?: string; readonly stalls?: boolean } | undefined;
	gateway = "";
	readonly #server: Server;
	readonly #sockets = new WebSocketServer({ noServer: true, handleProtocols: (offered) => [...offered][0] ?? false });
	readonly #listeners = new Map<string, Listener>();
	/** Each WebSocket channel waiting for the Pi's socket, by id. */
	readonly #pending = new Map<string, { ticket: string | undefined; resolve(answer: SocketAnswer): void }>();
	#tickets = false;
	#attempted: (() => void)[] = [];
	#reported: (() => void)[] = [];
	#renamed: (() => void)[] = [];
	#host: WebSocket | undefined;
	#connected = Promise.withResolvers<WebSocket>();
	#hostClosed = Promise.withResolvers<{ code: number }>();
	#pong = Promise.withResolvers<void>();

	constructor() {
		this.oauth = oauthStandIn(() => this.gateway);
		this.#server = createServer((request, response) => {
			let body = "";
			request.on("data", (chunk: Buffer) => {
				body += chunk.toString("utf8");
			});
			request.on("end", () => {
				if (this.oauth.handle(request, body, response)) return;
				const access = /^\/v1\/servers\/([^/]+)\/access$/.exec(request.url ?? "");
				if (access !== null && request.method === "PUT") {
					const { users, admissions } = JSON.parse(body) as Pick<AccessReport, "users" | "admissions">;
					const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
					this.reports.push({ server: decodeURIComponent(access[1]!), bearer, users, admissions });
					this.pendingAt.push(this.#unanswered++);
					for (const resolve of this.#reported.splice(0)) resolve();
					const status = this.reportStatus;
					void (this.reportsHeld ?? Promise.resolve()).then(() => {
						this.#unanswered--;
						response.writeHead(status).end();
					});
					return;
				}
				const rename = /^\/v1\/servers\/([^/]+)\/name$/.exec(request.url ?? "");
				if (rename !== null && request.method === "PUT") {
					const { name } = JSON.parse(body) as Pick<Rename, "name">;
					const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
					this.renames.push({ server: decodeURIComponent(rename[1]!), bearer, name });
					for (const wake of this.#renamed.splice(0)) wake();
					response.writeHead(this.renameStatus).end();
					return;
				}
				// The owner's machines, which the machines' sync lists: none here.
				if (request.url === "/v1/pi/servers?kind=env") {
					response.writeHead(200, { "content-type": "application/json" }).end('{"servers":[]}');
				} else response.writeHead(404).end();
			});
		});
		this.#server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) =>
			this.#upgrade(request, socket, head),
		);
		this.#sockets.on("headers", (headers, request) => {
			if (!(request.url ?? "").includes("/connect")) return;
			if (this.origins !== undefined) {
				headers.push(
					`x-radius-forward-origin: ${this.origins.forward}`,
					`x-radius-public-forward-origin: ${this.origins.publicForward}`,
				);
			}
			if (this.addresses !== undefined) {
				headers.push(`x-radius-origin: ${this.addresses.origin}`, `x-radius-join-url: ${this.addresses.joinUrl}`);
			}
		});
	}

	/** Starts listening on a loopback port; the gateway is its origin. */
	async start(): Promise<void> {
		await new Promise<void>((resolve) => this.#server.listen(0, "127.0.0.1", resolve));
		this.gateway = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
	}

	/** The host socket once the Pi is connected (now or on its next connect). */
	connected(): Promise<WebSocket> {
		return named(this.#connected.promise, "the Pi's connect");
	}

	/** The host socket's close, once it closed (the one connected now, or the next). */
	hostClosed(): Promise<{ code: number }> {
		return named(this.#hostClosed.promise, "the host socket's close");
	}

	/** Access report `index` (counted from the first), once the Pi sent it. */
	async report(index: number): Promise<AccessReport> {
		while (this.reports.length <= index) {
			await named(new Promise<void>((resolve) => this.#reported.push(resolve)), `access report ${index}`);
		}
		return this.reports[index]!;
	}

	/** Rename `index` (counted from the first), once the Pi sent it. */
	async rename(index: number): Promise<Rename> {
		while (this.renames.length <= index) {
			await named(new Promise<void>((resolve) => this.#renamed.push(resolve)), `rename ${index}`);
		}
		return this.renames[index]!;
	}

	/** Connect attempt `index` (counted from the first), once the Pi made it. */
	async attempt(index: number): Promise<Attempt> {
		while (this.attempts.length <= index) {
			await named(new Promise<void>((resolve) => this.#attempted.push(resolve)), `connect attempt ${index}`);
		}
		return this.attempts[index]!;
	}

	/**
	 * Opens an HTTP channel for `request` as the owner (an anonymous joiner with `options.joining`; `options.open` over
	 * either), sends its body within the window as the Pi grants credit, reads the answer and grants credit for each part
	 * read; the most response bytes the Pi had unacknowledged goes to `outstanding`, the channel's id to `id`.
	 */
	async http(
		request: HttpRequestHead,
		options: HttpOptions = {},
	): Promise<HttpAnswer & { readonly outstanding: number; readonly id: string }> {
		const host = await this.connected();
		const id = randomUUID();
		const window = options.window ?? 256 * 1024;
		const chunks: Buffer[] = [];
		let response: { status: number; headers: [string, string][] } | undefined;
		let credit = window;
		let wake = () => {};
		let unacknowledged = 0;
		let outstanding = 0;
		const answer = new Promise<HttpAnswer>((resolve, reject) => {
			this.#listeners.set(id, {
				message: (message) => {
					if (message.kind === "close") resolve({ kind: "closed", code: message.code });
					else if (message.kind === "credit") {
						credit += message.bytes;
						wake();
					} else if (message.kind === "response") response = message;
					else if (message.type !== "end") {
						chunks.push(message.payload);
						unacknowledged += message.payload.byteLength;
						outstanding = Math.max(outstanding, unacknowledged);
						// Credit only once the window is used up: a Pi that sent past it shows as more outstanding.
						if (unacknowledged >= window) {
							host.send(
								JSON.stringify({ version: 2, type: "credit", connection_id: id, bytes: unacknowledged }),
							);
							unacknowledged = 0;
						}
					} else if (response !== undefined) {
						const headers = new Headers(response.headers);
						resolve({ kind: "response", status: response.status, headers, body: Buffer.concat(chunks) });
					}
				},
				gone: reject,
			});
		});
		const head = { method: request.method, path: request.path, headers: request.headers ?? [] };
		const joiner = options.joining === true ? { principal: { kind: "joining", id } } : {};
		host.send(JSON.stringify({ ...opening(id, "http", head), window, ...joiner, ...options.open }));
		const body = request.body ?? Buffer.alloc(0);
		for (let at = 0; at < body.byteLength; ) {
			while (credit === 0) {
				await named(
					new Promise<void>((resolve) => {
						wake = resolve;
					}),
					"the Pi's credit",
				);
			}
			const part = body.subarray(at, at + Math.min(credit, 64 * 1024));
			credit -= part.byteLength;
			at += part.byteLength;
			host.send(frame(id, 1, part));
		}
		host.send(frame(id, 3, Buffer.alloc(0)));
		try {
			return { ...(await named(answer, `the answer to ${request.method} ${request.path}`)), outstanding, id };
		} finally {
			this.#listeners.delete(id);
		}
	}

	/**
	 * Opens a WebSocket channel to `path` (as the owner, `open` over that): the Pi's socket for it once it paired it,
	 * or its refusal.
	 */
	async socket(
		path: string,
		headers: readonly [string, string][],
		open: Readonly<Record<string, unknown>> = {},
	): Promise<SocketAnswer> {
		const host = await this.connected();
		const id = randomUUID();
		const ticket = this.#tickets ? randomUUID() : undefined;
		const answer = new Promise<SocketAnswer>((resolve, reject) => {
			this.#pending.set(id, { ticket, resolve });
			this.#listeners.set(id, {
				message: (message) => {
					if (message.kind === "close") resolve({ kind: "refused", code: message.code });
				},
				gone: reject,
			});
		});
		const message = opening(id, "ws", { method: "GET", path, headers });
		host.send(JSON.stringify({ ...message, channel_ticket: ticket, ...open }));
		try {
			return await named(answer, `the channel to ${path}`);
		} finally {
			this.#pending.delete(id);
			this.#listeners.delete(id);
		}
	}

	/** Sends the relay's ping on the host socket and waits for the Pi's pong. */
	async ping(): Promise<void> {
		this.#pong = Promise.withResolvers();
		(await this.connected()).send(JSON.stringify({ version: 2, type: "ping" }));
		await named(this.#pong.promise, "the pong");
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

	/** Closes the server, its connections cut. */
	async close(): Promise<void> {
		for (const client of this.#sockets.clients) client.terminate();
		this.#sockets.close();
		this.#server.closeAllConnections();
		await new Promise((resolve) => this.#server.close(resolve));
	}

	/** A WebSocket upgrade: the Pi's socket for a channel, or a connect of the host (refused as `#refusal` says). */
	async #upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
		const url = new URL(request.url ?? "/", "http://relay");
		const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
		const protocols = request.headers["sec-websocket-protocol"] ?? "";
		const channel = /^\/v1\/servers\/[0-9a-f-]{36}\/channels\/([0-9a-f-]{36})$/.exec(url.pathname);
		if (channel !== null) {
			this.#channel(channel[1]!, protocols, request, socket, head);
			return;
		}
		await this.holding?.promise;
		const refusal = this.#refusal(url, bearer, protocols);
		if (refusal === undefined) {
			this.#sockets.handleUpgrade(request, socket, head, (ws) => {
				this.occupied = false;
				this.#record({ url, bearer, protocols, refused: undefined, at: Date.now() });
				this.#tickets = this.channelTickets && url.searchParams.get("channel_tickets") === "1";
				this.#accepted(ws);
			});
			return;
		}
		if (refusal.attempt) this.#record({ url, bearer, protocols, refused: refusal.status, at: Date.now() });
		const extra = refusal.retryAfter === undefined ? "" : `retry-after: ${refusal.retryAfter}\r\n`;
		if (refusal.stalls) {
			// Left open until the Pi gives up on it.
			socket.once("end", () => socket.destroy());
			socket.write(`HTTP/1.1 ${refusal.status} Refused\r\n${extra}content-length: 9\r\n\r\nab`);
		} else socket.end(`HTTP/1.1 ${refusal.status} Refused\r\n${extra}\r\n`);
	}

	/**
	 * Why a host connect is refused (`attempt`: it counts as a connect attempt): a bearer Radius doesn't take, another
	 * path, no v6 offered; a refusal the case set; another host holding the server without `replace=1`.
	 */
	#refusal(
		url: URL,
		bearer: string,
		protocols: string,
	):
		| { readonly status: number; readonly retryAfter?: string; readonly stalls?: boolean; readonly attempt: boolean }
		| undefined {
		if (!this.oauth.valid.has(bearer)) return { status: 401, attempt: false };
		if (!/^\/v1\/servers\/[0-9a-f-]{36}\/connect$/.test(url.pathname)) return { status: 404, attempt: false };
		if (!protocols.split(",").some((offered) => offered.trim() === "pi-server.host.v6")) {
			return { status: 400, attempt: false };
		}
		if (this.refusing !== undefined) return { ...this.refusing, attempt: true };
		if (this.occupied && url.searchParams.get("replace") !== "1") return { status: 409, attempt: true };
		return undefined;
	}

	#record(attempt: Attempt): void {
		this.attempts.push(attempt);
		for (const wake of this.#attempted.splice(0)) wake();
	}

	/** The Pi's socket for WebSocket channel `id`: paired with the case's channel when it waits for one. */
	#channel(id: string, protocols: string, request: IncomingMessage, socket: Duplex, head: Buffer): void {
		const waiting = this.#pending.get(id);
		if (waiting === undefined || protocols !== "pi-server.channel.v1") {
			socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
			return;
		}
		const { authorization, "x-radius-channel-ticket": ticket } = request.headers;
		const authorized =
			waiting.ticket === undefined
				? ticket === undefined &&
					authorization?.startsWith("Bearer ") &&
					this.oauth.valid.has(authorization.slice(7))
				: authorization === undefined && ticket === waiting.ticket;
		if (!authorized || (waiting.ticket !== undefined && this.refuseChannelTickets)) {
			if (authorized) waiting.ticket = undefined;
			socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
			return;
		}
		this.#pending.delete(id);
		this.#sockets.handleUpgrade(request, socket, head, (ws) => waiting.resolve({ kind: "paired", socket: ws }));
	}

	#accepted(ws: WebSocket): void {
		this.#host = ws;
		this.#connected.resolve(ws);
		ws.on("close", (code) => this.#lost(ws, code));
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
				bytes?: number;
				status?: number;
				headers?: [string, string][];
			};
			if (message.type === "pong") this.#pong.resolve();
			if (message.type === "ping") ws.send(JSON.stringify({ version: 2, type: "pong" }));
			const listener = this.#listeners.get(message.connection_id ?? "");
			if (message.type === "connection_close") listener?.message({ kind: "close", code: message.code });
			if (message.type === "credit") listener?.message({ kind: "credit", bytes: message.bytes ?? 0 });
			if (message.type === "response") {
				listener?.message({ kind: "response", status: message.status ?? 0, headers: message.headers ?? [] });
			}
		});
	}

	/** The host socket `ws` closed with `code`: every channel's pending reply fails, and the next connect is waited for. */
	#lost(ws: WebSocket, code: number): void {
		if (this.#host !== ws) return;
		this.#host = undefined;
		this.#connected = Promise.withResolvers();
		this.#hostClosed.resolve({ code });
		this.#hostClosed = Promise.withResolvers();
		const listeners = [...this.#listeners.values()];
		this.#listeners.clear();
		for (const listener of listeners) listener.gone(new Error("the host socket closed"));
	}
}

/** Starts a fake relay. */
export async function startRelay(): Promise<FakeRelay> {
	const relay = new FakeRelay();
	await relay.start();
	return relay;
}

/** A `connection_open` of channel `id` as the owner, at the public origin, for `request`. */
function opening(id: string, kind: string, request: object): Record<string, unknown> {
	return {
		version: 2,
		type: "connection_open",
		connection_id: id,
		kind,
		principal: OWNER,
		public_origin: PUBLIC_ORIGIN,
		request,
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

/** `promise`, a wait named `what` (`within`): no deadline of its own; a case that timed out ends it, rejecting. */
export function named<T>(promise: Promise<T>, what: string): Promise<T> {
	const signal = within(what, context).abortSignal!;
	const ended = new Promise<never>((_, reject) =>
		signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
	);
	return Promise.race([promise, ended]);
}
