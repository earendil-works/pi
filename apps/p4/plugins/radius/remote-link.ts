// The host link: this Pi as a server at Radius's relay (relay protocol v5, `remote-protocol.ts`), one outbound
// WebSocket at a time to `wss://<gateway>/v1/servers/<server id>/connect` with the owner's bearer (fresh at each
// connect), its name and `bridge=pi-host`, kept up until its context aborts (the switch turned off, a sign-out, a
// sign-in to another account). Each loss closes its channels and is retried after 1 s, doubling to 30 s (reset once a
// connect held); a refused handshake says why from its status (401 the sign-in, 403 the account lacks Radius's
// `pi_shell`, 409 another host holds the server, 429 too many connects: retried after its `Retry-After`). It connects
// replacing a host left behind (`replace=1`: the relay keeps a lost host until its own heartbeat expires, and refuses
// another meanwhile), except after another host with this server id replaced it (1012 "Server host replaced"): then it
// connects without, refused with 409 while that one is there, and replaces again only once it held the server itself,
// so two Pis of one registration never take it from each other in turn, and the one started last keeps it. The link
// keeps its own heartbeat on the wall clock (a machine that slept finds its socket stale at once): a ping after 20 s
// without a message from the relay, the socket given up after 60 s. Channels: the owner's to p4's own page, an HTTP
// one on the host socket (`remote-http.ts`), a WebSocket one on a socket of its own (`remote-socket.ts`), both to p4 on
// loopback marked as relayed (`remote-mark.ts`); every other is refused with 1008 (the browser sees 403): anyone else
// (a member, a guest), a forward or a stream, and a Pi client's channel (no request).

import { setTimeout as sleep } from "node:timers/promises";
import { type Context, type Problem, reportError } from "@earendil-works/p4/v1";
import { WebSocket } from "@earendil-works/p4/v1/server";
import type { RadiusAccessValue } from "./contract.server.ts";
import type { RemoteLink } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Principal, principalOf } from "./oauth.ts";
import { problemOf, redacted } from "./problems.ts";
import type { Channel, ChannelSink } from "./remote-channel.ts";
import { httpChannel } from "./remote-http.ts";
import type { RemoteMark } from "./remote-mark.ts";
import {
	type ChannelOpen,
	controlText,
	decodeFrame,
	encodeFrame,
	type FrameType,
	HOST_SUBPROTOCOL,
	type HostMessage,
	parseRelayMessage,
	type RelayMessage,
	type RelayPrincipal,
} from "./remote-protocol.ts";
import { MESSAGE_MAX_BYTES, socketChannel } from "./remote-socket.ts";

/** What the link works with besides its context. */
export type LinkParts = {
	/** The owner's Radius sign-in it connects with. */
	readonly access: RadiusAccessValue;
	readonly mark: RemoteMark;
	/** The Radius shell that may frame the page (`undefined`: none). */
	readonly shell: string | undefined;
	/** The Pi's name at Radius. */
	readonly name: string;
	/** p4's port once it listens. */
	port(): number | undefined;
	/** The server id this Pi is registered as for `owner` at the access's gateway. */
	serverOf(owner: Principal, context: Context): Promise<string>;
	/** Shows how the link stands. */
	show(link: RemoteLink): void;
};

const RETRY_MIN_MS = 1_000;

const RETRY_MAX_MS = 30_000;

const CONNECTING: RemoteLink = { status: "connecting" };

/** Keeps the host link up until `context` aborts (see the file's head); resolves then. */
export async function keepLink(parts: LinkParts, context: Context): Promise<void> {
	const signal = context.abortSignal ?? NEVER;
	let backoff = RETRY_MIN_MS;
	let claim: Claim = "replace";
	// Whom the access is: the same for the sign-in's life, asked once it connected.
	let owner: Principal | undefined;
	const ownerOf = async (bearer: string) => {
		owner ??= await principalOf(parts.access.gateway, bearer, signal);
		return owner;
	};
	parts.show(CONNECTING);
	for (;;) {
		const ended: Ended = await connectOnce(parts, claim, ownerOf, context).catch(
			(error: unknown): Ended => ({ kind: "failed", problem: problemOf(error, FAILED), waitMs: 0 }),
		);
		if (signal.aborted) return;
		if (ended.kind !== "failed") {
			backoff = RETRY_MIN_MS;
			// Once it held the server, a host left behind is its own; replaced, the server is the other's until it leaves.
			claim = ended.kind === "replaced" ? "wait" : "replace";
		}
		parts.show({ status: "retrying", problem: ended.problem });
		const waitMs = ended.kind === "failed" ? Math.max(backoff, ended.waitMs) : backoff;
		await sleep(waitMs, undefined, { signal }).catch(() => {});
		if (signal.aborted) return;
		backoff = Math.min(backoff * 2, RETRY_MAX_MS);
	}
}

/** A signal that never aborts. */
const NEVER = new AbortController().signal;

/** What a failure that is no problem of the plugin's says. */
const FAILED = messages.message("remoteFailed");

/** How a connect claims the server: replacing a connected host (`replace=1`), or waiting while another is there. */
type Claim = "replace" | "wait";

/**
 * How one connection ended: it never opened (how long Radius asked to wait first), it closed after it opened, or
 * another host replaced it; and why.
 */
type Ended =
	| { readonly kind: "failed"; readonly problem: Problem; readonly waitMs: number }
	| { readonly kind: "closed"; readonly problem: Problem }
	| { readonly kind: "replaced"; readonly problem: Problem };

/** How long the relay's handshake may take. */
const HANDSHAKE_MS = 30_000;

/** A data frame's envelope, which the relay's limit on a message leaves room for. */
const FRAME_HEADER_BYTES = 18;

/** One connection: a fresh bearer, whom it is, the server id, then the host socket until it closes. */
async function connectOnce(
	parts: LinkParts,
	claim: Claim,
	ownerOf: (bearer: string) => Promise<Principal>,
	context: Context,
): Promise<Ended> {
	const bearer = await parts.access.token(context);
	const owner = await ownerOf(bearer);
	const server = await parts.serverOf(owner, context);
	context.abortSignal?.throwIfAborted();
	const url = relayUrl(parts.access.gateway, `/v1/servers/${server}/connect`);
	if (parts.name !== "") url.searchParams.set("name", parts.name);
	url.searchParams.set("bridge", "pi-host");
	if (claim === "replace") url.searchParams.set("replace", "1");
	const socket = new WebSocket(url, HOST_SUBPROTOCOL, {
		headers: { authorization: `Bearer ${bearer}` },
		handshakeTimeout: HANDSHAKE_MS,
		maxPayload: MESSAGE_MAX_BYTES + FRAME_HEADER_BYTES,
		perMessageDeflate: false,
		followRedirects: false,
	});
	return new HostLink(socket, { owner, server, bearer }, parts, context).closed;
}

/** `path` at the relay of `gateway`, as a WebSocket URL. */
function relayUrl(gateway: string, path: string): URL {
	const url = new URL(path, gateway);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	return url;
}

/** Who one host socket is: the owner's principal, the server id, the bearer it connected with. */
type Connected = { readonly owner: Principal; readonly server: string; readonly bearer: string };

/** How often the heartbeat looks at the clock. */
const BEAT_MS = 5_000;

/** The relay's close of a host socket another host replaced (relay protocol, "Host replacement"). */
const REPLACED = { code: 1012, reason: "Server host replaced" } as const;

/** One host socket: its handshake and heartbeat, the relay's messages in, its channels' frames and messages out. */
class HostLink implements ChannelSink {
	/** How the socket ended, once it closed. */
	readonly closed: Promise<Ended>;
	readonly #socket: WebSocket;
	readonly #connected: Connected;
	readonly #parts: LinkParts;
	readonly #context: Context;
	readonly #channels = new Map<string, Channel>();
	#heard = Date.now();
	#pinged = 0;
	/** Why it ends, when known before the close: a refusal, a failure, a heartbeat lost. */
	#why: Problem | undefined;
	#waitMs = 0;
	#opened = false;

	constructor(socket: WebSocket, connected: Connected, parts: LinkParts, context: Context) {
		this.#socket = socket;
		this.#connected = connected;
		this.#parts = parts;
		this.#context = context;
		const ended = Promise.withResolvers<Ended>();
		this.closed = ended.promise;
		let beat: NodeJS.Timeout | undefined;
		// Ended by its owner: its channels close, the socket closes behind it (its close handshake may take a while), and
		// the link is over at once.
		const stop = () => {
			this.#closeAll();
			if (socket.readyState === WebSocket.OPEN) socket.close(1000);
			else socket.terminate();
			ended.resolve({ kind: "closed", problem: lost("ended") });
		};
		context.abortSignal?.addEventListener("abort", stop, { once: true });
		socket.on("open", () => {
			this.#opened = true;
			this.#heard = Date.now();
			beat = setInterval(() => this.#beat(), BEAT_MS);
			parts.show({ status: "connected", url: this.#shellUrl() });
		});
		// With this listener `ws` leaves a refused handshake open: its status says why, its body goes to the log.
		socket.on("unexpected-response", (_request, response) => {
			const status = response.statusCode ?? 0;
			const retryAfter = response.headers["retry-after"];
			let body = "";
			response.on("data", (chunk: Buffer) => {
				if (body.length < 500) body += chunk.toString("utf8");
			});
			response.on("end", () => {
				console.warn(`radius: Radius refused this Pi's link (${status}): ${redacted(body, connected.bearer)}`);
				this.#why = refusal(status);
				if (status === 429) this.#waitMs = retryAfterMs(retryAfter);
				socket.terminate();
			});
		});
		socket.on("error", (error: NodeJS.ErrnoException) => {
			this.#why ??= { message: messages.message("unreachable"), details: error.code ?? error.message };
		});
		socket.on("message", (data: Buffer, binary: boolean) => {
			this.#heard = Date.now();
			if (binary) this.#frame(data);
			else this.#received(data.toString("utf8"));
		});
		socket.on("close", (code, reason) => {
			clearInterval(beat);
			context.abortSignal?.removeEventListener("abort", stop);
			this.#closeAll();
			const said = reason.toString("utf8");
			if (!this.#opened) {
				const problem = this.#why ?? lost(`the connection closed before it opened (${code})`);
				ended.resolve({ kind: "failed", problem, waitMs: this.#waitMs });
			} else if (code === REPLACED.code && said === REPLACED.reason) {
				ended.resolve({ kind: "replaced", problem: { message: messages.message("remoteTaken"), details: said } });
			} else {
				ended.resolve({ kind: "closed", problem: this.#why ?? lost(`closed (${code}${said ? ` ${said}` : ""})`) });
			}
		});
	}

	data(channel: string, type: FrameType, payload: Uint8Array): void {
		if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(encodeFrame(channel, type, payload));
	}

	control(message: HostMessage): boolean {
		const text = controlText(message);
		if (text === undefined) return false;
		if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(text);
		return true;
	}

	ended(channel: string): void {
		this.#channels.delete(channel);
	}

	/** Pings after 20 s without a message from the relay; gives the socket up after 60 s. */
	#beat(): void {
		const now = Date.now();
		// A clock stepped back (NTP, by hand) would otherwise stop the heartbeat until it caught up.
		if (now < this.#heard) this.#heard = now;
		if (now < this.#pinged) this.#pinged = now;
		switch (heartbeat(now, this.#heard, this.#pinged)) {
			case "lost":
				this.#why = lost(`no message from Radius for ${Math.round((now - this.#heard) / 1000)} s`);
				this.#socket.terminate();
				return;
			case "ping":
				this.#pinged = now;
				this.control({ version: 2, type: "ping" });
				return;
			case "wait":
				return;
		}
	}

	/** A data frame of the relay: to its channel. */
	#frame(data: Buffer): void {
		const frame = decodeFrame(data);
		if (frame !== undefined) this.#channels.get(frame.channel)?.data(frame.type, frame.payload);
	}

	/** A control message of the relay. */
	#received(text: string): void {
		const parsed = parseRelayMessage(text);
		if (parsed.kind === "invalid") {
			reportError("radius: a relay message ignored", new Error(parsed.reason), this.#context);
			return;
		}
		this.#control(parsed.message);
	}

	#control(message: RelayMessage): void {
		switch (message.type) {
			case "ping":
				this.control({ version: 2, type: "pong" });
				return;
			case "pong":
				return;
			case "credit":
				this.#channels.get(message.connection_id)?.credit(message.bytes);
				return;
			case "connection_close":
				this.#channels.get(message.connection_id)?.close();
				return;
			case "connection_open":
				this.#open(message);
				return;
		}
	}

	/** Opens the owner's channel to p4's own page; refuses every other with 1008, one p4 can't take now with 1011. */
	#open(message: ChannelOpen): void {
		const id = message.connection_id;
		const { request: head, public_origin: origin } = message;
		if (
			this.#channels.has(id) ||
			message.kind === "stream" ||
			message.forward !== undefined ||
			head === undefined ||
			origin === undefined ||
			!isOrigin(origin) ||
			!this.#isOwner(message.principal)
		) {
			this.#refuse(id, 1008);
			return;
		}
		const port = this.#parts.port();
		if (port === undefined) {
			this.#refuse(id, 1011);
			return;
		}
		const { owner, server } = this.#connected;
		const marks = { publicOrigin: origin, principal: owner.principal, organization: owner.organization };
		const headers = this.#parts.mark.headers(head, marks, `127.0.0.1:${port}`, this.#parts.shell);
		const access = this.#parts.access;
		try {
			const channel =
				message.kind === "http"
					? httpChannel({ id, head, headers, port, window: message.window ?? WINDOW_BYTES }, this)
					: socketChannel(
							{
								id,
								head,
								headers,
								port,
								url: relayUrl(access.gateway, `/v1/servers/${server}/channels/${id}`),
								bearer: (context) => access.token(context),
							},
							this,
							this.#context,
						);
			this.#channels.set(id, channel);
		} catch {
			// The browser's subprotocols may be no tokens: the loopback WebSocket refuses them at once.
			this.#refuse(id, 1011);
		}
	}

	#refuse(id: string, code: number): void {
		this.control({ version: 2, type: "connection_close", connection_id: id, code });
	}

	/** Whether `principal` is the owner: by principal id and organization (a relay names every principal's kind). */
	#isOwner(principal: RelayPrincipal | undefined): boolean {
		const { owner } = this.#connected;
		return (
			principal !== undefined &&
			principal.kind !== "guest" &&
			principal.id === owner.principal &&
			principal.organization_id === owner.organization
		);
	}

	/** Closes every channel: the host socket is gone. */
	#closeAll(): void {
		for (const channel of [...this.#channels.values()]) channel.close();
		this.#channels.clear();
	}

	/** The Pi's page in the Radius shell (the shell resolves an organization's id as its slug), `null` without one. */
	#shellUrl(): string | null {
		const shell = this.#parts.shell;
		const { owner, server } = this.#connected;
		return shell === undefined ? null : `${shell}/pi/${encodeURIComponent(owner.organization)}/${server}`;
	}
}

/** The relay's window of an HTTP channel when its `connection_open` names none: Radius's default. */
const WINDOW_BYTES = 256 * 1024;

/** Silence from the relay after which the link pings it; the relay pings a quiet host itself only after 30 s. */
const IDLE_MS = 20_000;

/** Silence from the relay after which the socket counts as lost. */
const LOST_MS = 60_000;

/**
 * What the heartbeat does at `now`, the relay last heard at `heard` and pinged at `pinged` (wall-clock milliseconds):
 * give the socket up after `LOST_MS` of silence, ping after `IDLE_MS` of silence and of pings, else wait.
 */
export function heartbeat(now: number, heard: number, pinged: number): "wait" | "ping" | "lost" {
	if (now - heard >= LOST_MS) return "lost";
	if (now - Math.max(heard, pinged) >= IDLE_MS) return "ping";
	return "wait";
}

/** A link that closed after it opened, with `details`. */
function lost(details: string): Problem {
	return { message: messages.message("remoteLost"), details };
}

/** A refused handshake's problem, from its status alone. */
function refusal(status: number): Problem {
	const details = `Radius answered ${status}`;
	if (status === 401) return { message: messages.message("signInRefused"), details };
	if (status === 403) return { message: messages.message("remoteNotEnabled"), details };
	if (status === 409) return { message: messages.message("remoteTaken"), details };
	if (status === 429) return { message: messages.message("remoteRateLimited"), details };
	return { message: FAILED, details };
}

/** How long a 429 asks to wait: its `Retry-After` in seconds (a wire value, checked), else a minute, Radius's window. */
function retryAfterMs(header: string | undefined): number {
	const seconds = header === undefined ? Number.NaN : Number(header);
	return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds, 3600) * 1000 : 60_000;
}

/** Whether `text` is exactly an origin, as Chord requires of a relay's origins. */
function isOrigin(text: string): boolean {
	return URL.canParse(text) && new URL(text).origin === text;
}
