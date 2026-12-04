// The host link: one outbound WebSocket to Radius's relay (`pi-server.host.v2`, `bridge=pi-host`), reconnected with a
// backoff while the stand-in lives, replacing a host left behind unless another host replaced it. It answers pings,
// opens a channel for each `connection_open` of the server's owner (whom the gateway's `/v1/context` names for the
// token) and refuses every other with 1008, and routes data frames to their channels. Part of the relay stand-in
// (`server.ts` says what it is for).

import { setTimeout as sleep } from "node:timers/promises";
import { type Context, reportError } from "@earendil-works/p3/v1";
import type { RelayMark } from "./admission.ts";
import { type Channel, type ChannelSink, httpChannel, socketChannel } from "./channels.ts";
import type { RelayConfig } from "./config.ts";
import type { RelayedLinks } from "./links.ts";
import {
	decodeFrame,
	encodeFrame,
	type FrameType,
	HOST_SUBPROTOCOL,
	type HostMessage,
	parseRelayMessage,
	type RelayMessage,
	type RelayPrincipal,
} from "./protocol.ts";

/** What the link needs besides its configuration: the marks for p3, the links it signed in, p3's port once it listens. */
export type LinkDeps = {
	readonly mark: RelayMark;
	readonly links: RelayedLinks;
	readonly port: () => number | undefined;
};

const RETRY_MIN_MS = 1_000;

const RETRY_MAX_MS = 30_000;

/**
 * Keeps the host link up until `context` aborts: each loss closes the `/chord` links it signed in (the relay vouched for
 * them), is reported and retried after a backoff. It connects replacing a host left behind, except after another host
 * with this server id replaced it (the relay protocol's "Host replacement"): then it waits for that one to leave (the
 * relay refuses it with 409 meanwhile) and never takes the server back, so two stand-ins never evict each other.
 */
export async function keepLink(config: RelayConfig, deps: LinkDeps, context: Context): Promise<void> {
	const signal = context.abortSignal;
	let backoff = RETRY_MIN_MS;
	let claim: HostClaim = "replace";
	for (;;) {
		const ended: Ended = await connectOnce(config, deps, claim, context).catch(
			(error: unknown): Ended => ({ kind: "failed", error }),
		);
		deps.links.closeAll();
		if (signal?.aborted === true) return;
		if (ended.kind !== "failed") backoff = RETRY_MIN_MS;
		// Once it was the host, a host left behind is its own; replaced, the server is the other one's until it leaves.
		if (ended.kind !== "failed") claim = ended.kind === "replaced" ? "wait" : "replace";
		reportError(
			`relay-stand-in: the link to ${config.gateway} ended (${ended.kind}), retrying in ${backoff} ms`,
			ended.error,
			context,
		);
		await sleep(backoff, undefined, { signal }).catch(() => {});
		backoff = Math.min(backoff * 2, RETRY_MAX_MS);
	}
}

/** How a connect claims the server: replacing a connected host (`replace=1`), or waiting while another is connected. */
type HostClaim = "replace" | "wait";

/** How one connection ended: it never opened, it closed, or another host replaced it; and why. */
type Ended = { readonly kind: "failed" | "closed" | "replaced"; readonly error: unknown };

/** The relay's close of a host socket that another host replaced (relay protocol, "Host replacement"). */
const REPLACED = { code: 1012, reason: "Server host replaced" } as const;

/** One connection: the owner asked of the gateway, then the host socket until it closes. */
async function connectOnce(config: RelayConfig, deps: LinkDeps, claim: HostClaim, context: Context): Promise<Ended> {
	const owner = await ownerOf(config, context);
	const url = new URL(`/v1/servers/${config.serverId}/connect`, config.gateway);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	if (config.name !== undefined) url.searchParams.set("name", config.name);
	url.searchParams.set("bridge", "pi-host");
	if (claim === "replace") url.searchParams.set("replace", "1");
	// Node's WebSocket (undici) takes headers in its init; the DOM type knows only protocols.
	const init = { protocols: [HOST_SUBPROTOCOL], headers: { authorization: `Bearer ${config.token}` } };
	const socket = new WebSocket(url, init as unknown as string[]);
	socket.binaryType = "arraybuffer";
	const link = new HostLink(socket, owner, config, deps, context);
	const stop = () => socket.close(1000);
	context.abortSignal?.addEventListener("abort", stop, { once: true });
	let opened = false;
	try {
		return await new Promise<Ended>((resolve) => {
			socket.onopen = () => {
				opened = true;
			};
			socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => link.received(event.data);
			socket.onclose = (event) => {
				link.closeAll();
				const error = new Error(`closed (${event.code}${event.reason ? ` ${event.reason}` : ""})`);
				const replaced = event.code === REPLACED.code && event.reason === REPLACED.reason;
				resolve({ kind: !opened ? "failed" : replaced ? "replaced" : "closed", error });
			};
		});
	} finally {
		context.abortSignal?.removeEventListener("abort", stop);
	}
}

/** The server's owner in Radius: the principal the token authenticates as. */
type Owner = { readonly kind: string; readonly id: string; readonly organizationId: string };

/** The principal `config.token` authenticates as, from the gateway's `/v1/context`. */
async function ownerOf(config: RelayConfig, context: Context): Promise<Owner> {
	const response = await fetch(new URL("/v1/context", config.gateway), {
		headers: { authorization: `Bearer ${config.token}`, accept: "application/json" },
		signal: context.abortSignal ?? null,
	});
	if (!response.ok) throw new Error(`/v1/context: ${response.status} ${(await response.text()).slice(0, 200)}`);
	// The gateway's answer (wire input): only the fields read, each checked.
	const body = (await response.json()) as {
		readonly actor?: { readonly principal_id?: unknown; readonly principal_kind?: unknown };
		readonly organization?: { readonly id?: unknown };
	} | null;
	const kind = body?.actor?.principal_kind;
	const id = body?.actor?.principal_id;
	const organizationId = body?.organization?.id;
	if (typeof kind !== "string" || typeof id !== "string" || typeof organizationId !== "string") {
		throw new Error("/v1/context: no actor and organization");
	}
	return { kind, id, organizationId };
}

/** One host socket's channels: the relay's messages in, the channels' frames and control messages out. */
class HostLink implements ChannelSink {
	readonly #socket: WebSocket;
	readonly #owner: Owner;
	readonly #config: RelayConfig;
	readonly #deps: LinkDeps;
	readonly #context: Context;
	readonly #channels = new Map<string, Channel>();

	constructor(socket: WebSocket, owner: Owner, config: RelayConfig, deps: LinkDeps, context: Context) {
		this.#socket = socket;
		this.#owner = owner;
		this.#config = config;
		this.#deps = deps;
		this.#context = context;
	}

	/** A message of the relay: a control message as text, a data frame as binary. */
	received(data: string | ArrayBuffer): void {
		if (typeof data !== "string") {
			const frame = decodeFrame(new Uint8Array(data));
			if (frame !== undefined) this.#channels.get(frame.channel)?.data(frame.type, frame.payload);
			return;
		}
		const parsed = parseRelayMessage(data);
		if (parsed.kind === "invalid") {
			reportError("relay-stand-in: a relay message ignored", new Error(parsed.reason), this.#context);
			return;
		}
		this.#control(parsed.message);
	}

	/** Closes every channel: the host socket is gone. */
	closeAll(): void {
		for (const channel of this.#channels.values()) channel.close();
		this.#channels.clear();
	}

	data(channel: string, type: FrameType, payload: Uint8Array): void {
		if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(encodeFrame(channel, type, payload));
	}

	control(message: HostMessage): void {
		if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
	}

	ended(channel: string): void {
		this.#channels.delete(channel);
	}

	#control(message: RelayMessage): void {
		switch (message.type) {
			case "ping":
				this.control({ version: 2, type: "pong" });
				return;
			case "pong":
				return;
			case "connection_close":
				this.#channels.get(message.connection_id)?.close();
				this.#channels.delete(message.connection_id);
				return;
			case "connection_open":
				this.#open(message);
				return;
		}
	}

	/** Opens the owner's channel to p3's own page (not a forward, not a stream); refuses every other with 1008. */
	#open(message: Extract<RelayMessage, { type: "connection_open" }>): void {
		const id = message.connection_id;
		const { request: head, public_origin: origin } = message;
		const port = this.#deps.port();
		if (
			message.kind === "stream" ||
			message.forward !== undefined ||
			!this.#isOwner(message.principal) ||
			head === undefined ||
			origin === undefined ||
			!isOrigin(origin) ||
			port === undefined
		) {
			this.control({ version: 2, type: "connection_close", connection_id: id, code: 1008 });
			return;
		}
		const open = { id, head, headers: this.#deps.mark.headers(head, origin, this.#config.shell), port };
		try {
			this.#channels.set(id, message.kind === "http" ? httpChannel(open, this) : socketChannel(open, this));
		} catch (error) {
			// The browser's subprotocols may be no tokens: the loopback WebSocket refuses them at once.
			reportError("relay-stand-in: a channel failed to open", error, this.#context);
			this.control({ version: 2, type: "connection_close", connection_id: id, code: 1011 });
		}
	}

	#isOwner(principal: RelayPrincipal | undefined): boolean {
		return (
			principal !== undefined &&
			principal.kind !== "guest" &&
			principal.kind === this.#owner.kind &&
			principal.id === this.#owner.id &&
			principal.organization_id === this.#owner.organizationId
		);
	}
}

/** Whether `text` is exactly an origin, as Chord requires of a relay's origins. */
function isOrigin(text: string): boolean {
	return URL.canParse(text) && new URL(text).origin === text;
}
