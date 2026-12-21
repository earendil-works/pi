// One slot's body streamed through the server (`streamed-upload.ts`), ported from p2's tests with it: the target reads
// the chunks as they arrive, each taken before the next is sent; a target that answers without the body is ready at
// once; an upload whose worker stops sending is dropped after its idle time, the target's read failing.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { PutBatchResult, SyncBody } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { StreamedUpload } from "../streamed-upload.ts";

/** A remote that reads the whole body, then answers `created` with what it read. */
function reader(read: Uint8Array[]): (body: SyncBody) => Promise<PutBatchResult> {
	return async (body) => {
		for await (const chunk of body) read.push(chunk);
		return { type: "created" };
	};
}

test("streams the chunks to the remote in order, each taken before the next is sent", async () => {
	const read: Uint8Array[] = [];
	const upload = new StreamedUpload(ids.session("s1"), reader(read));
	await upload.ready;
	assert.equal(upload.answered, false, "the remote asked for the body");
	for (const value of [1, 2, 3]) {
		await upload.push(new Uint8Array([value]));
		assert.equal(read.length, value, "the remote took the chunk before push resolved");
	}
	assert.deepEqual(await upload.end(), { type: "created" });
	assert.deepEqual(
		read.map((chunk) => chunk[0]),
		[1, 2, 3],
	);
});

test("a remote that answers without the body is ready at once, answered", async () => {
	const upload = new StreamedUpload(ids.session("s1"), async () => {
		// As a remote whose slot is taken: it looks first, and never reads the body.
		await new Promise((resolve) => setTimeout(resolve, 20));
		return { type: "exists", to: 7, device: "other" };
	});
	await upload.ready;
	assert.equal(upload.answered, true);
	assert.deepEqual(await upload.result, { type: "exists", to: 7, device: "other" });
});

test("an upload whose worker stops sending is dropped: the remote's read fails", async () => {
	const read: Uint8Array[] = [];
	const upload = new StreamedUpload(ids.session("s1"), reader(read));
	await upload.ready;
	let dropped = false;
	upload.watch(() => {
		dropped = true;
		upload.abort();
	}, 30);
	await upload.push(new Uint8Array([1]));
	// No more chunks: after the idle time the upload is dropped and the remote's read rejects. The idle timer is unref'd
	// (it never holds a stopping server open); a server keeps the process alive meanwhile, this timer does here.
	const alive = setInterval(() => {}, 10);
	try {
		await assert.rejects(upload.result, /aborted/);
	} finally {
		clearInterval(alive);
	}
	assert.equal(dropped, true);
	assert.equal(read.length, 1);
});
