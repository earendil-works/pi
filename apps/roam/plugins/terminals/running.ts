// One terminal as the server holds it while its row exists, around its headless terminal (libghostty-vt).
// Output arrives at the machine's absolute offsets: bytes before what it has are dropped (a reattach repeats them), a
// gap is skipped. Bytes that only replay what the machine kept from before the attachment (after a restart or a reload)
// draw the screen but never make the headless terminal answer the program: those queries were answered long ago.
// The viewer whose person typed last drives it: its page sizes the terminal to its box, every other page shows the
// terminal at the driver's size. A viewer alone at the terminal whose person has Use drives it too, typing or not (a
// reload, a dragged split follow the one page there); attaching beside another never drives, so opening a terminal on
// a phone doesn't reflow a desktop's. A watcher (Read alone) never drives: its input never comes.
// Each drive has a number of its own, which the driver's resizes name: one a page asked while it drove, landing after
// someone else typed, resizes nothing (the socket and the resize call race on separate connections).

import { type EpochMs, epochNow, NO_TIME } from "@earendil-works/pi-roam/v1";
import type { RemoteTerminal } from "@earendil-works/pi-roam/v1/server";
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
	/** This viewer drives the terminal now, as drive `drive` (its person typed last), or no longer (`undefined`). */
	driving(drive: number | undefined): void;
	/** Whether its person has Use on the terminal's machine (fixed for the viewer: another access is another socket). */
	readonly uses: boolean;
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
	/** The viewer whose person typed last, while it is attached, and its drive (see the file's head). */
	#driver: { readonly viewer: ViewerSink; readonly drive: number } | undefined;
	/** The drives so far: the next one's number is one more. */
	#drives = 0;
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
		this.#letViewers((viewer) => viewer.end(exitCode));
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

	/** A viewer's person's input: that viewer drives the terminal from now on, in a drive of its own (the file's head). */
	input(viewer: ViewerSink, bytes: Uint8Array): void {
		if (this.#closed || this.ended) return;
		if (this.#driver?.viewer !== viewer) this.#drive(viewer);
		this.write(bytes);
	}

	/** Resizes the terminal for drive `drive`, only while it is the current one (see the file's head). */
	resizeFor(drive: number, cols: number, rows: number): void {
		if (this.#driver?.drive === drive) this.resize(cols, rows);
	}

	/**
	 * Resizes the terminal (the last resize wins); every viewer hears the new size, the one that asked included. An ended
	 * program's final screen keeps its size.
	 */
	resize(cols: number, rows: number): void {
		if (this.#closed || this.ended || (this.#vt.cols === cols && this.#vt.rows === rows)) return;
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

	/** Adds a viewer; it gets the screen first (`resync`, its own business); alone, it drives (see the file's head). */
	addViewer(viewer: ViewerSink): void {
		this.#viewers.add(viewer);
		this.#driveAlone();
	}

	/** Removes a viewer (a driver among them: nobody drives until someone types, or one is left alone). */
	removeViewer(viewer: ViewerSink): void {
		this.#viewers.delete(viewer);
		if (this.#driver?.viewer === viewer) this.#driver = undefined;
		this.#driveAlone();
	}

	/** `viewer` drives the terminal from now on, in a drive of its own; the driver before hears it no longer does. */
	#drive(viewer: ViewerSink): void {
		this.#driver?.viewer.driving(undefined);
		this.#driver = { viewer, drive: ++this.#drives };
		viewer.driving(this.#driver.drive);
	}

	/** While nobody drives, the one viewer at a running terminal drives it if its person has Use. */
	#driveAlone(): void {
		if (this.#driver !== undefined || this.#closed || this.ended || this.#viewers.size !== 1) return;
		const [alone] = this.#viewers;
		if (alone?.uses) this.#drive(alone);
	}

	/** The program ended with `exitCode` (`null`: unknown): viewers go, waits end. */
	end(exitCode: number | null, row: StoredTerminal): void {
		this.row = row;
		this.#replayPending = false;
		this.#attachment = undefined;
		this.#letViewers((viewer) => viewer.end(exitCode));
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
		this.#letViewers(tell);
		this.#poke();
		this.#vt.free();
	}

	/** Tells every viewer `tell` and lets them all go: nobody drives. */
	#letViewers(tell: (viewer: ViewerSink) => void): void {
		for (const viewer of this.#viewers) tell(viewer);
		this.#viewers.clear();
		this.#driver = undefined;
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
