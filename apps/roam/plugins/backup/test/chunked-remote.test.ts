// A worker's uploads through the relay (`chunked-remote.ts`): a slot's body crosses in appends of at most
// `CHUNK_BYTES`; a copy's name (`<session>.<copy>`) begins with its copy id; another session's name is refused before
// anything is sent.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { ChunkedRemote } from "../chunked-remote.ts";
import { CHUNK_BYTES } from "../own.ts";

/** What the relay was asked: `begin`'s arguments and every append's size. */
type Asked = { begun: unknown[]; appends: number[] };

/** A `ChunkedRemote` of session `s1` over a stand-in relay recording what it is asked. */
function chunked(): { readonly remote: ChunkedRemote; readonly asked: Asked } {
	const asked: Asked = { begun: [], appends: [] };
	// A stand-in: `ChunkedRemote` calls `begin`, `append`, `finish` and `abort` only.
	const relay = {
		begin: async (args: unknown) => {
			asked.begun.push(args);
			return { kind: "upload", upload: "u1" };
		},
		append: async ({ bytes }: { bytes: Uint8Array }) => {
			asked.appends.push(bytes.length);
			return null;
		},
		finish: async () => ({ type: "created" }),
		abort: async () => null,
	};
	const remote = new ChunkedRemote("s1", (fn, ctx) =>
		fn(relay as unknown as Parameters<typeof fn>[0], ctx as Ctx<PiRoamPrincipal>),
	);
	return { remote, asked };
}

/** A body of `size` bytes, in pieces of a third of a chunk. */
async function* body(size: number) {
	const piece = Math.floor(CHUNK_BYTES / 3);
	for (let sent = 0; sent < size; sent += piece) yield new Uint8Array(Math.min(piece, size - sent));
}

describe("a worker's upload through the relay", () => {
	it("sends the body in chunks of at most CHUNK_BYTES", async () => {
		const { remote, asked } = chunked();
		const size = 2 * CHUNK_BYTES + 5;
		assert.deepEqual(await remote.putBatch("s1", 0, 3, "d", body(size), context), { type: "created" });
		assert.deepEqual(asked.begun, [{ after: 0, to: 3 }]);
		assert.deepEqual(asked.appends, [CHUNK_BYTES, CHUNK_BYTES, 5]);
	});

	it("begins a copy's slot with its copy id, and refuses another session's name", async () => {
		const { remote, asked } = chunked();
		await remote.putBatch("s1.7f3a2c1e", 0, 3, "d", body(1), context, { archive: true });
		assert.deepEqual(asked.begun, [{ after: 0, to: 3, archive: true, copy: "7f3a2c1e" }]);
		for (const other of ["s2", "s10.7f3a2c1e"]) {
			await assert.rejects(remote.putBatch(other, 0, 3, "d", body(1), context), (error) =>
				isChordError(error, "invalid"),
			);
		}
		assert.equal(asked.begun.length, 1);
	});
});
