// A relayed channel as the host link drives it (`remote-link.ts`), whatever carries it: an HTTP channel on the host
// socket (`remote-http.ts`) or a WebSocket channel on a socket of its own (`remote-socket.ts`). The link hands it the
// relay's frames, credit and close; the channel answers through the link's sink. Both go to a server on loopback
// (`LoopbackTarget`): p4 itself, or the program a forward reaches.

import type { FrameType, HostMessage } from "./remote-protocol.ts";

/** An open channel: the relay's data frames for it, credit for what it sent, and the relay's close of it. */
export type Channel = {
	data(type: FrameType, payload: Buffer): void;
	credit(bytes: number): void;
	/** The relay closed it, or the host socket is gone: it ends without telling the relay. */
	close(): void;
};

/** What a channel answers through the host link: data frames, control messages, and that it is over. */
export type ChannelSink = {
	data(channel: string, type: FrameType, payload: Uint8Array): void;
	/** Sends `message`; `false` when the relay would refuse it as too large, so it was not sent. */
	control(message: HostMessage): boolean;
	/** Channel `channel` is over: the link forgets it (it told the relay already, or needs not). */
	ended(channel: string): void;
};

/**
 * Where a channel goes on loopback: p4 itself at `127.0.0.1`, or a forward's program at `localhost` (IPv4 or IPv6, as
 * the program listens: a dev server on macOS may listen on `::1` only), and the port.
 */
export type LoopbackTarget = { readonly host: "127.0.0.1" | "localhost"; readonly port: number };
