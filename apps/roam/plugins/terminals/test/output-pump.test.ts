// What the attach socket delivered, parsed frame by frame (`output-pump.ts`): in order, a snapshot and a resize in
// their place in the stream; a large output in slices; nothing before the terminal is ready, all of it once resumed;
// a drop answering the bytes it dropped. Animation frames are the test's own: each `frame()` runs the one asked for.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Applied, OutputPump } from "../output-pump.ts";

/** The frame callbacks asked for, run by `frame()`. */
let frames: FrameRequestCallback[] = [];

beforeEach(() => {
	frames = [];
	globalThis.requestAnimationFrame = (callback) => frames.push(callback);
	globalThis.cancelAnimationFrame = () => {};
});

afterEach(() => {
	frames = [];
});

/** Runs the frames asked for so far. */
function frame(): void {
	const now = frames;
	frames = [];
	for (const callback of now) callback(performance.now());
}

/** A pump into a log of what was applied and parsed; `ready` says whether the terminal takes output. */
function pumped(ready: { value: boolean }) {
	const applied: Applied["kind"][] = [];
	const parsed: number[] = [];
	const pump = new OutputPump({
		ready: () => ready.value,
		apply: (delivered) => applied.push(delivered.kind),
		parsed: (bytes) => parsed.push(bytes),
	});
	return { pump, applied, parsed };
}

const bytes = (length: number) => new Uint8Array(length);

describe("the output pump", () => {
	it("applies what was delivered in order, at the next frame", () => {
		const { pump, applied, parsed } = pumped({ value: true });
		pump.push({ kind: "snapshot", cols: 80, rows: 24, bytes: bytes(10) });
		pump.push({ kind: "bytes", bytes: bytes(5) });
		pump.push({ kind: "size", cols: 100, rows: 30 });
		pump.push({ kind: "bytes", bytes: bytes(1) });
		assert.deepEqual(applied, [], "nothing before the frame");
		frame();
		assert.deepEqual(applied, ["reset", "bytes", "restored", "bytes", "size", "bytes"]);
		assert.deepEqual(parsed, [16], "the bytes parsed, a resize none");
	});

	it("parses a large output in slices", () => {
		const { pump, applied } = pumped({ value: true });
		pump.push({ kind: "bytes", bytes: bytes(64 * 1024 * 3 + 1) });
		while (frames.length > 0) frame();
		assert.deepEqual(applied, ["bytes", "bytes", "bytes", "bytes"]);
	});

	// Page audit (round 2): a snapshot was written in one call, however large: the page froze on a big screen.
	it("parses a large snapshot in the same slices, its terminal made first and its end told last", () => {
		const { pump, applied, parsed } = pumped({ value: true });
		pump.push({ kind: "snapshot", cols: 80, rows: 24, bytes: bytes(64 * 1024 * 3 + 1) });
		while (frames.length > 0) frame();
		assert.deepEqual(applied, ["reset", "bytes", "bytes", "bytes", "bytes", "restored"]);
		assert.equal(
			parsed.reduce((sum, each) => sum + each, 0),
			64 * 1024 * 3 + 1,
			"each byte acknowledged once",
		);
	});

	it("waits for the terminal, then parses everything once resumed", () => {
		const ready = { value: false };
		const { pump, applied } = pumped(ready);
		pump.push({ kind: "bytes", bytes: bytes(3) });
		frame();
		assert.deepEqual(applied, []);
		ready.value = true;
		pump.resume();
		frame();
		assert.deepEqual(applied, ["bytes"]);
	});

	it("drops what is queued, answering its bytes", () => {
		const { pump, applied } = pumped({ value: true });
		pump.push({ kind: "bytes", bytes: bytes(3) });
		pump.push({ kind: "size", cols: 10, rows: 3 });
		pump.push({ kind: "snapshot", cols: 10, rows: 3, bytes: bytes(4) });
		assert.equal(pump.drop(), 7);
		frame();
		assert.deepEqual(applied, []);
	});
});
