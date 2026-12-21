// One terminal shown on the page: its attach socket feeding a libghostty-vt terminal drawn into DOM rows. Each socket
// starts with a snapshot, which makes the terminal anew. The page's terminal never answers the program: the server's
// own terminal does. A person with Use on its machine types into it and gives it the page's colours
// (`Terminals.theme`); one who may only watch (Read) sends nothing (the server would drop their keys, and refuses
// their calls). The terminal has one size, the driving page's (its person typed last, or it is the only page there and
// its person has Use: the server says which): that page sizes it to its box (`Terminals.resize`, naming its drive) as
// its box changes; the footer's Fit sizes it to its page's box once. A page whose person types takes the terminal to
// its box first: its input waits for that resize's answer, so the program gets the new size before the keys, never in
// the middle of a line (a shell can lose a line it was given then). The page's terminal takes a size only from the
// server's stream, so it never shows a size the server didn't take. A page whose box the size doesn't fit shows it
// scaled down; attaching beside another page never resizes it. A watcher's terminal is drawn whole at the program's
// size: where that is larger than the box, the screen pans (`data-pans`: the browser scrolls it, the wheel and fingers
// its own, not the scrollback).

import type { ConnectionState, Context } from "@earendil-works/pi-roam/v1";
import type { Action } from "@earendil-works/pi-roam/v1/web";
import { AttachSocket } from "./attach-socket.ts";
import type { Colors, Ghostty, KeyInput, VtTerminal } from "./ghostty.ts";
import { ghosttyOf } from "./ghostty-module.ts";
import { KeyboardInput } from "./keyboard-input.ts";
import { type Applied, OutputPump } from "./output-pump.ts";
import type { ResizeBy, TerminalAccess } from "./own.ts";
import { PointerInput } from "./pointer-input.ts";
import { Screen } from "./screen.ts";
import { SelectionHold } from "./selection-hold.ts";
import type { ServerMessage } from "./socket-protocol.ts";
import { type PageColors, type TerminalPalette, terminalPalette } from "./terminal-palette.ts";
import { pageColorsOf, watchTheme } from "./terminal-theme.ts";
import type { StickyModifiers } from "./typed-change.ts";

/** A terminal's size in cells. */
type Cells = { readonly cols: number; readonly rows: number };

/** A resize this page asks for: the size, and as whom (its drive, or a Fit). */
type Resize = { readonly size: Cells; readonly by: ResizeBy };

/**
 * What a terminal view hands its session: the person's access, the terminal's attach, resize and colours, its
 * elements, the key row, the state shown and where Fit is offered.
 */
export type TerminalSessionOptions = {
	readonly access: TerminalAccess;
	/** A fresh single-use address of the terminal's attach socket (`Terminals.attach`). */
	readonly attach: (context: Context) => Promise<{ readonly url: string }>;
	/** The view's latest `useAction` `overlap`, through which each attach, resize and theme is asked. */
	readonly runOf: () => Action["overlap"];
	/** The screen with the field: it takes the pointer. */
	readonly area: HTMLElement;
	/** Where the rows are drawn, in the terminal's font. */
	readonly content: HTMLElement;
	readonly field: HTMLTextAreaElement;
	/** The key row's sticky modifiers; asking takes them. */
	readonly modifiers: () => StickyModifiers;
	/** Whether a command takes a key pressed in the field (the view's `useCommandTakes`). */
	readonly takes: (event: KeyboardEvent) => boolean;
	/** `Terminals.resize` of the terminal. */
	readonly resize: (size: Cells, by: ResizeBy, context: Context) => Promise<unknown>;
	/** `Terminals.theme` of the terminal. */
	readonly theme: (colors: PageColors, context: Context) => Promise<unknown>;
	/**
	 * Offers Fit while the terminal's size isn't this page's box (Use only): what sizes it to the box; none once it
	 * fits.
	 */
	readonly offerFit: (fit: (() => void) | undefined) => void;
	/** The connection as the view shows it: `connected` once the socket's snapshot is in the terminal. */
	readonly onState: (state: ConnectionState) => void;
	/**
	 * The terminal can't be shown, for good: libghostty-vt didn't load (nothing can draw it), or its attach was refused
	 * (no access to its machine, the terminal gone). The session stopped connecting.
	 */
	readonly onFailed: (error: unknown) => void;
};

/** A resize the footer's Fit asks for, and a page that doesn't drive before its input (the server always applies it). */
const FIT: ResizeBy = { kind: "fit" };

/** Lines of scrollback the page's terminal keeps. */
const SCROLLBACK = 10_000;

/** One terminal on the page, from `start` until `stop`. */
export class TerminalSession {
	readonly #options: TerminalSessionOptions;
	readonly #screen: Screen;
	readonly #socket: AttachSocket;
	readonly #pump: OutputPump;
	readonly #keyboard: KeyboardInput;
	readonly #pointer: PointerInput;
	readonly #hold: SelectionHold;
	readonly #resize: ResizeObserver;
	readonly #stops: (() => void)[] = [];
	#ghostty: Ghostty | undefined;
	/** The page's colours where the terminal is drawn, and the terminal's palette over them (`#readColors`). */
	#page: PageColors;
	#palette: TerminalPalette;
	#vt: VtTerminal | undefined;
	/** The size of the snapshot the next binary frame carries (after the server's `snapshot`). */
	#snapshot: { readonly cols: number; readonly rows: number } | undefined;
	/** The socket's state, and whether its snapshot is in the terminal: only then is the terminal live (keys encode). */
	#socketState: ConnectionState = "connecting";
	#snapshotted = false;
	/** A snapshot's bytes are being parsed (between its reset and its end). */
	#restoring = false;
	#frame = 0;
	/** The next draw draws every row (after a snapshot, a resize, a release). */
	#full = false;
	/** This page's drive while it drives the terminal's size (see the file's head). */
	#drive: number | undefined;
	/** The cells this view's box holds, as last measured (its box changes tell, `#boxChanged`). */
	#box: Cells | undefined;
	/** The resize asked and not answered yet, and the one to ask once it is: one at a time, so they land in order. */
	#asking: Resize | undefined;
	#nextResize: Resize | undefined;
	/**
	 * The last resize answered, until the server's stream gives a size: the page's terminal may still show an older one
	 * (the stream and the call's answer come on separate connections), so a box change compares against this.
	 */
	#asked: Resize | undefined;
	/** Input held while a resize is out, sent once the resizes are answered (see the file's head). */
	#heldInput: Uint8Array[] = [];
	/** The Fit last offered (`fit` or none), so the view hears only a change. */
	#offered: (() => void) | undefined;
	#stopped = false;

	constructor(options: TerminalSessionOptions) {
		this.#options = options;
		this.#page = pageColorsOf(options.content);
		this.#palette = terminalPalette(this.#page);
		this.#screen = new Screen(options.content);
		this.#hold = new SelectionHold(this.#screen.rows, () => this.#schedule(true));
		this.#pump = new OutputPump({
			ready: () => this.#ghostty !== undefined,
			apply: (delivered) => this.#apply(delivered),
			parsed: (bytes) => {
				if (bytes > 0) this.#socket.acknowledge(bytes);
				// A snapshot half parsed is no screen to show: drawn once it is whole.
				if (!this.#restoring) this.#draw();
			},
		});
		this.#socket = new AttachSocket(options.attach, options.runOf, {
			onBytes: (bytes) => this.#bytes(bytes),
			onMessage: (message) => this.#message(message),
			// What the last socket delivered is stale: the new one starts with a snapshot, and its counts with 0.
			onOpened: () => {
				this.#pump.drop();
				this.#snapshot = undefined;
				this.#snapshotted = false;
				// The server's driver was the last socket: this one drives once the server says so.
				this.#stopDriving();
				// Input typed at the last socket's screen goes with it; its sizes are the new snapshot's now.
				this.#heldInput = [];
				this.#asked = undefined;
				this.#sendTheme();
			},
			onState: (state) => {
				this.#socketState = state;
				// A socket gone drives nothing: its drive's number may name another page's on the host it attaches to next.
				if (state !== "connected") this.#stopDriving();
				this.#emitState();
			},
			onRefused: options.onFailed,
		});
		const send = (bytes: Uint8Array) => this.#send(bytes);
		this.#keyboard = new KeyboardInput(options.field, {
			encodeKey: (input) => this.#vt?.encodeKey(input),
			encodePaste: (text) => this.#vt?.encodePaste(text),
			send,
			modifiers: options.modifiers,
			takes: options.takes,
		});
		this.#pointer = new PointerInput(options.area, {
			vt: () => this.#vt,
			screen: this.#screen,
			content: options.content,
			input:
				options.access === "use"
					? {
							kind: "act",
							field: options.field,
							report: (bytes) => this.#report(bytes),
							hover: (bytes) => {
								if (this.#drive !== undefined) this.#report(bytes);
							},
							arrow: (code) => this.#keyboard.key({ code, key: code }),
						}
					: { kind: "watch" },
			selected: () => this.#hold.selection() !== undefined,
			pans: () => options.area.hasAttribute("data-pans"),
			scrolled: () => {
				this.#hold.release();
				this.#schedule(false);
			},
		});
		this.#resize = new ResizeObserver(() => this.#boxChanged());
	}

	/** Connects, loads libghostty-vt and starts following the box, the look and the selection. */
	start(): void {
		const { content, area } = this.#options;
		this.#screen.measure();
		this.#resize.observe(content);
		// A watcher's content keeps the program's size: the box around it is what changes.
		if (this.#options.access === "read") this.#resize.observe(area);
		this.#paint();
		this.#stops.push(
			watchTheme(() => {
				this.#readColors();
				this.#paint();
				this.#sendTheme();
			}),
		);
		const selection = () => {
			this.#keyboard.caretMoved();
			this.#hold.changed();
		};
		const copy = (event: ClipboardEvent) => this.#hold.copy(event);
		document.addEventListener("selectionchange", selection);
		area.addEventListener("copy", copy);
		this.#stops.push(() => {
			document.removeEventListener("selectionchange", selection);
			area.removeEventListener("copy", copy);
		});
		ghosttyOf(window).then(
			(ghostty) => {
				if (this.#stopped) return;
				this.#ghostty = ghostty;
				this.#pump.resume();
			},
			// Without libghostty nothing can be drawn: the socket stops, the view says why.
			(error: unknown) => {
				if (this.#stopped) return;
				this.#socket.stop();
				this.#options.onFailed(error);
			},
		);
		this.#socket.start();
	}

	/** Disconnects and lets go of everything it holds. */
	stop(): void {
		this.#stopped = true;
		this.#socket.stop();
		this.#pump.stop();
		this.#keyboard.stop();
		this.#pointer.stop();
		this.#hold.stop();
		this.#resize.disconnect();
		for (const stop of this.#stops) stop();
		cancelAnimationFrame(this.#frame);
		this.#vt?.free();
		this.#vt = undefined;
		this.#screen.clear();
		// The footer's Fit goes with the session that offered it.
		if (this.#offered !== undefined) this.#options.offerFit(undefined);
		this.#offered = undefined;
	}

	/** Whether the field is under a finger for the browser's Paste menu (a tap then doesn't refocus it). */
	get menu(): boolean {
		return this.#pointer.menu;
	}

	/** A key from the key row. */
	key(input: KeyInput): void {
		this.#keyboard.key(input);
	}

	/** Pasted text. */
	paste(text: string): void {
		this.#keyboard.paste(text);
	}

	/** Fit: the terminal takes this page's box, once (the driving page's box changes take it back). A property. */
	readonly fit = (): void => {
		if (this.#box !== undefined) this.#sizeTo(this.#box, FIT);
	};

	/** A binary frame: the snapshot announced last, else output. */
	#bytes(bytes: Uint8Array): void {
		const snapshot = this.#snapshot;
		this.#snapshot = undefined;
		this.#pump.push(snapshot === undefined ? { kind: "bytes", bytes } : { kind: "snapshot", ...snapshot, bytes });
	}

	#message(message: ServerMessage): void {
		switch (message.type) {
			case "snapshot":
				// The snapshot replaces what is queued: dropped, but delivered, so acknowledged.
				this.#socket.acknowledge(this.#pump.drop());
				this.#snapshot = { cols: message.cols, rows: message.rows };
				return;
			case "size":
				this.#pump.push({ kind: "size", cols: message.cols, rows: message.rows });
				return;
			case "driving":
				if (message.drive === null) this.#stopDriving();
				else {
					this.#drive = message.drive;
					this.#driveToBox();
				}
				return;
			case "ended":
			case "ping":
				// The pane shows an ended terminal from its row; the socket stops reconnecting by itself.
				return;
		}
	}

	/** Puts one applied step into the page's terminal (a snapshot's parts in order: reset, its bytes, restored). */
	#apply(applied: Applied): void {
		const ghostty = this.#ghostty!;
		switch (applied.kind) {
			case "reset":
				// A snapshot carries the server's size, as `size` does.
				this.#asked = undefined;
				this.#vt?.free();
				this.#vt = ghostty.terminal({
					cols: applied.cols,
					rows: applied.rows,
					scrollback: SCROLLBACK,
					colors: colorsOf(this.#palette),
				});
				// A selection in the last terminal's rows must not keep this one from being drawn.
				this.#hold.release();
				this.#restoring = true;
				return;
			case "restored":
				this.#restoring = false;
				this.#full = true;
				this.#snapshotted = true;
				this.#emitState();
				// Shown at the terminal's size (attaching beside another page never resizes it), scaled if this box doesn't
				// hold it; a page alone there drives and takes it to its box.
				queueMicrotask(() => this.#boxChanged());
				return;
			case "size": {
				const vt = this.#vt;
				// The server's size now: what this page asked is what it shows, or someone's since.
				this.#asked = undefined;
				if (vt === undefined || (vt.cols === applied.cols && vt.rows === applied.rows)) return;
				const { cell } = this.#screen;
				vt.resize(applied.cols, applied.rows, cell.width, cell.height);
				this.#full = true;
				if (this.#options.access === "read") this.#fitWatched(vt);
				else this.#showScale();
				return;
			}
			case "bytes":
				this.#vt?.write(applied.bytes);
				return;
		}
	}

	/** Reads the page's colours where the terminal is drawn again (the theme changed), and their palette. */
	#readColors(): void {
		this.#page = pageColorsOf(this.#options.content);
		this.#palette = terminalPalette(this.#page);
	}

	/**
	 * Paints the terminal in its palette: its own colours (the ANSI ones a program names, its default text and
	 * background, the cursor), and the screen's CSS ones for the cells in the default colours and for a selection.
	 */
	#paint(): void {
		const style = this.#options.area.style;
		style.setProperty("--term-fg", hex(this.#palette.foreground));
		style.setProperty("--term-bg", hex(this.#palette.background));
		style.setProperty("--term-selection", hex(this.#palette.selection));
		this.#vt?.setColors(colorsOf(this.#palette));
		this.#schedule(true);
	}

	/**
	 * Tells the server the page's colours (it derives the same palette, its scheme too, answering colour queries), for a
	 * person with Use. Its answer changes nothing here: a refusal (Use withdrawn meanwhile) only leaves the colours.
	 */
	#sendTheme(): void {
		if (this.#options.access !== "use") return;
		const page = this.#page;
		void this.#options.runOf()((ctx) => this.#options.theme(page, ctx));
	}

	/** Tells the view the state: connected once the socket is open and its snapshot is in the terminal. */
	#emitState(): void {
		const ready = this.#socketState !== "connected" || this.#snapshotted;
		this.#options.onState(ready ? this.#socketState : "connecting");
	}

	/**
	 * Sends input to the program: the screen goes back to the bottom, as a terminal's does, and a fling stops. The
	 * terminal takes this page's box first (as its drive, else as a Fit: the server makes this page the driver at the
	 * input), the input held until the resizes are answered (see the file's head). Only once this socket's snapshot is
	 * in: before it, the page's terminal is the last socket's, its modes maybe not the program's now.
	 */
	#send(bytes: Uint8Array): void {
		if (!this.#live()) return;
		this.#pointer.stopFling();
		this.#hold.release();
		this.#vt?.scroll("bottom");
		this.#schedule(false);
		if (this.#box !== undefined) this.#sizeTo(this.#box, this.#drive === undefined ? FIT : driveBy(this.#drive));
		this.#out(bytes);
	}

	/**
	 * Sends a mouse report: at the terminal's size now, never resizing first (it is encoded on the grid shown, which a
	 * resize would move), behind input held for a resize.
	 */
	#report(bytes: Uint8Array): void {
		if (this.#live()) this.#out(bytes);
	}

	/** Whether input may go: the person has Use, the socket is open and its snapshot is in (see `#send`). */
	#live(): boolean {
		return this.#options.access === "use" && this.#socket.open && this.#snapshotted;
	}

	/** Sends `bytes` now, or after the resizes out are answered, in order. */
	#out(bytes: Uint8Array): void {
		if (this.#asking === undefined && this.#nextResize === undefined) this.#socket.send(bytes);
		else this.#heldInput.push(bytes);
	}

	/**
	 * The box changed (or the terminal's screen came): a driving page sizes the terminal to it, a page with Use shows the
	 * scale, a watcher's pans (`#fitWatched`). Only a box that changed drives: a new screen at the same box (a resync)
	 * takes back no size another person's Fit gave the terminal.
	 */
	#boxChanged(): void {
		const vt = this.#vt;
		if (vt === undefined || this.#stopped) return;
		if (this.#options.access === "read") {
			this.#fitWatched(vt);
			return;
		}
		// A view not shown (the phone's other view, a pane's tab behind another) has no box: the program keeps its size.
		const { content } = this.#options;
		if (content.clientWidth === 0 || content.clientHeight === 0) return;
		this.#measure();
		const before = this.#box;
		const box = this.#screen.size();
		this.#box = box;
		if (before === undefined || !sameCells(before, box)) this.#driveToBox();
		this.#showScale();
	}

	/** A watcher's content at the program's size (`vt`'s), and whether its box pans over it (`data-pans`). */
	#fitWatched(vt: VtTerminal): void {
		const { content, area } = this.#options;
		this.#measure();
		content.style.setProperty("--term-cols", String(vt.cols));
		content.style.setProperty("--term-rows", String(vt.rows));
		area.toggleAttribute("data-pans", area.scrollWidth > area.clientWidth || area.scrollHeight > area.clientHeight);
	}

	/** Measures the cell as the font draws it now (a web font may have come in since): drawn anew if it changed. */
	#measure(): void {
		const before = this.#screen.cell;
		this.#screen.measure();
		if (this.#screen.cell.width !== before.width || this.#screen.cell.height !== before.height) this.#schedule(true);
	}

	/** While this page drives, the terminal takes its box. */
	#driveToBox(): void {
		if (this.#drive !== undefined && this.#box !== undefined) this.#sizeTo(this.#box, driveBy(this.#drive));
	}

	/** This page drives no more: a resize still to ask for its drive goes with it. */
	#stopDriving(): void {
		this.#drive = undefined;
		if (this.#nextResize?.by.kind === "drive") this.#nextResize = undefined;
	}

	/**
	 * Asks the server for `size`, unless the terminal has it or will: the latest resize this page asked that still holds
	 * (`#holds`), else the page's terminal's size. The latest waits for the one out.
	 */
	#sizeTo(size: Cells, by: ResizeBy): void {
		const vt = this.#vt;
		if (vt === undefined || this.#options.access !== "use") return;
		const latest = [this.#nextResize, this.#asking, this.#asked].find((resize) => resize !== undefined);
		const now = latest !== undefined && this.#holds(latest) ? latest.size : { cols: vt.cols, rows: vt.rows };
		if (sameCells(now, size)) return;
		this.#nextResize = { size, by };
		this.#askResize();
	}

	/** Whether the server takes (or took) `resize`: a Fit always, a drive's only while that drive is this page's. */
	#holds(resize: Resize): boolean {
		return resize.by.kind === "fit" || resize.by.drive === this.#drive;
	}

	/**
	 * Asks for the resize waiting (`#nextResize`) unless one is out; each answer asks for the next, and the last one's
	 * sends the input held meanwhile. A refused one (Use withdrawn meanwhile) or one for a drive that ended changes
	 * nothing here: the page's terminal follows the server's `size` alone.
	 */
	#askResize(): void {
		const next = this.#nextResize;
		if (this.#asking !== undefined || this.#stopped) return;
		if (next === undefined) {
			for (const bytes of this.#heldInput.splice(0)) this.#socket.send(bytes);
			this.#showScale();
			return;
		}
		this.#asking = next;
		this.#nextResize = undefined;
		void this.#options
			.runOf()((ctx) => this.#options.resize(next.size, next.by, ctx))
			.then(() => {
				this.#asking = undefined;
				this.#asked = next;
				this.#askResize();
			});
	}

	/**
	 * Scales the screen down to this box when the terminal's size doesn't fit it (drawn again: the cursor, the field and
	 * the scrollbar follow the scale), and offers Fit while they differ: not while a resize of this page's is out, and
	 * against the size it was answered until the server's stream gives it (a driver's own box change offers none on its
	 * way).
	 */
	#showScale(): void {
		const vt = this.#vt;
		const box = this.#box;
		if (vt === undefined || box === undefined) return;
		if (this.#screen.scaleTo(vt.cols, vt.rows)) this.#schedule(false);
		const resizing = this.#asking !== undefined || this.#nextResize !== undefined;
		const asked = this.#asked;
		const size = asked !== undefined && this.#holds(asked) ? asked.size : vt;
		const offer = resizing || sameCells(box, size) ? undefined : this.fit;
		if (offer === this.#offered) return;
		this.#offered = offer;
		this.#options.offerFit(offer);
	}

	#schedule(all: boolean): void {
		if (all) this.#full = true;
		if (this.#frame !== 0) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.#draw();
		});
	}

	/** Draws what changed (everything after `#full`); nothing while a selection holds the rows. */
	#draw(): void {
		const vt = this.#vt;
		// libghostty keeps the changes until the next frame, so a release draws everything that arrived meanwhile.
		if (vt === undefined || this.#hold.held) return;
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		const all = this.#full;
		this.#full = false;
		const field = this.#options.field;
		this.#screen.draw(vt.frame(all), vt, (left, top) => {
			// An input method's popup appears where the text goes.
			if (!this.#pointer.menu) field.style.transform = `translate(${left}px, ${top}px)`;
		});
	}
}

/** `palette` as libghostty's terminal colours. */
function colorsOf(palette: TerminalPalette): Colors {
	return {
		foreground: palette.foreground,
		background: palette.background,
		cursor: palette.cursor,
		palette: palette.ansi,
	};
}

/** 0xRRGGBB as CSS. */
function hex(color: number): string {
	return `#${color.toString(16).padStart(6, "0")}`;
}

/** Whether `a` and `b` are the same size. */
function sameCells(a: Cells, b: Cells): boolean {
	return a.cols === b.cols && a.rows === b.rows;
}

/** A resize as drive `drive`. */
function driveBy(drive: number): ResizeBy {
	return { kind: "drive", drive };
}
