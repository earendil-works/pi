// One terminal as the server holds it while its row exists: the headless terminal (libghostty-vt) following its
// program's output, which answers the program's queries and gives an attaching page its screen; its latest output for
// the agents (`OutputRing`); its viewers (the attach sockets); what waits on it (the agents' waits); its title, size
// and colors; and its attachment to the machine's kept terminal while there is one. Output arrives at the machine's
// absolute offsets: bytes before what it has are dropped (a reattach repeats them), a gap is skipped. Bytes that only
// replay what the machine kept from before the attachment (after a restart or a reload) draw the screen but never make
// the headless terminal answer the program: those queries were answered long ago.

import { type EpochMs, epochNow, NO_TIME } from "@earendil-works/p4/v1";
import type { RemoteTerminal } from "@earendil-works/p4/v1/server";
import type { Colors, Ghostty, VtTerminal } from "./ghostty.ts";
import { OutputRing } from "./output-ring.ts";
import type { TerminalScreen } from "./own.ts";
import type { StoredTerminal } from "./store.ts";
import { type PageColors, type TerminalPalette, terminalPalette } from "./terminal-palette.ts";

/** The page colours until a viewer says its own: a dark page's. */
const DEFAULT_PAGE: PageColors = { foreground: 0xe6e6e6, background: 0x141414 };

/** One attached page as a terminal drives it (`Viewer`). */
export type ViewerSink = {
	/** Live output. */
	output(bytes: Uint8Array): void;
	/** The screen now, replacing what the page shows (a resync after a gap). */
	resync(): void;
	/** The terminal's new size (whoever set it). */
	size(cols: number, rows: number): void;
	/** The program ended (`exitCode` `null`: unknown): the viewer goes. */
	end(exitCode: number | null): void;
	/** The terminal closed (its row removed): the viewer goes. */
	gone(): void;
	/** The server lets the terminal go without closing it (a reload, the server's end): the page attaches again. */
	restart(): void;
};

/** What a terminal tells its holder: its screen changed (title, size, reachability), or its program ended. */
export type RunningEvents = {
	readonly screenChanged: (running: RunningTerminal) => void;
};

/** Lines of scrollback the headless terminal keeps (what an attaching page gets with its screen). */
const SCROLLBACK = 10_000;

/** Output each terminal keeps for the agents' reads. */
const RING_BYTES = 1024 * 1024;

/** How often a terminal's `outputAt` is published at most. */
const OUTPUT_AT_MS = 1000;

/** Input held while the machine can't be reached, at most: past it the oldest goes. */
const PENDING_INPUT = 64 * 1024;

/** One terminal the server holds. */
export class RunningTerminal {
	/** Its row as stored; `name`, `run` and `readAt` follow its writes. */
	row: StoredTerminal;
	readonly ring = new OutputRing(RING_BYTES);
	readonly #viewers = new Set<ViewerSink>();
	readonly #waiters = new Set<() => void>();
	readonly #events: RunningEvents;
	readonly #ghostty: Ghostty;
	#vt: VtTerminal;
	/** The terminal's colours, from its latest viewer's page (`terminalPalette`): they answer colour queries. */
	#palette: TerminalPalette = terminalPalette(DEFAULT_PAGE);
	#title = "";
	#attachment: RemoteTerminal | undefined;
	/** Below it, output replays what the machine kept from before the current attachment. */
	#liveFrom = 0;
	/** The offset after the last output the headless terminal took. */
	#next = 0;
	/** While true, the headless terminal's answers are dropped (replayed output asked them). */
	#replaying = false;
	/** When the program last printed live, as published (`TerminalScreen.outputAt`). */
	#outputAt: EpochMs = NO_TIME;
	/** The wait before the next `outputAt` may be published; output meanwhile publishes at its end. */
	#outputPause: ReturnType<typeof setTimeout> | undefined;
	#outputSince = false;
	#pending: Uint8Array[] = [];
	#pendingBytes = 0;
	#closed = false;
	/**
	 * Whether its screen is still to come from the machine: a program that had ended before this host held it (a
	 * restart), until its replay ended (`end`) or the machine said nothing is kept (`settle`).
	 */
	#replayPending: boolean;

	constructor(row: StoredTerminal, size: { cols: number; rows: number }, ghostty: Ghostty, events: RunningEvents) {
		this.row = row;
		this.#events = events;
		this.#ghostty = ghostty;
		this.#vt = this.#newVt(size.cols, size.rows);
		this.#replayPending = row.run.kind === "ended";
	}

	/** Whether an ended program's screen is still being replayed from its machine (a viewer waits for it). */
	get replayPending(): boolean {
		return this.#replayPending;
	}

	/** An ended program's screen won't come from the machine (it keeps nothing): its waiting viewers end. */
	settle(): void {
		if (!this.#replayPending || this.row.run.kind !== "ended") return;
		this.#replayPending = false;
		const { exitCode } = this.row.run;
		for (const viewer of this.#viewers) viewer.end(exitCode);
		this.#viewers.clear();
	}

	/** Whether the machine's kept terminal is attached now. */
	get reachable(): boolean {
		return this.#attachment !== undefined;
	}

	/** The kept terminal while attached. */
	get attachment(): RemoteTerminal | undefined {
		return this.#attachment;
	}

	/** The headless terminal (for a capture, a key's encoding). */
	get vt(): VtTerminal {
		return this.#vt;
	}

	/** Whether its program ended. */
	get ended(): boolean {
		return this.row.run.kind === "ended";
	}

	/** Whether the server let it go (closed, or the host ended). */
	get closed(): boolean {
		return this.#closed;
	}

	/** Its screen as `Terminals.screens` shows it. */
	screen(): TerminalScreen {
		return {
			terminal: this.row.terminal,
			title: this.#title,
			reachable: this.reachable,
			outputAt: this.#outputAt,
		};
	}

	/**
	 * Attached to the machine's kept terminal `remote` as `attach` says: a fresh headless terminal (after a restart, a
	 * reload or a gap) rebuilds the screen from the machine's output, a continued one goes on where it was.
	 */
	attached(remote: RemoteTerminal, attach: Attach): void {
		this.#attachment = remote;
		this.#liveFrom = attach.liveFrom;
		if (attach.kind === "fresh") {
			this.#vt.free();
			this.#vt = this.#newVt(attach.cols, attach.rows);
		}
		this.#next = attach.from;
		if (this.#vt.cols !== attach.cols || this.#vt.rows !== attach.rows) remote.resize(this.#vt.cols, this.#vt.rows);
		for (const bytes of this.#pending) remote.write(bytes);
		this.#pending = [];
		this.#pendingBytes = 0;
		if (attach.kind === "fresh") for (const viewer of this.#viewers) viewer.resync();
		this.#events.screenChanged(this);
	}

	/** The attachment ended without the program (a lost connection, the server letting go): input waits for the next. */
	detached(): void {
		if (this.#attachment === undefined) return;
		this.#attachment = undefined;
		this.#events.screenChanged(this);
	}

	/** Output at absolute offset `offset`. */
	output(bytes: Uint8Array, offset: number): void {
		if (this.#closed || offset + bytes.length <= this.#next) return;
		const at = Math.max(offset, this.#next);
		const fresh = bytes.subarray(at - offset);
		this.#next = at + fresh.length;
		// The replayed part draws without answers; what follows it is live.
		const replayed = Math.max(0, Math.min(fresh.length, this.#liveFrom - at));
		this.#replaying = true;
		this.#vt.write(fresh.subarray(0, replayed));
		this.#replaying = false;
		this.#vt.write(fresh.subarray(replayed));
		if (at > this.ring.end) this.ring.skipTo(at);
		if (this.#next > this.ring.end) this.ring.append(fresh.subarray(fresh.length - (this.#next - this.ring.end)));
		for (const viewer of this.#viewers) viewer.output(fresh);
		if (replayed < fresh.length) this.#printed();
		const title = this.#vt.title();
		if (title !== this.#title) {
			this.#title = title;
			this.#events.screenChanged(this);
		}
		this.#poke();
	}

	/** The offset the next output starts at: where a continued attachment asks the machine from. */
	get next(): number {
		return this.#next;
	}

	/** Input for the program: written now while attached, else held (the oldest dropped past a bound). */
	write(bytes: Uint8Array): void {
		if (this.#closed || this.ended) return;
		if (this.#attachment !== undefined) {
			this.#attachment.write(bytes);
			return;
		}
		this.#pending.push(bytes);
		this.#pendingBytes += bytes.length;
		while (this.#pendingBytes > PENDING_INPUT) this.#pendingBytes -= this.#pending.shift()?.length ?? 0;
	}

	/** Resizes the terminal (the last resize wins); every viewer hears the new size, the one that asked included. */
	resize(cols: number, rows: number): void {
		if (this.#closed || (this.#vt.cols === cols && this.#vt.rows === rows)) return;
		this.#vt.resize(cols, rows);
		this.#attachment?.resize(cols, rows);
		for (const viewer of this.#viewers) viewer.size(cols, rows);
		this.#events.screenChanged(this);
	}

	/**
	 * Takes a viewer's page colours: the terminal's palette made from them (`terminalPalette`, as the page draws it)
	 * answers the program's colour queries, and a program that asked to hear about light and dark (mode 2031) hears a
	 * change of the palette's scheme.
	 */
	theme(page: PageColors): void {
		if (this.#closed) return;
		const before = this.#palette.scheme;
		this.#palette = terminalPalette(page);
		this.#vt.setColors(colorsOf(this.#palette));
		const { scheme } = this.#palette;
		if (before !== scheme && this.#vt.mode(2031)) {
			this.write(new TextEncoder().encode(`\x1b[?997;${scheme === "dark" ? 1 : 2}n`));
		}
	}

	/** Adds a viewer; it gets the screen first (`resync`, its own business). */
	addViewer(viewer: ViewerSink): void {
		this.#viewers.add(viewer);
	}

	/** Removes a viewer. */
	removeViewer(viewer: ViewerSink): void {
		this.#viewers.delete(viewer);
	}

	/** The program ended with `exitCode` (`null`: unknown): viewers go, waits end. */
	end(exitCode: number | null, row: StoredTerminal): void {
		this.row = row;
		this.#replayPending = false;
		this.#attachment = undefined;
		for (const viewer of this.#viewers) viewer.end(exitCode);
		this.#viewers.clear();
		this.#events.screenChanged(this);
		this.#poke();
	}

	/** Calls `waiter` at each output, the end and the close, until the returned function removes it. */
	watch(waiter: () => void): () => void {
		this.#waiters.add(waiter);
		return () => this.#waiters.delete(waiter);
	}

	/** Closes the terminal (its row removed): viewers go, waits end, the headless terminal is freed. Once. */
	close(): void {
		this.#let((viewer) => viewer.gone());
	}

	/** Lets the terminal go while it lives on (the host's end): viewers attach again, waits end. Once. */
	release(): void {
		this.#let((viewer) => viewer.restart());
	}

	#let(tell: (viewer: ViewerSink) => void): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#attachment = undefined;
		clearTimeout(this.#outputPause);
		for (const viewer of this.#viewers) tell(viewer);
		this.#viewers.clear();
		this.#poke();
		this.#vt.free();
	}

	/**
	 * The program printed live: `outputAt` is published now, unless one was within the last `OUTPUT_AT_MS`; then at that
	 * pause's end.
	 */
	#printed(): void {
		this.#outputSince = true;
		if (this.#outputPause !== undefined) return;
		this.#outputSince = false;
		this.#outputAt = epochNow();
		this.#events.screenChanged(this);
		this.#outputPause = setTimeout(() => {
			this.#outputPause = undefined;
			if (this.#outputSince && !this.#closed) this.#printed();
		}, OUTPUT_AT_MS);
	}

	#poke(): void {
		for (const waiter of this.#waiters) waiter();
	}

	#newVt(cols: number, rows: number): VtTerminal {
		return this.#ghostty.terminal({
			cols,
			rows,
			scrollback: SCROLLBACK,
			colors: colorsOf(this.#palette),
			colorScheme: () => this.#palette.scheme,
			// The program's queries are answered here, never by a page; a replayed one was answered long ago.
			onReply: (bytes) => {
				if (!this.#replaying) this.#attachment?.write(bytes);
			},
		});
	}
}

/** A palette as the headless terminal takes it: its foreground, background, cursor and 16 ANSI colours. */
function colorsOf({ foreground, background, cursor, ansi }: TerminalPalette): Colors {
	return { foreground, background, cursor, palette: ansi };
}

/**
 * How an attachment starts: continuing the headless terminal (after a lost connection, nothing skipped) or on a fresh
 * one (after a restart, a reload or a gap), at the size the machine has; its first output byte at `from` (what the
 * machine still has), and live (no replay) from `liveFrom`.
 */
export type Attach = {
	readonly kind: "continued" | "fresh";
	readonly from: number;
	readonly liveFrom: number;
	readonly cols: number;
	readonly rows: number;
};
