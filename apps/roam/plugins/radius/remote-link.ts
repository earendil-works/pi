// The host link: this Pi as a server at Radius's relay (relay protocol v6), one outbound WebSocket at a time.
// The owner's bearer is fresh at each connect.
//
// It connects with `replace=1`: the relay keeps a lost host until its own heartbeat expires, and refuses another
// meanwhile. After another host with this server id replaced it (1012) it connects without, and replaces again only
// once it held the server itself, so two Pis of one registration never take it from each other in turn, and the one
// started last keeps it.
//
// It backs off from 1 to 30 s, and to 5 min while another host holds the server (`Backoff`): a copied installation may
// wait for good.
//
// Its heartbeat runs on the wall clock, so a machine that slept finds its socket stale at once.
//
// Channels: the owner's, a Radius user's and an admission's to Pi Roam's own page, an anonymous joiner's and a joining
// Radius user's (a join grant) only under the join prefix, each marked as relayed with its principal (`remote-mark.ts`;
// Pi Roam decides what each may reach); Pi Roam's answer to a joiner's channel admits its admission (`x-radius-admit`,
// `remote-http.ts`) once Pi Roam signed it in; one naming a forward of this device to that forward's program,
// a visitor's ended once the forward is closed or private; every other is refused with 1008 (the browser sees 403). `channel_tickets=1` asks for a single-use ticket on each WebSocket channel, so
// pairing it need not authenticate the owner again. `join_prefix` names the base's invite address, where Radius sends
// a link's visitor with the link's token after it. The upgrade's answer names the Pi's addresses at Radius
// (`relay-origins.ts`), kept by the remote object across reconnects.

import { setTimeout as sleep } from "node:timers/promises";
import {
	type Context,
	INVITE_PATH,
	type Problem,
	reportError,
	type Watchable,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { WebSocket } from "@earendil-works/pi-roam/v1/server";
import type { RadiusAccessValue } from "./contract.server.ts";
import type { RemoteStatus } from "./contract.ts";
import type { StoredForward } from "./device-forwards.ts";
import { shellPageOf } from "./gateway.ts";
import type { Principal } from "./identity.ts";
import { messages } from "./messages.ts";
import { problemOf, redacted } from "./problems.ts";
import { connectTo, RelayDial } from "./relay-dial.ts";
import { addressesOf, originsOf, type RadiusAddresses, type RemoteOrigins } from "./relay-origins.ts";
import type { Channel, ChannelSink } from "./remote-channel.ts";
import { type ForwardCaller, forwardRoute, type LinkForward } from "./remote-forward.ts";
import { httpChannel, type ResponsePass, textAnswer } from "./remote-http.ts";
import type { Admitted } from "./remote-identities.ts";
import type { MarkedPrincipal, RemoteMark } from "./remote-mark.ts";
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
	type RequestHead,
} from "./remote-protocol.ts";
import { MESSAGE_MAX_BYTES, type SocketOpen, socketChannel } from "./remote-socket.ts";

/** What the link works with besides its context. */
export type LinkParts = {
	/** The owner's sign-in to Radius it connects with. */
	readonly access: RadiusAccessValue;
	readonly mark: RemoteMark;
	/** The Radius shell that may frame the page (`undefined`: none). */
	readonly shell: string | undefined;
	/** The Pi's name at Radius now, read at each connect (`""`: none, Radius keeps the one it has). */
	name(): string;
	/** Pi Roam's port once it listens. */
	port(): number | undefined;
	/** The server id this Pi is registered as for `owner` at the access's gateway. */
	serverOf(owner: Principal, context: Context): Promise<string>;
	/** Shows how remote access stands. */
	show(status: RemoteStatus): void;
	/** This device's forwards, live. */
	readonly forwards: Watchable<readonly StoredForward[]>;
	/** Takes the forwards' origins the relay named at a connect. */
	origins(origins: RemoteOrigins): void;
	/** Takes the Pi's addresses at Radius the relay named at a connect (none named: none taken). */
	addresses(addresses: RadiusAddresses): void;
	/** Told at each connect, once the host socket is open, with the server id it connected as and the name it carried. */
	connected(server: string, name: string): void;
	/** The admissions Pi Roam signed in, which its answer to a joining channel of that id takes. */
	readonly admitted: Admitted;
};

const RETRY_MIN_MS = 1_000;

const RETRY_MAX_MS = 30_000;

/** The longest wait while another host holds the server. */
const OCCUPIED_MAX_MS = 5 * 60_000;

/** A connection that lasted this long starts the backoff over; a shorter one goes on with it. */
const STABLE_MS = 60_000;

/**
 * How long the link waits before each connect: from `RETRY_MIN_MS`, doubling to the limit of how the last one ended,
 * at least what Radius asked for, and up to a quarter longer at random (`random`, in 0..1), so Pis cut off together do
 * not return together.
 */
export class Backoff {
	#next = RETRY_MIN_MS;

	after(ended: Ended, random: number): number {
		let longest = RETRY_MAX_MS;
		let least = 0;
		switch (ended.kind) {
			case "failed":
				least = ended.waitMs;
				break;
			case "occupied":
				longest = OCCUPIED_MAX_MS;
				least = ended.waitMs;
				break;
			case "closed":
			case "replaced":
				if (ended.lastedMs >= STABLE_MS) this.#next = RETRY_MIN_MS;
				break;
		}
		const wait = Math.max(Math.min(this.#next, longest), least);
		this.#next = Math.min(this.#next * 2, longest);
		return wait * (1 + random / 4);
	}
}

const CONNECTING: RemoteStatus = { status: "connecting" };

/** Keeps the host link up until `context` aborts (see the file's head); resolves then. */
export async function keepLink(parts: LinkParts, context: Context): Promise<void> {
	const signal = context.abortSignal ?? NEVER;
	const backoff = new Backoff();
	let claim: Claim = "replace";
	// Whom the access is: the principal its sign-in verified, pinned for the sign-in's life (every bearer it answers
	// is that principal's).
	const owner: Principal = { principal: parts.access.principal, organization: parts.access.organization };
	parts.show(CONNECTING);
	for (;;) {
		const ended: Ended = await connectOnce(parts, claim, owner, context).catch(
			(error: unknown): Ended => ({ kind: "failed", problem: problemOf(error, FAILED), waitMs: 0 }),
		);
		if (signal.aborted) return;
		// Once it held the server, a host left behind is its own; replaced, the server is the other's until it leaves.
		if (ended.kind === "closed") claim = "replace";
		else if (ended.kind === "replaced") claim = "wait";
		parts.show({ status: "offline", problem: ended.problem });
		await sleep(backoff.after(ended, Math.random()), undefined, { signal }).catch(() => {});
		if (signal.aborted) return;
	}
}

/** A signal that never aborts. */
const NEVER = new AbortController().signal;

/** What a failure that is no problem of the plugin's says. */
const FAILED = messages.message("remoteFailed");

/** How a connect claims the server: replacing a connected host (`replace=1`), or waiting while another is there. */
type Claim = "replace" | "wait";

/**
 * How one connection ended: it never opened, for a failure or because another host holds the server (how long Radius
 * asked to wait first), it closed after it opened, or another host replaced it (how long it was open); and why.
 */
export type Ended =
	| { readonly kind: "failed"; readonly problem: Problem; readonly waitMs: number }
	| { readonly kind: "occupied"; readonly problem: Problem; readonly waitMs: number }
	| { readonly kind: "closed"; readonly problem: Problem; readonly lastedMs: number }
	| { readonly kind: "replaced"; readonly problem: Problem; readonly lastedMs: number };

/** How long the relay's handshake may take. */
const HANDSHAKE_MS = 30_000;

/** How long a refusal's body may take after its head. */
const BODY_MS = 5_000;

/** A data frame's envelope, which the relay's limit on a message leaves room for. */
const FRAME_HEADER_BYTES = 18;

/** One connection as `owner`: a fresh bearer, the server id, then the host socket until it closes. */
async function connectOnce(parts: LinkParts, claim: Claim, owner: Principal, context: Context): Promise<Ended> {
	const bearer = await parts.access.token(context);
	const server = await parts.serverOf(owner, context);
	context.abortSignal?.throwIfAborted();
	const url = relayUrl(parts.access.gateway, `/v1/servers/${server}/connect`);
	const name = parts.name();
	if (name !== "") url.searchParams.set("name", name);
	url.searchParams.set("bridge", "pi-host");
	url.searchParams.set("channel_tickets", "1");
	url.searchParams.set("join_prefix", INVITE_PATH);
	if (claim === "replace") url.searchParams.set("replace", "1");
	const socket = new WebSocket(url, HOST_SUBPROTOCOL, {
		headers: { authorization: `Bearer ${bearer}` },
		handshakeTimeout: HANDSHAKE_MS,
		maxPayload: MESSAGE_MAX_BYTES + FRAME_HEADER_BYTES,
		perMessageDeflate: false,
		followRedirects: false,
	});
	return new HostLink(socket, { owner, server, bearer, name }, parts, context).closed;
}

/** `path` at the relay of `gateway`, as a WebSocket URL. */
function relayUrl(gateway: string, path: string): URL {
	const url = new URL(path, gateway);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	return url;
}

/** Who one host socket is: the owner's principal, the server id, the bearer and the name it connected with. */
type Connected = { readonly owner: Principal; readonly server: string; readonly bearer: string; readonly name: string };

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
	/** The open channels naming a forward: which, and whether a visitor's (counted in `#visitors`). */
	readonly #forwarded = new Map<string, Forwarded>();
	readonly #visitors = { http: 0, ws: 0 };
	/** The forwards by id, made from `#seen` (the forwards' last value) when it changes. */
	#byId: ReadonlyMap<string, LinkForward> = new Map();
	#seen: readonly StoredForward[] | undefined;
	/** Ends what the socket follows (the forwards) once it closed. */
	readonly #followed = new AbortController();
	/** The connection dialed ahead for the next WebSocket channel's socket, while the host socket is open. */
	#dial: RelayDial | undefined;
	#heard = Date.now();
	#pinged = 0;
	/** Why it ends, when known before the close: a failure, a heartbeat lost. */
	#why: Problem | undefined;
	/** How the handshake ended when Radius refused it. */
	#refused: Ended | undefined;
	/** When it opened (`performance.now()`), `undefined` before. */
	#opened: number | undefined;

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
			this.#dial?.close();
			if (socket.readyState === WebSocket.OPEN) socket.close(1000);
			else socket.terminate();
			ended.resolve({ kind: "closed", problem: lost("ended"), lastedMs: 0 });
		};
		void this.#followForwards();
		context.abortSignal?.addEventListener("abort", stop, { once: true });
		socket.on("upgrade", (response) => {
			parts.origins(originsOf(response.headers));
			const addresses = addressesOf(response.headers);
			if (addresses !== null) parts.addresses(addresses);
		});
		socket.on("open", () => {
			this.#opened = performance.now();
			this.#dial = new RelayDial(relayUrl(parts.access.gateway, "/"));
			this.#heard = Date.now();
			beat = setInterval(() => this.#beat(), BEAT_MS);
			parts.show({ status: "online", url: this.#shellUrl() });
			parts.connected(connected.server, connected.name);
		});
		// With this listener `ws` leaves a refused handshake open: its status says why, its body goes to the log. The
		// handshake's timeout is over by then, so a body cut short or never ended gets BODY_MS.
		socket.on("unexpected-response", (_request, response) => {
			const status = response.statusCode ?? 0;
			const problem = refusal(status);
			const waitMs = retryAfterMs(status, response.headers["retry-after"]);
			// Radius answers 409 to a connect without replace=1 while another host holds the server.
			this.#refused = status === 409 ? { kind: "occupied", problem, waitMs } : { kind: "failed", problem, waitMs };
			let body = "";
			let finished = false;
			const finish = () => {
				if (finished) return;
				finished = true;
				clearTimeout(cut);
				console.warn(`radius: Radius refused this Pi's link (${status}): ${redacted(body, connected.bearer)}`);
				socket.terminate();
			};
			const cut = setTimeout(finish, BODY_MS);
			response.on("data", (chunk: Buffer) => {
				if (body.length < 500) body += chunk.toString("utf8");
			});
			response.on("end", finish);
			response.on("close", finish);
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
			this.#dial?.close();
			this.#followed.abort();
			context.abortSignal?.removeEventListener("abort", stop);
			this.#closeAll();
			const said = reason.toString("utf8");
			if (this.#opened === undefined) {
				const problem = this.#why ?? lost(`the connection closed before it opened (${code})`);
				ended.resolve(this.#refused ?? { kind: "failed", problem, waitMs: 0 });
				return;
			}
			const lastedMs = performance.now() - this.#opened;
			if (code === REPLACED.code && said === REPLACED.reason) {
				const problem = { message: messages.message("remoteTaken"), details: said };
				ended.resolve({ kind: "replaced", problem, lastedMs });
			} else {
				const problem = this.#why ?? lost(`closed (${code}${said ? ` ${said}` : ""})`);
				ended.resolve({ kind: "closed", problem, lastedMs });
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
		const forwarded = this.#forwarded.get(channel);
		if (forwarded === undefined) return;
		this.#forwarded.delete(channel);
		if (forwarded.visitor) this.#visitors[forwarded.kind]--;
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

	/**
	 * Opens the owner's or a Radius user's channel to Pi Roam's own page, or a forward's (`#openForward`); refuses every
	 * other with 1008, one Pi Roam can't take now with 1011.
	 */
	#open(message: ChannelOpen): void {
		const id = message.connection_id;
		const { request: head, public_origin: origin, kind, channel_ticket: ticket } = message;
		if (
			this.#channels.has(id) ||
			kind === "stream" ||
			head === undefined ||
			origin === undefined ||
			!isOrigin(origin)
		) {
			this.#refuse(id, 1008);
			return;
		}
		if (message.forward !== undefined) {
			this.#openForward(
				{ id, kind, head, origin, forward: message.forward, window: message.window, ticket },
				message.principal,
			);
			return;
		}
		const principal = this.#markOf(message.principal, head.path);
		if (principal === undefined) {
			this.#refuse(id, 1008);
			return;
		}
		const port = this.#parts.port();
		if (port === undefined) {
			this.#refuse(id, 1011);
			return;
		}
		// A page loading is likely to open its WebSocket next.
		if (kind === "http") this.#dial?.warm();
		const marks = { publicOrigin: origin, principal };
		const headers = this.#parts.mark.headers(head, marks, `127.0.0.1:${port}`, this.#parts.shell);
		const target = { host: "127.0.0.1", port } as const;
		try {
			const channel =
				kind === "http"
					? httpChannel(
							{
								id,
								head,
								headers,
								target,
								window: message.window ?? WINDOW_BYTES,
								pass: this.#passOf(principal),
							},
							this,
						)
					: this.#socketTo({ id, head, headers, target, ticket });
			this.#channels.set(id, channel);
		} catch {
			// The browser's subprotocols may be no tokens: the loopback WebSocket refuses them at once.
			this.#refuse(id, 1011);
		}
	}

	/** Opens a channel naming a forward of this device as `remote-forward.ts` says, or answers it. */
	#openForward(open: ForwardOpen, principal: RelayPrincipal | undefined): void {
		const { id, kind, head, origin, forward } = open;
		const caller: ForwardCaller =
			principal === undefined ? "anonymous" : this.#isOwner(principal) ? "owner" : "other";
		const route = forwardRoute({
			kind,
			head,
			publicOrigin: origin,
			caller,
			forward: this.#forwardOf(forward),
			ownPort: this.#parts.port(),
			visitors: this.#visitors[kind],
		});
		if (route.kind === "answer") {
			if (kind === "http") textAnswer(id, route.status, route.text, this);
			else this.#refuse(id, 1008);
			return;
		}
		const { target, headers, visitor } = route;
		try {
			const channel =
				kind === "http"
					? httpChannel(
							{
								id,
								head,
								headers,
								target,
								window: open.window ?? WINDOW_BYTES,
								pass: { kind: "forward", origin },
							},
							this,
						)
					: this.#socketTo({ id, head, headers, target, ticket: open.ticket });
			this.#channels.set(id, channel);
			this.#forwarded.set(id, { forward, kind, visitor });
			if (visitor) this.#visitors[kind]++;
		} catch {
			// The browser's subprotocols may be no tokens: the loopback WebSocket refuses them at once.
			this.#refuse(id, 1011);
		}
	}

	/** A WebSocket channel to `open.target`, paired on the relay's socket for it. */
	#socketTo(open: Pick<SocketOpen, "id" | "head" | "headers" | "target" | "ticket">): Channel {
		const access = this.#parts.access;
		const url = relayUrl(access.gateway, `/v1/servers/${this.#connected.server}/channels/${open.id}`);
		const dial = this.#dial;
		const connection = () => dial?.take() ?? connectTo(url);
		return socketChannel(
			{ ...open, url, bearer: (context) => access.token(context), connection },
			this,
			this.#context,
		);
	}

	/** Forward `forward` of this device as the link routes it, `undefined` for none. */
	#forwardOf(forward: string): LinkForward | undefined {
		const now = this.#parts.forwards.value;
		if (now !== this.#seen) {
			this.#seen = now;
			this.#byId = new Map(now.map((row) => [row.forward, { port: row.port, public: row.public }]));
		}
		return this.#byId.get(forward);
	}

	/** Follows the forwards while the socket lives: a visitor's channel ends once its forward is gone or private. */
	async #followForwards(): Promise<void> {
		try {
			const watch = await this.#parts.forwards.watch(withAbortSignal(this.#followed.signal, this.#context));
			watch.start(async () => {
				for (const [id, { forward, visitor }] of [...this.#forwarded]) {
					if (!visitor || this.#forwardOf(forward)?.public === true) continue;
					this.#refuse(id, 1008);
					this.#channels.get(id)?.close();
				}
			});
		} catch {
			// The socket closed, or the link ended, before the watch began.
		}
	}

	#refuse(id: string, code: number): void {
		this.control({ version: 2, type: "connection_close", connection_id: id, code });
	}

	/**
	 * The mark of a channel to Pi Roam's page at `path` opened by `principal`: the owner, a Radius user (by their id
	 * alone: the organization Radius names is the Pi's), an admission (a guest), an anonymous joiner and a Radius user
	 * with a join grant only under the join prefix (`INVITE_PATH`: the invite page, its files and its post), or
	 * `undefined` for anyone else (refused).
	 */
	#markOf(principal: RelayPrincipal | undefined, path: string): MarkedPrincipal | undefined {
		if (this.#isOwner(principal)) return OWNER_MARK;
		switch (principal?.kind) {
			case "user":
				if (principal.joining !== true) return { kind: "user", user: principal.id };
				return path.startsWith(INVITE_PATH) ? { kind: "joiningUser", user: principal.id } : undefined;
			case "guest":
				return { kind: "admission", admission: principal.id };
			case "joining":
				return path.startsWith(INVITE_PATH) ? { kind: "joining", admission: principal.id } : undefined;
			default:
				return undefined;
		}
	}

	/** How the page's answer to a channel marked `principal` passes on: a joiner's may admit its admission. */
	#passOf(principal: MarkedPrincipal): ResponsePass {
		if (principal.kind !== "joining") return PAGE;
		const { admission } = principal;
		return { kind: "admit", admission, admits: () => this.#parts.admitted.take(admission) };
	}

	/**
	 * Whether `principal` is the owner: a user or service account by principal id and organization, not with a join
	 * grant (valid only under the join prefix).
	 */
	#isOwner(principal: RelayPrincipal | undefined): boolean {
		const { owner } = this.#connected;
		return (
			(principal?.kind === "user" || principal?.kind === "service_account") &&
			!(principal.kind === "user" && principal.joining === true) &&
			principal.id === owner.principal &&
			principal.organization_id === owner.organization
		);
	}

	/** Closes every channel: the host socket is gone. */
	#closeAll(): void {
		for (const channel of [...this.#channels.values()]) channel.close();
		this.#channels.clear();
	}

	/** The Pi's page in the Radius shell, `null` without one. */
	#shellUrl(): string | null {
		const shell = this.#parts.shell;
		const { owner, server } = this.#connected;
		return shell === undefined ? null : shellPageOf(shell, owner.organization, server);
	}
}

/** The owner's mark (`remote-mark.ts`). */
const OWNER_MARK: MarkedPrincipal = { kind: "owner" };

/** A channel naming a forward: its id, kind, head, public origin, the forward's id and the relay's window or ticket. */
type ForwardOpen = {
	readonly id: string;
	readonly kind: "http" | "ws";
	readonly head: RequestHead;
	readonly origin: string;
	readonly forward: string;
	readonly window: number | undefined;
	readonly ticket: string | undefined;
};

/** An open channel naming a forward: which, its kind, and whether a visitor's. */
type Forwarded = { readonly forward: string; readonly kind: "http" | "ws"; readonly visitor: boolean };

/** How Pi Roam's page's responses pass on. */
const PAGE: ResponsePass = { kind: "page" };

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
	if (status === 401) return { message: messages.message("sessionEnded"), details };
	if (status === 403) return { message: messages.message("remoteNotEnabled"), details };
	if (status === 409) return { message: messages.message("remoteTaken"), details };
	if (status === 429) return { message: messages.message("remoteRateLimited"), details };
	return { message: FAILED, details };
}

/**
 * How long a refusal asks to wait: its `Retry-After` in seconds (a wire value, checked), at most an hour; without one a
 * minute for a 429, Radius's window, and nothing for any other.
 */
export function retryAfterMs(status: number, header: string | undefined): number {
	// Digits only: `Number` would take "1e3" or "0x10", and gives Infinity for a long one, which the cap takes.
	const digits = header?.trim();
	if (digits !== undefined && /^\d+$/.test(digits)) return Math.min(Number(digits), 3600) * 1000;
	return status === 429 ? 60_000 : 0;
}

/** Whether `text` is exactly an origin, as Chord requires of a relay's origins. */
function isOrigin(text: string): boolean {
	return URL.canParse(text) && new URL(text).origin === text;
}
