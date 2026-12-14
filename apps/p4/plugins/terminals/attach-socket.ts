// The page's end of a terminal's attach socket (`socket-protocol.ts`): kept connected by the connection loop
// (`keepConnected`), each attempt with a fresh single-use address from `Terminals.attach`; a socket silent for three of
// the server's pings is replaced (an idle terminal sends nothing else, so a dead connection would look open); the
// output drawn is acknowledged in batches. Every close but a final one (the program ended, Use withdrawn, the terminal
// gone) is followed by a new socket. An address refused for good (no Use on the terminal's machine, the terminal gone,
// no sign-in: `forbidden`, `gone`, `invalid`) ends the loop too, its refusal told (`onRefused`); a failure of the link,
// or the host restarting across an apply or a server restart (`unavailable`), is tried again. Each attempt's call goes
// through the view's latest `useAction` `overlap` and ends with the attempt; an abandoned socket's late close changes
// nothing. Each socket starts over: the server sends a snapshot first, and the counts of acknowledged bytes are the
// socket's own.

import {
	type ChordErrorCode,
	type ConnectionState,
	type Context,
	isChordError,
	keepConnected,
	type LoopEnvironment,
	type LoopLink,
	type SocketEvents,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import type { Action } from "@earendil-works/p4/v1/web";
import {
	ACK_BATCH,
	ACK_DELAY_MS,
	CLOSE_ENDED,
	CLOSE_FORBIDDEN,
	CLOSE_GONE,
	PING_MS,
	type ServerMessage,
	type ViewerMessage,
} from "./socket-protocol.ts";

/** What the socket tells its terminal. */
export type AttachEvents = {
	/** A binary frame: the terminal's bytes (a snapshot right after a `snapshot` message). */
	readonly onBytes: (bytes: Uint8Array) => void;
	readonly onMessage: (message: ServerMessage) => void;
	/** A new socket opened: what the last one delivered and was not drawn is stale. */
	readonly onOpened: () => void;
	readonly onState: (state: ConnectionState) => void;
	/** The address was refused for good: no socket is opened again. */
	readonly onRefused: (error: unknown) => void;
};

/** A socket silent this long missed three of the server's pings: it is replaced. */
const SILENCE_MS = 3 * PING_MS;

/** The closes after which no socket is opened again: the program ended, the person's Use withdrawn, the terminal gone. */
const FINAL_CLOSES: ReadonlySet<number> = new Set([CLOSE_ENDED, CLOSE_FORBIDDEN, CLOSE_GONE]);

/**
 * The refusals of an address that no new attempt changes: Use withheld, the terminal gone, no sign-in. The host
 * restarting (an apply, a server restart) refuses `unavailable`: tried again, as a failure of the link.
 */
const FINAL_REFUSALS: ReadonlySet<ChordErrorCode> = new Set(["forbidden", "gone", "invalid"]);

/** What an attempt's call answered: the socket's address, or a refusal for good (`FINAL_REFUSALS`). */
type Attached =
	| { readonly kind: "address"; readonly url: string }
	| { readonly kind: "refused"; readonly error: unknown };

/** One terminal's attach socket, connected from `start` until `stop`. */
export class AttachSocket {
	readonly #attach: (context: Context) => Promise<{ readonly url: string }>;
	readonly #runOf: () => Action["overlap"];
	readonly #events: AttachEvents;
	#loop: { stop(): void } | undefined;
	#socket: WebSocket | undefined;
	/** Delivered bytes of the current socket not acknowledged yet, and the timer that will. */
	#unacked = 0;
	#ackTimer: ReturnType<typeof setTimeout> | undefined;
	/** The server ended the terminal's sockets for good (`FINAL_CLOSES`, or `ended`): none is opened again. */
	#final = false;

	/** `attach` asked through the view's latest run, `runOf()`, at each attempt. */
	constructor(
		attach: (context: Context) => Promise<{ readonly url: string }>,
		runOf: () => Action["overlap"],
		events: AttachEvents,
	) {
		this.#attach = attach;
		this.#runOf = runOf;
		this.#events = events;
	}

	/** Connects and keeps the socket connected. */
	start(): void {
		this.#loop = keepConnected({
			open: (events) => this.#open(events),
			onState: this.#events.onState,
			canRetry: async () => !this.#final,
			environment: pageEnvironment(),
		});
	}

	/** Closes the socket for good. */
	stop(): void {
		clearTimeout(this.#ackTimer);
		this.#loop?.stop();
		this.#loop = undefined;
	}

	/** Whether a socket is open now: what is sent while none is goes nowhere. */
	get open(): boolean {
		return this.#socket?.readyState === WebSocket.OPEN;
	}

	/** Sends the person's input bytes to the program. */
	send(bytes: Uint8Array): void {
		// The page's bytes are never in shared memory: libghostty's results are copies, the rest encoded text.
		if (this.open) this.#socket!.send(bytes as Uint8Array<ArrayBuffer>);
	}

	/** Sends a message to the server. */
	message(message: ViewerMessage): void {
		if (this.open) this.#socket!.send(JSON.stringify(message));
	}

	/** `bytes` the socket delivered are drawn or dropped: acknowledged at `ACK_BATCH`, else after `ACK_DELAY_MS`. */
	acknowledge(bytes: number): void {
		this.#unacked += bytes;
		if (this.#unacked >= ACK_BATCH) this.#flush();
		else this.#ackTimer ??= setTimeout(() => this.#flush(), ACK_DELAY_MS);
	}

	#flush(): void {
		clearTimeout(this.#ackTimer);
		this.#ackTimer = undefined;
		if (this.#unacked === 0) return;
		this.message({ type: "ack", bytes: this.#unacked });
		this.#unacked = 0;
	}

	/**
	 * One attempt: an address from `attach`, then the socket. Closing the link ends the attempt at once, whether the
	 * socket exists yet or not; an abandoned socket's late events change nothing.
	 */
	#open(events: SocketEvents): LoopLink {
		const listeners: (() => void)[] = [];
		const abort = new AbortController();
		let socket: WebSocket | undefined;
		let silence: ReturnType<typeof setTimeout> | undefined;
		const end = () => {
			if (abort.signal.aborted) return;
			abort.abort();
			clearTimeout(silence);
			if (socket !== undefined && socket.readyState <= WebSocket.OPEN) socket.close();
			if (this.#socket === socket) this.#socket = undefined;
			for (const listener of listeners) listener();
		};
		const heard = () => {
			events.received();
			clearTimeout(silence);
			silence = setTimeout(end, SILENCE_MS);
		};
		void this.#runOf()(async (ctx): Promise<Attached> => {
			try {
				const { url } = await this.#attach(withAbortSignal(abort.signal, ctx));
				return { kind: "address", url };
			} catch (error) {
				// Refused for good: said, and never tried again; else (the link down) the loop tries again, or the pane
				// ends this terminal's view once its list says so.
				if (isChordError(error) && FINAL_REFUSALS.has(error.code)) return { kind: "refused", error };
				throw error;
			}
		}).then((attached) => {
			if (abort.signal.aborted) return;
			if (attached.kind === "failed") return end();
			if (attached.value.kind === "refused") {
				this.#final = true;
				this.#events.onRefused(attached.value.error);
				return end();
			}
			socket = new WebSocket(socketUrl(attached.value.url, location));
			socket.binaryType = "arraybuffer";
			socket.onopen = () => {
				if (abort.signal.aborted) return;
				// A new socket's counts start at 0 on both ends: what the last one owed is gone with it.
				clearTimeout(this.#ackTimer);
				this.#ackTimer = undefined;
				this.#unacked = 0;
				this.#socket = socket;
				// What the last socket delivered goes first: the loop says connected at once, and the terminal shows
				// connected only once this socket's snapshot is in.
				this.#events.onOpened();
				events.opened();
				heard();
			};
			socket.onmessage = (message) => {
				if (abort.signal.aborted) return;
				heard();
				if (message.data instanceof ArrayBuffer) {
					this.#events.onBytes(new Uint8Array(message.data));
					return;
				}
				// The server's text frames are its JSON messages (`socket-protocol.ts`).
				const parsed = JSON.parse(String(message.data)) as ServerMessage;
				if (parsed.type === "ended") this.#final = true;
				if (parsed.type !== "ping") this.#events.onMessage(parsed);
			};
			socket.onclose = (event) => {
				// A socket this attempt left (replaced, silent, stopped) says nothing of the terminal now.
				if (abort.signal.aborted) return;
				if (FINAL_CLOSES.has(event.code)) this.#final = true;
				end();
			};
		});
		return {
			onClose: (listener) => {
				if (abort.signal.aborted) listener();
				else listeners.push(listener);
			},
			close: end,
		};
	}
}

/** The socket's address for `url` as `attach` answers it: a path of the page's own origin, or a whole address. */
export function socketUrl(url: string, page: { readonly protocol: string; readonly host: string }): string {
	if (/^wss?:\/\//.test(url)) return url;
	if (/^https?:\/\//.test(url)) return url.replace(/^http/, "ws");
	return `${page.protocol === "https:" ? "wss" : "ws"}://${page.host}${url}`;
}

/**
 * The page's environment for the connection loop: the clock and timers, and the wakes that mean the page may have been
 * away (visible again, back online, restored from the back/forward cache, a network change).
 */
function pageEnvironment(): LoopEnvironment {
	return {
		now: () => Date.now(),
		after: (ms, callback) => {
			const timer = setTimeout(callback, ms);
			return () => clearTimeout(timer);
		},
		online: () => navigator.onLine,
		onWake: (listener) => {
			const restored = (event: PageTransitionEvent) => {
				if (event.persisted) listener();
			};
			const visible = () => {
				if (document.visibilityState === "visible") listener();
			};
			// Chromium's network information: a feature of some browsers only.
			const network = (navigator as { readonly connection?: EventTarget }).connection;
			window.addEventListener("online", listener);
			window.addEventListener("pageshow", restored);
			document.addEventListener("visibilitychange", visible);
			network?.addEventListener("change", listener);
			return () => {
				window.removeEventListener("online", listener);
				window.removeEventListener("pageshow", restored);
				document.removeEventListener("visibilitychange", visible);
				network?.removeEventListener("change", listener);
			};
		},
	};
}
