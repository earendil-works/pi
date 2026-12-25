// One link of a host (§3, §22): its channel, its role, the peer's principal (and the web origin an entry point admitted
// it from), its limits per part, and both sides: a provider side per relay origin (holds and calls the peer sent, its
// own or a relay's for one of its downstream links) and the consumer side (holds and calls this host sent). Message
// kinds are directional, so each goes to its side; a revocation and an update of a hold's principal are honoured from
// the parent only. Parts are made and opened here, with the host's compressor, or inflated asynchronously for their
// owner when the host has none.

import type { Context } from "../context/index.ts";
import type { ChordError, Principal } from "../data/index.ts";
import type { AnyHost } from "../host/internal.ts";
import type { JsonValue } from "../json.ts";
import {
	Channel,
	type ChannelHandler,
	type Codec,
	DeflatedPart,
	inflateAsync,
	type Limits,
	type Link,
	type LinkCloseReason,
	type Message,
	openPart,
	originOf,
	originPart,
	type Part,
} from "../link/internal.ts";
import { ConsumerSide } from "./consumer.ts";
import { ProviderSide } from "./provider.ts";

/**
 * How a link was made: `parent` by `connect` (holds arriving on it may name whom they act for), `child` by `accept`,
 * `route` by a route's `resolve`.
 */
export type LinkRole = "parent" | "child" | "route";

/** What a link is made with. */
type HostLinkOptions = {
	readonly role: LinkRole;
	/** The peer, as this host stamps it. */
	readonly principal: Principal;
	/** The web origin an entry point admitted a child link from (`AcceptOptions.admittedOrigin`). */
	readonly admittedOrigin: string | undefined;
	/** Skips the message schema check (framing and the owners' checks still run). */
	readonly trusted: boolean;
	readonly codec: Codec;
	readonly limits: Limits;
	/** A route's `opened` (`RouteOptions.resolve`): the peer's incarnation once its `hello` arrived. */
	readonly opened?: (incarnation: string) => void;
};

/**
 * A link of a host, both directions over one channel. Closing it, from either end, ends both sides: the provider sides
 * release the peer's holds, the consumer side's holds go loading until their path's next link.
 */
export class HostLink implements ChannelHandler {
	readonly host: AnyHost;
	readonly role: LinkRole;
	/** The peer, as this host stamps it now (`actAs`). */
	#principal: Principal;
	/** The web origin an entry point admitted it from; its calls read it as `ctx.admittedOrigin`. */
	readonly admittedOrigin: string | undefined;
	/** Whether the link is trusted: activation chains on holds arriving on it are honoured (Q5). */
	readonly trusted: boolean;
	/** The limits per part of what arrives on this link (Q2). */
	readonly limits: Limits;
	/** The parent of the work arriving on this link. */
	readonly context: Context;
	readonly consumer: ConsumerSide;
	/**
	 * The provider side of each origin the peer sent holds for, made by its first and dropped once it holds nothing;
	 * `origin` is honoured only on parent and route links, where a relay's messages arrive (decision "Origins only from
	 * relays").
	 */
	readonly #providers = new Map<number, ProviderSide>();
	readonly #channel: Channel;
	readonly #opened: ((incarnation: string) => void) | undefined;
	/** Aborted when the link closes: stops its asynchronous inflates at once. */
	readonly #closing = new AbortController();
	/**
	 * How many concurrent calls of one origin this side accepts, announced in `hello`: none on a link it was given as
	 * trusted, else the host's `callWindow` (decision "Call windows only for untrusted links").
	 */
	readonly #calls: number | undefined;

	constructor(host: AnyHost, link: Link, options: HostLinkOptions, context: Context) {
		this.host = host;
		this.role = options.role;
		this.#principal = options.principal;
		this.admittedOrigin = options.admittedOrigin;
		this.trusted = options.trusted;
		this.limits = options.limits;
		this.#opened = options.opened;
		this.context = context;
		this.consumer = new ConsumerSide(this);
		const { codec, trusted } = options;
		const calls = trusted ? undefined : host.callWindow;
		this.#calls = calls;
		const report = (error: unknown): void => host.report({ kind: "protocol_error", error });
		const channel = { codec, incarnation: host.incarnation, calls, trusted, report, metrics: host.metrics };
		this.#channel = new Channel(link, this, channel, context);
		host.metrics.upDownCounter("chord.links.open").add(1);
		// Last: a link closed already calls `closed` at once.
		this.#channel.start();
	}

	/** The peer, as this host stamps it. */
	get principal(): Principal {
		return this.#principal;
	}

	/** The peer of this child or route link is `principal` from now on (`Host.updatePrincipal`): its holds act for it. */
	actAs(principal: Principal): void {
		this.#principal = principal;
		for (const provider of this.#providers.values()) provider.actAs(principal);
	}

	/** The peer's incarnation, from its `hello`. */
	get peer(): string {
		return this.#channel.peer;
	}

	/** Whether the peer's `hello` arrived (it may have arrived while the link was made). */
	get greeted(): boolean {
		return this.#channel.opened;
	}

	/** Whether the link is open; one closed already when made is not kept. */
	get open(): boolean {
		return !this.#channel.closed;
	}

	send(message: Message): void {
		this.#channel.send(message);
	}

	close(): void {
		this.#channel.close();
	}

	/** Runs `then` once everything the peer sent before it saw a `ping` sent now has arrived (see `Channel.fence`). */
	fence(then: () => void): () => void {
		return this.#channel.fence(then);
	}

	/** The heartbeat (see `Channel.tick`). */
	tick(now: number, paused: number, ping: number, close: number): void {
		this.#channel.tick(now, paused, ping, close);
	}

	opened(): void {
		// First: whoever asked knows the peer before anything else it sent is handled, and before this host sends.
		this.#opened?.(this.#channel.peer);
		this.consumer.opened(this.#channel.peerCalls);
		this.host.linkOpened(this);
	}

	/** A JSON part this host originates on this link: deflated above the threshold when the host compresses. */
	part(json: string, context: Context): Part {
		return originPart(json, this.host.compression, context);
	}

	/** The JSON of a part arriving on this link, where it is owned, within `limits`. Throws as `openPart` does. */
	openPart(part: Part, limits: Limits, context: Context): string | Uint8Array {
		return openPart(part, limits, this.host.compression, context);
	}

	/**
	 * Whether `part` waits for an asynchronous inflate before its owner can open it: deflated, not inflated yet, on a
	 * host without a synchronous compressor, and within the wire limit (past it, opening refuses it uninflated).
	 */
	inflates(part: Part | undefined, limits: Limits): part is DeflatedPart {
		return (
			part instanceof DeflatedPart &&
			part.inflated === undefined &&
			this.host.compression === undefined &&
			part.bytes.byteLength <= limits.part
		);
	}

	/**
	 * Inflates `parts` (deflated parts an owner admitted, each with its decoded limit) one after another with the web
	 * `DecompressionStream`, then lets the owner handle its message again (`handle`); the channel holds the link's later
	 * messages until then. A link closed meanwhile stops the inflate at once and drops the message (race 13).
	 */
	async inflate(parts: readonly (readonly [DeflatedPart, number])[], handle: () => void): Promise<void> {
		const { signal } = this.#closing;
		for (const [part, limit] of parts) {
			await inflateAsync(part, limit, signal, this.context);
			if (signal.aborted) return;
		}
		handle();
	}

	/**
	 * A message from the peer, to its side. One whose owner first waits for an asynchronous inflate returns its promise:
	 * the channel holds later messages until it settled.
	 */
	message(message: Message): void | Promise<void> {
		// A child (a tab, a TUI) relays nothing: its origins would each get their own call window and record.
		if (this.role === "child" && originOf(message) !== undefined) {
			throw new Error(`${message.kind}: an origin on a child link`);
		}
		switch (message.kind) {
			case "hold":
				this.#hold(message);
				break;
			case "release":
			case "follow":
			case "call":
			case "abort":
			case "retry":
			case "ack":
				// An origin this link has no holds for: its ids are unknown (Q1).
				return this.#providers.get(message.origin ?? 0)?.message(message);
			case "closed":
				this.#providers.get(message.origin)?.closed();
				this.#providers.delete(message.origin);
				break;
			case "bound":
			case "state":
			case "failed":
			case "loading":
			case "result":
			case "error":
			case "gone":
			case "event":
				return this.consumer.message(message);
			case "revoke":
				// Only the parent revokes; a child or a route cannot (race 6).
				// JSON from the parent, the app's revocation type there as here (the same app code).
				if (this.role === "parent") this.host.revoke(message.revocation as JsonValue, this.context);
				break;
			case "principal": {
				// Only the parent says whom its holds act for; from a child or a route it is ignored, as the fields of a
				// `hold` are.
				const provider = this.#providers.get(message.origin ?? 0);
				if (this.role !== "parent" || provider === undefined) return;
				provider.message(message);
				this.host.callersReplaced(this.context);
				break;
			}
			default:
				// `hello`, `ping` and `pong` are the channel's.
				break;
		}
	}

	/** `provider` holds nothing any more: it goes (its relay's upstream links are told `closed`). */
	drop(provider: ProviderSide): void {
		if (this.#providers.get(provider.origin) !== provider) return;
		this.#providers.delete(provider.origin);
		provider.closed();
	}

	/** Ends the holds on this link that hold nothing and act for a principal `revoked` names (§4). */
	revokeUnbound(revoked: (principal: Principal) => boolean, error: ChordError): void {
		for (const provider of this.#providers.values()) provider.revokeUnbound(revoked, error);
	}

	closed(reason: LinkCloseReason): void {
		const { metrics } = this.host;
		metrics.upDownCounter("chord.links.open").add(-1);
		metrics.counter("chord.links.closed").add(1, { reason });
		this.#closing.abort();
		for (const provider of this.#providers.values()) provider.closed();
		this.#providers.clear();
		this.consumer.closed();
		this.host.unlink(this);
		// Often a stalled peer: holders here wait for another link, which nothing else would tell (slice 15 §4).
		if (reason === "heartbeat") this.host.report({ kind: "link_closed", reason, role: this.role });
	}

	/** A `hold` goes to its origin's provider side, made for the origin's first. */
	#hold(message: Extract<Message, { readonly kind: "hold" }>): void {
		const origin = message.origin ?? 0;
		let provider = this.#providers.get(origin);
		if (provider === undefined) {
			provider = new ProviderSide(this, origin, this.#calls);
			this.#providers.set(origin, provider);
		}
		provider.message(message);
	}
}
