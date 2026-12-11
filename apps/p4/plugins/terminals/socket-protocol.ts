// The attach socket's messages (`attachPath`), between a page's terminal view and the server: binary frames are the
// terminal's bytes (output to the page, the person's input to the program); text frames are these JSON messages.
// Control (open, close, rename, the list, titles) is `Terminals`' over Chord; the socket carries only what is per
// byte.
//
// - **Address:** `Terminals.attach` answers a path, `/x/pi.terminals/attach/<session>/<terminal>?<token>` (the token
//   signs in once, within 60 s, for that terminal only); the page makes it a WebSocket address of its own origin.
// - **Attaching:** the server sends `snapshot` (text), the screen as one binary frame, then live output. For a
//   terminal whose program ended: `snapshot` and its bytes, then `ended`, then the close (`CLOSE_ENDED`).
// - **Acks:** the page acknowledges every binary byte its socket delivered, snapshots included, counted per socket
//   from 0 (`ack`, in batches). The server counts every binary byte it sent on that socket; a viewer's lag is
//   `sent - max(acked, sent at the end of its latest snapshot)`, so a snapshot never counts against the window (a
//   screen with colored scrollback can be larger than it). A viewer whose lag passes `OUTPUT_WINDOW` gets no output
//   until its lag is at most a quarter of it, then a fresh `snapshot` instead of what it missed: a flood costs a slow
//   page one screen, never a buffer without bound.
// - **Size:** `size` is sent on every change of the terminal's size, the page's own resize included; a `snapshot`
//   carries the size too.
// - **Closing:** a socket that closes with another code than `CLOSE_ENDED`, `CLOSE_FORBIDDEN` or `CLOSE_GONE` (a
//   reload of the plugin, the server's restart, a lost network) is opened again by the page, with a new address from
//   `Terminals.attach`.

import { int, lit, obj, type Static, union } from "@earendil-works/p4/v1";
import { ColorScheme, TERMINAL_SIZE } from "./contract.ts";

/** What the server sends as text. */
export type ServerMessage =
	/** The next binary frame is a snapshot of the screen (it resets the page's terminal), at this size. */
	| { readonly type: "snapshot"; readonly cols: number; readonly rows: number }
	/** The terminal's size changed (any viewer's resize, this page's own included): the page follows. */
	| { readonly type: "size"; readonly cols: number; readonly rows: number }
	/** The program ended; the socket closes after it (`CLOSE_ENDED`). */
	| { readonly type: "ended"; readonly exitCode: number | null }
	/** The server's keepalive: a socket silent for three of them is replaced by the page. */
	| { readonly type: "ping" };

/**
 * What the page sends as text, checked by the server (its trust boundary): binary bytes its socket delivered since
 * its last `ack` (snapshots included); its terminal box changed (`resize`: the program's terminal takes its size, the last resize wins); its
 * colors (`theme`: the server makes the terminal's palette from its text and background colours, `terminalPalette`, as
 * the page does; it answers the program's color queries, and its light or dark reaches programs that follow it).
 */
export const ViewerMessage = union([
	obj({ type: lit("ack"), bytes: int({ min: 0 }) }),
	obj({ type: lit("resize"), ...TERMINAL_SIZE }),
	obj({
		type: lit("theme"),
		foreground: int({ min: 0, max: 0xffffff }),
		background: int({ min: 0, max: 0xffffff }),
		scheme: ColorScheme,
	}),
]);

/** What the page sends as text (see `ViewerMessage`). */
export type ViewerMessage = Static<typeof ViewerMessage>;

/** The close code after `ended`: the program ended, the page shows how and attaches no more. */
export const CLOSE_ENDED = 4000;

/** The close code when the person may no longer use the terminal's machine (Use withdrawn): the page stops. */
export const CLOSE_FORBIDDEN = 4403;

/** The close code when the terminal is gone (closed, or never there): the page stops. */
export const CLOSE_GONE = 4404;

/**
 * The close code when the server lets the terminal go while it runs on (a reload of the plugin, the server closing):
 * WebSocket's "Service Restart", one of the codes after which the page attaches again.
 */
export const CLOSE_RESTART = 1012;

/**
 * Output a viewer may have unacknowledged. It bounds how long a keystroke's echo waits behind earlier output: at
 * 5 Mbit/s, 256 KiB is 0.4 s. The page acknowledges every `ACK_BATCH` bytes, so four batches are in flight.
 */
export const OUTPUT_WINDOW = 256 * 1024;

/** How many delivered bytes the page acknowledges at once (or after `ACK_DELAY_MS`). */
export const ACK_BATCH = 64 * 1024;

/** The longest the page waits before acknowledging delivered bytes below `ACK_BATCH`. */
export const ACK_DELAY_MS = 50;

/** How often the server pings an attached page. */
export const PING_MS = 15_000;
