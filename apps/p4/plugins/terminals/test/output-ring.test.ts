// A terminal's output ring (`output-ring.ts`). Pins: bytes are read back from any absolute offset; the oldest go once
// it is full, counted as skipped; a chunk larger than the ring keeps its newest bytes; a jump ahead (output the server
// never got) skips everything before it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OutputRing } from "../output-ring.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);

describe("the output ring", () => {
	it("reads back from any offset, the oldest gone once full, counted as skipped", () => {
		const ring = new OutputRing(8);
		ring.append(bytes("abcdef"));
		assert.equal(text(ring.since(2).bytes), "cdef");
		ring.append(bytes("ghij"));
		assert.deepEqual([ring.start, ring.end], [2, 10]);
		const { bytes: kept, skipped } = ring.since(0);
		assert.deepEqual([text(kept), skipped], ["cdefghij", 2]);
	});

	it("keeps the newest bytes of a chunk larger than itself", () => {
		const ring = new OutputRing(4);
		ring.append(bytes("abcdefg"));
		assert.deepEqual([text(ring.since(0).bytes), ring.since(0).skipped, ring.end], ["defg", 3, 7]);
	});

	it("skips everything before a jump ahead", () => {
		const ring = new OutputRing(8);
		ring.append(bytes("abc"));
		ring.skipTo(10);
		ring.append(bytes("xy"));
		assert.deepEqual([text(ring.since(0).bytes), ring.since(0).skipped, ring.end], ["xy", 10, 12]);
	});
});
