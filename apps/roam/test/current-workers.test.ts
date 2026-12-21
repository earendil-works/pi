// The base's record of each session's current worker (`current-workers.ts`): the incarnation the route greeted last,
// cleared by that worker's link closing, never by an older link's late close.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memoryLinkPair } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { CurrentWorkers } from "../src/current-workers.ts";

describe("the current workers", () => {
	it("record the greeted worker and clear it when its link closes", () => {
		const current = new CurrentWorkers();
		const [link] = memoryLinkPair();
		const tracked = current.track(ids.session("s1"), link);
		tracked.link.onClose(() => {});
		assert.equal(current.of(ids.session("s1")), undefined);
		tracked.opened("w1");
		assert.equal(current.of(ids.session("s1")), "w1");
		tracked.link.close();
		assert.equal(current.of(ids.session("s1")), undefined);
	});

	it("keep a newer worker when an older one's link closes late", () => {
		const current = new CurrentWorkers();
		const [first] = memoryLinkPair();
		const [second] = memoryLinkPair();
		const old = current.track(ids.session("s1"), first);
		old.link.onClose(() => {});
		old.opened("w1");
		const next = current.track(ids.session("s1"), second);
		next.link.onClose(() => {});
		next.opened("w2");
		old.link.close();
		assert.equal(current.of(ids.session("s1")), "w2");
	});

	it("clear nothing for a link closed before its handshake", () => {
		const current = new CurrentWorkers();
		const [link] = memoryLinkPair();
		const tracked = current.track(ids.session("s1"), link);
		tracked.link.onClose(() => {});
		tracked.link.close();
		assert.equal(current.of(ids.session("s1")), undefined);
	});
});
