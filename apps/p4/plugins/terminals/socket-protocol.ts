// The attach socket's messages (`attachPath`), between a page's terminal view and the server: binary frames are the
// terminal's bytes (both ways); text frames are these JSON messages. Control (open, close, rename, the list, titles)
// is `Terminals`' over Chord; the socket carries only what is per byte.
//
// - **Address:** `Terminals.attach` answers a path whose token signs in once, within 60 s, for that terminal only.
// - **Attaching:** `snapshot`, the screen as one binary frame, then live output; for an ended program `snapshot` and
//   its bytes, `ended`, then the close (`CLOSE_ENDED`).
// - **Acks:** the page acknowledges every binary byte its socket delivered, snapshots included, counted per socket
//   from 0; the server counts every binary byte it sent on that socket. A viewer's lag is
//   `sent - max(acked, sent at the end of its latest snapshot)`, so a snapshot never counts against the window (a
//   screen with colored scrollback can be larger than it). A viewer whose lag passes `OUTPUT_WINDOW` gets no output
//   until its lag is at most a quarter of it, then a fresh `snapshot`: a flood costs a slow page one screen, never a
//   buffer without bound.
// - **Size:** `size` is sent on every change of the terminal's size, the page's own resize included; a `snapshot`
//   carries it too.
// - **Watching:** a socket of a person with Read alone on the terminal's machine carries the terminal one way: the
//   server drops its binary frames, `resize` and `theme`, and keeps its `ack`s.
// - **Closing:** a socket closed with another code than `CLOSE_ENDED`, `CLOSE_FORBIDDEN` or `CLOSE_GONE` (a reload of
//   the plugin, the server's restart, a lost network, the person's access changed: `CLOSE_ACCESS`) is opened again by
//   the page, with a new address.

import { int, lit, obj, type Static, union } from "@earendil-works/p4/v1";
import { TERMINAL_SIZE } from "./own.ts";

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
 * its last `ack` (snapshots included); its terminal box changed (`resize`: the program's terminal takes its size, the
 * last resize wins); its colors (`theme`: the server makes the terminal's palette from its text and background
 * colours, `terminalPalette`, as the page does; it answers the program's color queries, and its light or dark reaches
 * programs that follow it).
 */
export const ViewerMessage = union([
	obj({ type: lit("ack"), bytes: int({ min: 0 }) }),
	obj({ type: lit("resize"), ...TERMINAL_SIZE }),
	obj({
		type: lit("theme"),
		foreground: int({ min: 0, max: 0xffffff }),
		background: int({ min: 0, max: 0xffffff }),
	}),
]);

/** What the page sends as text (see `ViewerMessage`). */
export type ViewerMessage = Static<typeof ViewerMessage>;

/** The close code after `ended`: the program ended, the page shows how and attaches no more. */
export const CLOSE_ENDED = 4000;

/** The close code when the person may no longer reach the terminal's machine (no access left): the page stops. */
export const CLOSE_FORBIDDEN = 4403;

/** The close code when the terminal is gone (closed, or never there): the page stops. */
export const CLOSE_GONE = 4404;

/**
 * The close code when the person's access to the terminal's machine changed between Use and Read, or can't be followed
 * any more (its watch failed or ended): the page attaches again, and the new socket carries what the access read anew
 * lets it.
 */
export const CLOSE_ACCESS = 4409;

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
