// A transcript's pictures' URLs (`picture-urls.ts`): each picture's bytes asked of the feed once however many hold it,
// its state told to the listeners and read per grid as one array while none of its pictures changed; a picture let go
// once no one holds it after the current task (released and held again in one task: kept), its load cancelled and its
// URL released; the viewer's gallery held while it shows, so a grid that leaves takes no URL from it; a failed load
// reported failed until Retry asks for it again; `close` lets every picture go.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ImageReference } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { actionOverlap } from "../../../test/action-overlap.ts";
import { PictureUrls } from "../picture-urls.ts";

/** A picture's reference, `n` its part. */
function image(n: number): ImageReference {
	return {
		type: "image",
		mimeType: "image/png",
		ref: { kind: "entry", entry: ids.entry(1), message: 0, part: n },
		width: 4,
		height: 3,
	};
}

/** A feed whose `image` answers (or fails) when the test lets it, counting the asks. */
function feed() {
	const waiting: { resolve: (bytes: Uint8Array) => void; reject: (error: Error) => void }[] = [];
	let asked = 0;
	return {
		asked: () => asked,
		answer: () => waiting.shift()?.resolve(new Uint8Array([1, 2, 3])),
		fail: () => waiting.shift()?.reject(new Error("gone")),
		image: () => {
			asked++;
			return new Promise<Uint8Array>((resolve, reject) => waiting.push({ resolve, reject }));
		},
	};
}

/** Waits until the promises and microtasks queued so far ran. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("a transcript's pictures' URLs", () => {
	const revoked: string[] = [];
	const revoke = URL.revokeObjectURL;
	beforeEach(() => {
		revoked.length = 0;
		URL.revokeObjectURL = (url) => {
			revoked.push(url);
			revoke(url);
		};
	});
	afterEach(() => {
		URL.revokeObjectURL = revoke;
	});

	it("asks for each picture once however many hold it, and tells each loaded one with its URL and size", async () => {
		const bytes = feed();
		const urls = new PictureUrls(bytes);
		const [a, b] = [image(0), image(1)];
		const grid = [a, b];
		let told = 0;
		urls.subscribe(() => told++);
		const release = urls.hold(grid, actionOverlap);
		urls.hold([a], actionOverlap);
		assert.equal(bytes.asked(), 2, "once per picture");
		const before = urls.statesOf(grid);
		assert.equal(urls.statesOf(grid), before, "the same array while nothing changed");
		bytes.answer();
		await settle();
		assert.equal(told, 1);
		const after = urls.statesOf(grid);
		assert.notEqual(after, before);
		assert.match(after[0]?.kind === "loaded" ? after[0].src : "", /^blob:/);
		assert.deepEqual(after[0]?.kind === "loaded" ? [after[0].width, after[0].height] : [], [4, 3]);
		assert.equal(after[1]?.kind, "loading");
		release();
		urls.close();
	});

	it("lets a picture go once no one holds it after the task, not when it is held again in the same task", async () => {
		const bytes = feed();
		const urls = new PictureUrls(bytes);
		const grid = [image(0)];
		const first = urls.hold(grid, actionOverlap);
		bytes.answer();
		await settle();
		const state = urls.state(grid[0]!);
		// A grid drawn again: released and held in one commit.
		first();
		const second = urls.hold(grid, actionOverlap);
		await settle();
		assert.equal(urls.state(grid[0]!), state, "kept");
		assert.deepEqual(revoked, []);
		second();
		await settle();
		assert.deepEqual(revoked, [state.kind === "loaded" ? state.src : ""], "let go: its URL released");
		assert.equal(urls.state(grid[0]!).kind, "loading", "asked for again if held again");
		urls.close();
	});

	// Astra must 3: the list unmounting the grid of an open viewer's pictures released their URLs.
	it("keeps the open viewer's gallery after its grid left, until the viewer closes", async () => {
		const bytes = feed();
		const urls = new PictureUrls(bytes);
		const gallery = [image(0)];
		const grid = urls.hold(gallery, actionOverlap);
		bytes.answer();
		await settle();
		urls.showing(gallery, actionOverlap);
		grid();
		await settle();
		assert.deepEqual(revoked, [], "the viewer still holds it");
		urls.closeGallery();
		await settle();
		assert.equal(revoked.length, 1, "let go once the viewer closed");
		urls.close();
	});

	it("a picture whose bytes failed is failed; close cancels a load and releases every URL", async () => {
		const bytes = feed();
		const urls = new PictureUrls(bytes);
		const grid = [image(0), image(1), image(2)];
		urls.hold(grid, actionOverlap);
		bytes.answer();
		bytes.fail();
		await settle();
		assert.deepEqual(
			urls.statesOf(grid).map((state) => state.kind),
			["loaded", "failed", "loading"],
		);
		urls.close();
		assert.equal(revoked.length, 1);
		bytes.answer();
		await settle();
		assert.equal(revoked.length, 1, "the late bytes became no URL");
	});

	// Page audit round 2 (transcript-b P5): a failed picture stayed failed while its grid held it, with no way to try
	// again but scrolling it away and back.
	it("asks for a failed picture again on Retry, for the grid still holding it", async () => {
		const bytes = feed();
		const urls = new PictureUrls(bytes);
		const a = image(0);
		const release = urls.hold([a], actionOverlap);
		bytes.fail();
		await settle();
		assert.equal(urls.state(a).kind, "failed");
		let heard = 0;
		urls.subscribe(() => heard++);
		urls.retry(a, actionOverlap);
		assert.equal(urls.state(a).kind, "loading");
		assert.equal(heard, 1);
		assert.equal(bytes.asked(), 2);
		bytes.answer();
		await settle();
		assert.equal(urls.state(a).kind, "loaded");
		release();
		await settle();
		assert.equal(urls.state(a).kind, "loading", "let go: the grid's hold carried over");
		urls.close();
	});
});
