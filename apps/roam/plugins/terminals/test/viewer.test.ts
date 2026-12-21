// A page attached to a terminal (`viewer.ts`) over a stand-in socket, on a real headless terminal (`running.ts`). Pins:
// the screen first (`snapshot`, then its bytes), then live output; past `OUTPUT_WINDOW` unacknowledged it gets none
// until it catches up, then a fresh snapshot instead of what it missed; input reaches the program, and a page's text is
// never a resize; a resize sizes the terminal and every viewer hears the size; a malformed message is ignored; an ended
// program ends the socket, its final screen keeping its size; a viewer with Read alone watches: its keys are dropped,
// its acknowledgements kept, and it never drives; the page whose person typed last drives the terminal in a drive of
// its own, and hears when it no longer does, and so does one left alone at it whose person has Use; a socket that began
// to close (as `ws` closes: frames still come until the close event) takes no key and no drive; a resize for an
// earlier drive changes nothing; a running terminal publishes when its program last printed live, at most once a
// second; the headless terminal answers colour queries with the palette made from the latest page's colours.

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { afterEach, describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import type { RemoteTerminal, WebSocketHandle } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { TerminalId } from "../contract.ts";
import { Ghostty } from "../ghostty.ts";
import type { TerminalAccess } from "../own.ts";
import { RunningTerminal } from "../running.ts";
import { CLOSE_ACCESS, CLOSE_ENDED, OUTPUT_WINDOW } from "../socket-protocol.ts";
import type { StoredTerminal } from "../store.ts";
import { terminalPalette } from "../terminal-palette.ts";
import { Viewer } from "../viewer.ts";

/** The plugin's wasm. */
const ghostty = await Ghostty.load(await readFile(new URL("../vendor/ghostty/ghostty-vt.wasm", import.meta.url)));

/** Every socket a case made: closed after it, so no viewer's ping outlives it. */
const sockets: Socket[] = [];

afterEach(() => {
	for (const socket of sockets.splice(0)) if (socket.closed === undefined) socket.close(1000);
});

/** A socket as `ws` gives one, recording what the viewer sends. */
class Socket extends EventEmitter {
	readonly OPEN = 1;
	readyState = 1;
	bufferedAmount = 0;
	readonly texts: unknown[] = [];
	readonly frames: Uint8Array[] = [];
	closed: number | undefined;
	constructor() {
		super();
		sockets.push(this);
	}
	send(data: string | Uint8Array): void {
		if (typeof data === "string") this.texts.push(JSON.parse(data));
		else this.frames.push(data);
	}
	close(code: number): void {
		this.closed = code;
		this.readyState = 3;
		this.emit("close");
	}
	terminate(): void {
		this.close(1006);
	}
	/** The page sends `message` as text. */
	page(message: unknown): void {
		this.emit("message", Buffer.from(JSON.stringify(message)), false);
	}
}

/**
 * A socket that closes as `ws` closes one: `close` makes it closing at once and its close event comes later, so frames
 * the page sent before can still arrive in between (`deliverClose` ends it).
 */
class ClosingSocket extends Socket {
	override close(code: number): void {
		if (this.closed !== undefined) return;
		this.closed = code;
		this.readyState = 2;
	}
	/** The close completes: the close event. */
	deliverClose(): void {
		this.readyState = 3;
		this.emit("close");
	}
}

/** The colour an OSC colour report (`…;rgb:rrrr/gggg/bbbb`) names, as 0xRRGGBB (each channel's high byte). */
function colourOf(report: string): number {
	const [r, g, b] = /rgb:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)/i.exec(report)?.slice(1) ?? [];
	const channel = (hex: string | undefined) => Number.parseInt((hex ?? "").slice(0, 2), 16);
	return (channel(r) << 16) | (channel(g) << 8) | channel(b);
}

/** A kept terminal as the machine gives one, recording input and sizes. */
function remote() {
	const written: string[] = [];
	const sizes: [number, number][] = [];
	const terminal = {
		write: (data: Uint8Array | string) =>
			written.push(typeof data === "string" ? data : new TextDecoder().decode(data)),
		resize: (cols: number, rows: number) => sizes.push([cols, rows]),
	} as unknown as RemoteTerminal;
	return { terminal, written, sizes };
}

const ROW: StoredTerminal = {
	session: ids.session("s"),
	terminal: "t" as TerminalId,
	number: 1,
	name: "",
	location: { machine: ids.thing("m", MachineV1), folder: ids.folder("/") },
	opener: { kind: "person", person: ids.person("ann") },
	openedAt: ids.epochMs(1),
	run: { kind: "running" },
	kept: "k",
	readAt: 0,
};

/** A viewer of `running` with `access` on a stand-in socket (`socket`, else a new one that closes at once). */
function viewerOf<S extends Socket>(
	running: RunningTerminal,
	access: TerminalAccess,
	socket: S = new Socket() as S,
): S {
	// A stand-in with the members the viewer uses.
	new Viewer(socket as unknown as WebSocketHandle, running, access).start();
	return socket;
}

/** A running terminal attached to a stand-in machine, and a viewer with `access` on a stand-in socket. */
function attached(access: TerminalAccess = "use") {
	const running = new RunningTerminal(ROW, { cols: 80, rows: 24 }, ghostty, { screenChanged: () => {} });
	const machine = remote();
	running.attached(machine.terminal, { kind: "continued", from: 0, liveFrom: 0, cols: 80, rows: 24 });
	return { running, machine, socket: viewerOf(running, access) };
}

/** The drives the `driving` messages `socket` got told, in order (`null`: it drives no more). */
function driving(socket: Socket): (number | null)[] {
	return socket.texts.flatMap((text) => {
		const message = text as { readonly type: string; readonly drive?: number | null };
		return message.type === "driving" && message.drive !== undefined ? [message.drive] : [];
	});
}

describe("a viewer", () => {
	it("gets the screen first, then live output", () => {
		const { running, socket } = attached();
		running.output(new TextEncoder().encode("hello"), 0);
		assert.deepEqual(socket.texts[0], { type: "snapshot", cols: 80, rows: 24 });
		assert.equal(new TextDecoder().decode(socket.frames.at(-1)), "hello");
	});

	it("gets no output past the window until it catches up, then a fresh snapshot", () => {
		const { running, socket } = attached();
		const chunk = new Uint8Array(64 * 1024).fill(0x61);
		let offset = 0;
		for (let at = 0; at < 6; at++) {
			running.output(chunk, offset);
			offset += chunk.length;
		}
		const sent = socket.frames.length;
		assert.ok(sent - 1 <= OUTPUT_WINDOW / chunk.length + 1, "stopped near the window");
		running.output(chunk, offset);
		assert.equal(socket.frames.length, sent, "nothing more while behind");
		socket.page({ type: "ack", bytes: 6 * chunk.length });
		assert.deepEqual(socket.texts.at(-1), { type: "snapshot", cols: 80, rows: 24 });
	});

	it("passes input to the program, never a resize in text, and ignores a malformed message", () => {
		const { machine, socket } = attached();
		socket.emit("message", Buffer.from("ls\r"), true);
		socket.page({ type: "resize", cols: 100, rows: 30 });
		socket.emit("message", Buffer.from("{nope"), false);
		assert.deepEqual(machine.written, ["ls\r"]);
		assert.deepEqual(machine.sizes, []);
	});

	it("sizes the terminal on a resize; every viewer hears the size", () => {
		const { running, machine, socket } = attached();
		const other = viewerOf(running, "read");
		running.resize(100, 30);
		assert.deepEqual(machine.sizes, [[100, 30]]);
		assert.deepEqual(other.texts.at(-1), { type: "size", cols: 100, rows: 30 });
		assert.deepEqual(socket.texts.at(-1), { type: "size", cols: 100, rows: 30 });
	});

	// Page audit (round 2): a viewer behind when the program ended got only `ended`: the output it skipped never came.
	it("gets the final screen whole when the program ends while it is behind", () => {
		const { running, socket } = attached();
		const chunk = new Uint8Array(64 * 1024).fill(0x61);
		for (let at = 0; at < 6; at++) running.output(chunk, at * chunk.length);
		running.output(new TextEncoder().encode("bye"), 6 * chunk.length);
		const snapshots = socket.texts.filter((text) => (text as { type: string }).type === "snapshot").length;
		running.end(0, { ...ROW, run: { kind: "ended", at: ids.epochMs(2), exitCode: 0 } });
		assert.equal(
			socket.texts.filter((text) => (text as { type: string }).type === "snapshot").length,
			snapshots + 1,
			"a snapshot before the end",
		);
		assert.deepEqual(socket.texts.at(-1), { type: "ended", exitCode: 0 });
	});

	// Page audit (round 2): after a restart, an ended terminal's screen is replayed from its machine; a viewer that came
	// first got the empty screen and the end.
	it("waits, for an ended program after a restart, until its screen came back", () => {
		const ended: StoredTerminal = { ...ROW, run: { kind: "ended", at: ids.epochMs(2), exitCode: 3 } };
		const running = new RunningTerminal(ended, { cols: 80, rows: 24 }, ghostty, { screenChanged: () => {} });
		const socket = new Socket();
		new Viewer(socket as unknown as WebSocketHandle, running, "use").start();
		assert.equal(socket.closed, undefined, "not ended yet");
		running.attached(remote().terminal, { kind: "fresh", from: 0, liveFrom: 5, cols: 80, rows: 24 });
		running.output(new TextEncoder().encode("final"), 0);
		running.end(3, ended);
		assert.equal(new TextDecoder().decode(socket.frames.at(-1)), "final");
		assert.deepEqual(socket.texts.at(-1), { type: "ended", exitCode: 3 });
		assert.equal(socket.closed, CLOSE_ENDED);
	});

	it("keeps an ended program's final screen at its size: a resize after the end changes nothing", () => {
		const { running, machine, socket } = attached();
		running.end(0, { ...ROW, run: { kind: "ended", at: ids.epochMs(2), exitCode: 0 } });
		running.resize(10, 3);
		assert.deepEqual([running.vt.cols, running.vt.rows], [80, 24], "an ended terminal was resized");
		assert.deepEqual(machine.sizes, []);
		assert.equal(socket.texts.filter((text) => (text as { type: string }).type === "size").length, 0);
	});

	it("ends with the program", () => {
		const { running, socket } = attached();
		running.end(2, { ...ROW, run: { kind: "ended", at: ids.epochMs(2), exitCode: 2 } });
		assert.deepEqual(socket.texts.at(-1), { type: "ended", exitCode: 2 });
		assert.equal(socket.closed, CLOSE_ENDED);
	});
});

describe("a watching viewer (Read alone)", () => {
	it("gets the screen and live output", () => {
		const { running, socket } = attached("read");
		running.output(new TextEncoder().encode("hello"), 0);
		assert.deepEqual(socket.texts[0], { type: "snapshot", cols: 80, rows: 24 });
		assert.equal(new TextDecoder().decode(socket.frames.at(-1)), "hello");
	});

	it("drops its keys", () => {
		const { machine, socket } = attached("read");
		socket.emit("message", Buffer.from("rm -rf ~\r"), true);
		assert.deepEqual(machine.written, [], "a watcher's keys reached the program");
	});

	it("never drives, also alone at the terminal", () => {
		const { socket } = attached("read");
		assert.deepEqual(driving(socket), [], "a watcher drove the terminal");
	});

	it("keeps its acknowledgements: past the window it catches up to a fresh snapshot", () => {
		const { running, socket } = attached("read");
		const chunk = new Uint8Array(64 * 1024).fill(0x61);
		for (let at = 0; at < 6; at++) running.output(chunk, at * chunk.length);
		const sent = socket.frames.length;
		running.output(chunk, 6 * chunk.length);
		assert.equal(socket.frames.length, sent, "nothing more while behind");
		socket.page({ type: "ack", bytes: 7 * chunk.length });
		assert.deepEqual(socket.texts.at(-1), { type: "snapshot", cols: 80, rows: 24 });
	});
});

describe("who drives a terminal's size", () => {
	it("is the viewer alone at it whose person has Use; a second viewer's attaching changes nothing", () => {
		const { running, socket } = attached();
		const other = viewerOf(running, "use");
		assert.deepEqual([driving(socket), driving(other)], [[1], []]);
	});

	it("is the viewer whose person typed last, until another types", () => {
		const { running, socket } = attached();
		const other = viewerOf(running, "use");
		socket.emit("message", Buffer.from("a"), true);
		other.emit("message", Buffer.from("b"), true);
		assert.deepEqual([driving(socket), driving(other)], [[1, null], [2]]);
	});

	it("is the viewer the others left alone at the terminal", () => {
		const { running, socket } = attached();
		const other = viewerOf(running, "use");
		other.emit("message", Buffer.from("b"), true);
		other.close(1000);
		assert.deepEqual(driving(socket), [1, null, 3]);
	});

	// Review round 2 (Astra): a key in flight while a socket whose Use just went closes reached the program and drove.
	it("an in-flight key while reattaching does not take the drive back", () => {
		const { running, machine, socket } = attached();
		const leaving = viewerOf(running, "use", new ClosingSocket());
		leaving.emit("message", Buffer.from("a"), true);
		socket.emit("message", Buffer.from("b"), true);
		// Use went: the socket closes to be attached again (`followAccess`), and a key the page sent before arrives.
		leaving.close(CLOSE_ACCESS);
		leaving.emit("message", Buffer.from("rm -rf ~\r"), true);
		assert.deepEqual(machine.written, ["a", "b"], "a key on a closing socket reached the program");
		assert.deepEqual(
			[driving(leaving), driving(socket)],
			[
				[2, null],
				[1, null, 3],
			],
			"a closing socket drove",
		);
		leaving.deliverClose();
	});

	it("never hands the drive to a viewer whose socket is closing, also left alone at the terminal", () => {
		const { running, socket } = attached();
		const leaving = viewerOf(running, "use", new ClosingSocket());
		leaving.close(CLOSE_ACCESS);
		socket.close(1000);
		leaving.deliverClose();
		// Drives are numbered: the next viewer alone gets the second unless the closing socket took one.
		assert.deepEqual(driving(viewerOf(running, "use")), [2], "a closing socket took a drive");
	});

	it("takes a resize for the current drive only: one asked in an earlier drive changes nothing", () => {
		const { running, machine, socket } = attached();
		const other = viewerOf(running, "use");
		socket.emit("message", Buffer.from("a"), true);
		other.emit("message", Buffer.from("b"), true);
		running.resizeFor(1, 100, 30);
		running.resizeFor(2, 90, 20);
		assert.deepEqual(machine.sizes, [[90, 20]], "a resize of an ended drive sized the terminal");
	});
});

describe("a running terminal", () => {
	it("says when its program last printed live, at most once a second; replayed output is none", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10_000 });
		const running = new RunningTerminal(ROW, { cols: 80, rows: 24 }, ghostty, { screenChanged: () => {} });
		running.attached(remote().terminal, { kind: "fresh", from: 0, liveFrom: 4, cols: 80, rows: 24 });
		const bytes = (text: string) => new TextEncoder().encode(text);
		running.output(bytes("abcd"), 0);
		assert.equal(running.screen().outputAt, 0, "replayed");
		running.output(bytes("e"), 4);
		assert.equal(running.screen().outputAt, 10_000);
		t.mock.timers.tick(500);
		running.output(bytes("f"), 5);
		assert.equal(running.screen().outputAt, 10_000, "within the second");
		t.mock.timers.tick(500);
		assert.equal(running.screen().outputAt, 11_000, "at the second's end");
		running.close();
	});

	it("answers colour queries with the palette made from the latest page's colours", () => {
		const running = new RunningTerminal(ROW, { cols: 80, rows: 24 }, ghostty, { screenChanged: () => {} });
		const machine = remote();
		running.attached(machine.terminal, { kind: "continued", from: 0, liveFrom: 0, cols: 80, rows: 24 });
		const page = { foreground: 0x202020, background: 0xfafafa };
		running.theme(page);
		const palette = terminalPalette(page);
		running.output(new TextEncoder().encode("\x1b]4;1;?\x07\x1b]10;?\x07"), 0);
		assert.deepEqual(machine.written.map(colourOf), [palette.ansi[1], palette.foreground]);
	});

	it("drops output it has, and answers no query that replays the past", () => {
		const running = new RunningTerminal(ROW, { cols: 80, rows: 24 }, ghostty, { screenChanged: () => {} });
		const machine = remote();
		// Kept output to offset 8 replays: the cursor query in it was answered long ago.
		running.attached(machine.terminal, { kind: "fresh", from: 0, liveFrom: 8, cols: 80, rows: 24 });
		running.output(new TextEncoder().encode("ab\x1b[6ncd"), 0);
		assert.deepEqual(machine.written, []);
		running.output(new TextEncoder().encode("cd"), 6);
		assert.equal(running.ring.end, 8);
		running.output(new TextEncoder().encode("\x1b[6n"), 8);
		assert.equal(machine.written.length, 1, "a live query is answered");
	});
});
