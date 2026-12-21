// The base's closing link (`src/closing-link.ts`): it tells its owner of a close after its user's close listener ran,
// once, whichever side closed it; a listener set after the close runs at once; once closed it keeps neither callback.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { memoryLinkPair } from "@earendil-works/pi-roam/v1";
import { ClosingLink } from "../src/closing-link.ts";
import { collected } from "./until.ts";

describe("the closing link", () => {
	for (const side of ["the peer", "this side"] as const) {
		it(`tells its owner after its user's listener, once, when ${side} closes it`, async () => {
			const [inner, peer] = memoryLinkPair();
			const heard: string[] = [];
			const link = new ClosingLink(inner, () => void heard.push("owner"));
			link.onClose(() => void heard.push("user"));
			if (side === "the peer") peer.close();
			else link.close();
			link.close();
			await tick();
			assert.deepEqual(heard, ["user", "owner"]);
			let late = false;
			link.onClose(() => {
				late = true;
			});
			assert.ok(late, "a listener set after the close runs at once");
		});
	}

	it("passes messages both ways", async () => {
		const [inner, peer] = memoryLinkPair();
		const link = new ClosingLink(inner, () => {});
		const got: number[] = [];
		link.onMessage((message) => void got.push(message[0] ?? -1));
		peer.onMessage((message) => void got.push((message[0] ?? -1) * 10));
		peer.send(new Uint8Array([1]));
		link.send(new Uint8Array([2]));
		await tick();
		assert.deepEqual(got.sort(), [1, 20]);
	});

	it("keeps neither its user's listener nor its owner's callback once closed", async () => {
		const [inner, peer] = memoryLinkPair();
		// The callbacks' owners, held only by the link.
		const made = (): { link: ClosingLink; owners: WeakRef<object>[] } => {
			const owner = { told: () => {} };
			const user = { heard: () => {} };
			const link = new ClosingLink(inner, () => owner.told());
			link.onClose(() => user.heard());
			return { link, owners: [new WeakRef(owner), new WeakRef(user)] };
		};
		const { link, owners } = made();
		peer.close();
		await tick();
		assert.ok(await collected(owners), "the closed link keeps its callbacks");
		assert.ok(link !== undefined);
	});
});
