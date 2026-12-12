// A grid's pictures' URLs (`picture-urls.ts`): each picture's bytes asked of the feed once however often the grid asks
// for them, each loaded one told to the listeners as a new map with its URL and its reference's size; `close` cancels
// a load still under way (its bytes never become a URL) and releases every URL made.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ImageReference } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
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

/** A feed whose `image` answers when the test lets it, counting the asks. */
function feed() {
	const waiting: (() => void)[] = [];
	let asked = 0;
	return {
		asked: () => asked,
		answer: () => waiting.shift()?.(),
		image: () => {
			asked++;
			return new Promise<Uint8Array>((resolve) => waiting.push(() => resolve(new Uint8Array([1, 2, 3]))));
		},
	};
}

/** Waits until the promises answered so far ran their continuations. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("a grid's pictures' URLs", () => {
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

	it("asks for each picture once, and tells each loaded one with its URL and size", async () => {
		const bytes = feed();
		const urls = new PictureUrls(bytes);
		const first = urls.loaded();
		let told = 0;
		urls.subscribe(() => told++);
		const [a, b] = [image(0), image(1)];
		urls.want([a, b]);
		urls.want([a, b]);
		assert.equal(bytes.asked(), 2, "once per picture");
		bytes.answer();
		await settle();
		assert.equal(told, 1);
		assert.notEqual(urls.loaded(), first, "a new map");
		const loaded = urls.loaded().get(a);
		assert.match(loaded?.src ?? "", /^blob:/);
		assert.deepEqual([loaded?.width, loaded?.height], [4, 3]);
		assert.equal(urls.loaded().get(b), undefined, "still loading");
		urls.close();
	});

	it("close releases every URL and makes none of a load still under way", async () => {
		const bytes = feed();
		const urls = new PictureUrls(bytes);
		urls.want([image(0), image(1)]);
		bytes.answer();
		await settle();
		const [made] = urls.loaded().values();
		urls.close();
		assert.deepEqual(revoked, [made?.src]);
		bytes.answer();
		await settle();
		assert.equal(urls.loaded().size, 0, "the late bytes became no URL");
	});
});
