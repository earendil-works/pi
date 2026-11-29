// A worker's telling link (`telling-link.ts`): it tells once who closed it first, this side (`close`) or the worker's
// (the inner link's close), still runs the route's own close listener either way, and closes without telling at the
// worker's exit (`end`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memoryLinkPair } from "@earendil-works/p4/v1";
import { type LinkClosed, TellingLink } from "../telling-link.ts";

/** A telling link over one end of a memory pair, the other end, and what it told. */
function telling() {
	const [inner, peer] = memoryLinkPair();
	const told: LinkClosed[] = [];
	const link = new TellingLink(inner, (closed) => void told.push(closed));
	const listened: string[] = [];
	link.onClose(() => void listened.push("closed"));
	return { link, peer, told, listened };
}

describe("a telling link", () => {
	it("tells a close by this side once, and runs the route's close listener", async () => {
		const { link, told, listened } = telling();
		link.close();
		link.close();
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(told, [{ by: "server" }]);
		assert.deepEqual(listened, ["closed"]);
	});

	it("tells a close by the worker's side, and runs the route's close listener", async () => {
		const { peer, told, listened } = telling();
		peer.close();
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(told, [{ by: "worker" }]);
		assert.deepEqual(listened, ["closed"]);
	});

	it("tells nothing when it ends at the worker's exit, and nothing after", async () => {
		const { link, peer, told, listened } = telling();
		link.end();
		link.close();
		peer.close();
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(told, []);
		assert.deepEqual(listened, ["closed"]);
	});

	it("runs a listener set after the close at once", () => {
		const { link } = telling();
		link.close();
		let ran = false;
		link.onClose(() => {
			ran = true;
		});
		assert.ok(ran);
	});
});
