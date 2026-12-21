// A connection to the relay dialed ahead for the next WebSocket channel's own socket (`remote-socket.ts`).
//
// Each browser WebSocket through Radius needs a socket of its own from this Pi to the relay, opened only once the
// relay announced the channel; the browser's upgrade waits for it. Dialed then, its TCP and TLS handshakes add two
// round trips to the gateway to every WebSocket the page opens (measured: about 0.8 s on a phone's hotspot).
//
// The gateway closes a connection that sent no request after about 15 s, so a connection kept dialed all the time
// would cost a handshake every 15 s for nothing. Instead the link warms one when a page is likely to open a WebSocket
// soon: at each HTTP channel (a page loading its document and scripts opens its socket right after), and after a
// channel took the last one (a page opens several). A channel takes it and its upgrade goes out at once; one that
// finds none (none warmed, or the gateway closed it) dials its own, as before.

import { isIP, connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";

/** At most one connection to `url`'s host dialed ahead, until `close`. */
export class RelayDial {
	readonly #url: URL;
	#spare: Spare | undefined;
	#closed = false;

	/** Dials ahead to `url`'s host (`wss:` over TLS, `ws:` in the clear) when warmed. */
	constructor(url: URL) {
		this.#url = url;
	}

	/** Dials one connection ahead unless one is (a WebSocket channel is likely to open soon). */
	warm(): void {
		if (this.#spare === undefined) this.#dial();
	}

	/**
	 * A connection for a channel's socket: the one dialed ahead while the gateway has not closed it (still connecting is
	 * fine: the upgrade waits for its handshakes), else a new one; the next is dialed ahead at once.
	 */
	take(): Socket {
		const spare = this.#spare;
		this.#spare = undefined;
		this.#dial();
		if (spare === undefined) return connectTo(this.#url);
		spare.socket.off("end", spare.lost).off("close", spare.lost).off("error", ignore);
		if (spare.socket.destroyed || !spare.socket.readable) {
			spare.socket.destroy();
			return connectTo(this.#url);
		}
		return spare.socket.ref();
	}

	/** Ends the connection dialed ahead and dials no other: the host link is gone. */
	close(): void {
		this.#closed = true;
		this.#spare?.socket.destroy();
		this.#spare = undefined;
	}

	#dial(): void {
		if (this.#closed) return;
		const socket = connectTo(this.#url);
		const spare: Spare = { socket, lost: () => this.#lost(spare) };
		// A failed connection is lost like one the gateway closed; the error says nothing a channel needs.
		socket.on("error", ignore);
		// The gateway's FIN (`end`) comes before `close`: from then on the connection is no use to a channel. Flowing, so
		// the FIN is read at all (the gateway sends no bytes before a request: nothing is dropped).
		socket.once("end", spare.lost).once("close", spare.lost).resume();
		// It holds no work: it keeps no process alive.
		socket.unref();
		this.#spare = spare;
	}

	/** The gateway closed the connection dialed ahead (or it failed): none is kept until the next warm. */
	#lost(spare: Spare): void {
		if (this.#spare !== spare) return;
		this.#spare = undefined;
		spare.socket.destroy();
	}
}

/** A connection dialed ahead: its socket and its listener for the gateway's close. */
type Spare = { readonly socket: Socket; readonly lost: () => void };

function ignore(): void {}

/** A new connection to `url`'s host and port, TLS for `wss:`, speaking HTTP/1.1 (a WebSocket upgrade). */
export function connectTo(url: URL): Socket {
	const host = url.hostname.replace(/^\[|\]$/g, "");
	if (url.protocol !== "wss:") return netConnect({ host, port: Number(url.port || 80) });
	// SNI names a host, never an address.
	const servername = isIP(host) === 0 ? host : "";
	return tlsConnect({ host, port: Number(url.port || 443), servername, ALPNProtocols: ["http/1.1"] });
}
