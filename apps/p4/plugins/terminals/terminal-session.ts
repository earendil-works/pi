// One terminal shown on the page: its attach socket feeding a libghostty-vt terminal drawn into DOM rows.
// Each socket starts with a snapshot, which makes the terminal anew. Its size in cells and the page's colours are told
// to the server. The page's terminal never answers the program: the server's own terminal does. A person who may only
// watch (Read on its machine) sends nothing: no keys, no size, no colours (the server would drop them anyway). Their
// terminal keeps the program's size, drawn whole: where that is larger than the box, the screen pans (`data-pans`: the
// browser scrolls it, the wheel and fingers its own, not the scrollback).

import type { ConnectionState, Context } from "@earendil-works/p4/v1";
import type { Action } from "@earendil-works/p4/v1/web";
import { AttachSocket } from "./attach-socket.ts";
import type { Colors, Ghostty, KeyInput, VtTerminal } from "./ghostty.ts";
import { ghosttyOf } from "./ghostty-module.ts";
import { KeyboardInput } from "./keyboard-input.ts";
import { type Applied, OutputPump } from "./output-pump.ts";
import type { TerminalAccess } from "./own.ts";
import { PointerInput } from "./pointer-input.ts";
import { Screen } from "./screen.ts";
import { SelectionHold } from "./selection-hold.ts";
import type { ServerMessage } from "./socket-protocol.ts";
import { type PageColors, type TerminalPalette, terminalPalette } from "./terminal-palette.ts";
import { pageColorsOf, watchTheme } from "./terminal-theme.ts";
import type { StickyModifiers } from "./typed-change.ts";

/** What a terminal view hands its session: the terminal's attach, its elements, the key row and the state shown. */
export type TerminalSessionOptions = {
	readonly access: TerminalAccess;
	/** A fresh single-use address of the terminal's attach socket (`Terminals.attach`). */
	readonly attach: (context: Context) => Promise<{ readonly url: string }>;
	/** The view's latest `useAction` `overlap`, through which each attach is asked. */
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
	/** The connection as the view shows it: `connected` once the socket's snapshot is in the terminal. */
	readonly onState: (state: ConnectionState) => void;
	/**
	 * The terminal can't be shown, for good: libghostty-vt didn't load (nothing can draw it), or its attach was refused
	 * (no access to its machine, the terminal gone). The session stopped connecting.
	 */
	readonly onFailed: (error: unknown) => void;
};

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
				this.#sendTheme();
			},
			onState: (state) => {
				this.#socketState = state;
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
			field: options.field,
			send,
			arrow: (code) => this.#keyboard.key({ code, key: code }),
			selected: () => this.#hold.selection() !== undefined,
			pans: () => options.area.hasAttribute("data-pans"),
			scrolled: () => {
				this.#hold.release();
				this.#schedule(false);
			},
		});
		this.#resize = new ResizeObserver(() => this.#fit());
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
				// The terminal takes this box's size, if the server's differs.
				queueMicrotask(() => this.#fit());
				return;
			case "size": {
				const vt = this.#vt;
				// This page's own resize coming back changes nothing.
				if (vt === undefined || (vt.cols === applied.cols && vt.rows === applied.rows)) return;
				const { cell } = this.#screen;
				vt.resize(applied.cols, applied.rows, cell.width, cell.height);
				this.#full = true;
				if (this.#options.access === "read") this.#fitWatched(vt);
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

	/** Tells the server the page's colours (it derives the same palette, its scheme too, answering colour queries). */
	#sendTheme(): void {
		if (this.#options.access === "use") this.#socket.message({ type: "theme", ...this.#page });
	}

	/** Tells the view the state: connected once the socket is open and its snapshot is in the terminal. */
	#emitState(): void {
		const ready = this.#socketState !== "connected" || this.#snapshotted;
		this.#options.onState(ready ? this.#socketState : "connecting");
	}

	/**
	 * Sends input to the program: the screen goes back to the bottom, as a terminal's does, and a fling stops. Only once
	 * this socket's snapshot is in: before it, the page's terminal is the last socket's, its modes maybe not the
	 * program's now.
	 */
	#send(bytes: Uint8Array): void {
		if (this.#options.access === "read" || !this.#socket.open || !this.#snapshotted) return;
		this.#pointer.stopFling();
		this.#hold.release();
		this.#vt?.scroll("bottom");
		this.#schedule(false);
		this.#socket.send(bytes);
	}

	/**
	 * Sizes the terminal to its box; the server resizes the program's terminal, the last resize winning. A watcher's
	 * terminal keeps the program's size (`#fitWatched`).
	 */
	#fit(): void {
		const vt = this.#vt;
		if (vt === undefined || this.#stopped) return;
		if (this.#options.access === "read") {
			this.#fitWatched(vt);
			return;
		}
		// A view not shown (the phone's other view, a pane's tab behind another) has no box: the program keeps its size.
		const { content } = this.#options;
		if (content.clientWidth === 0 || content.clientHeight === 0) return;
		this.#screen.measure();
		const { cols, rows } = this.#screen.size();
		if (cols === vt.cols && rows === vt.rows) return;
		const { cell } = this.#screen;
		vt.resize(cols, rows, cell.width, cell.height);
		this.#socket.message({ type: "resize", cols, rows });
		this.#schedule(true);
	}

	/** A watcher's content at the program's size (`vt`'s), and whether its box pans over it (`data-pans`). */
	#fitWatched(vt: VtTerminal): void {
		const { content, area } = this.#options;
		// The cell as the font draws it now (a web font may have come in since the start): drawn anew if it changed.
		const before = this.#screen.cell;
		this.#screen.measure();
		if (this.#screen.cell.width !== before.width || this.#screen.cell.height !== before.height) this.#schedule(true);
		content.style.setProperty("--term-cols", String(vt.cols));
		content.style.setProperty("--term-rows", String(vt.rows));
		area.toggleAttribute("data-pans", area.scrollWidth > area.clientWidth || area.scrollHeight > area.clientHeight);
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
