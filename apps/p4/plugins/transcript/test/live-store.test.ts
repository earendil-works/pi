// The live slices (`live-store.ts`): a view's documents mark only the slices whose object changed; listeners hear of
// them once per frame however many values came; a token notifies the streaming answer's listeners alone, a slot's
// output its call's alone; unchanged slots keep the map, unchanged nested groups theirs.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LiveStore } from "../live-store.ts";

/** A store whose frames the test runs. */
function store() {
	let pending: (() => void) | undefined;
	const live = new LiveStore((flush) => {
		pending = flush;
		return () => {
			pending = undefined;
		};
	});
	return {
		live,
		frame: () => {
			const flush = pending;
			pending = undefined;
			flush?.();
		},
	};
}

/** Counts the calls of each listener key. */
function counting(live: LiveStore, keys: readonly Parameters<LiveStore["subscribe"]>[0][]) {
	const counts = new Map<string, number>();
	for (const key of keys) live.subscribe(key, () => counts.set(key, (counts.get(key) ?? 0) + 1));
	return counts;
}

describe("the live slices", () => {
	it("a token notifies the streaming answer alone, once per frame", () => {
		const { live, frame } = store();
		const slot = { callId: "c1", name: "bash", status: "running" };
		const run = { taskId: 1, inputs: [], turns: 0 };
		const docs = (text: string, output = "") => ({
			"pi.live": {
				run,
				generation: { attempt: 1, message: { content: [{ type: "text", text }] } },
				tools: [output === "" ? slot : { ...slot, output }],
			},
		});
		live.set(docs("a"));
		frame();
		const counts = counting(live, ["answer", "busy", "slot:c1", "queued"]);
		live.set(docs("ab"));
		live.set(docs("abc"));
		assert.equal(counts.size, 0, "nothing before the frame");
		frame();
		assert.deepEqual([...counts], [["answer", 1]]);
		assert.deepEqual(live.get("answer")?.content, [{ type: "text", text: "abc" }]);
		live.set(docs("abc", "out"));
		frame();
		assert.equal(counts.get("slot:c1"), 1);
		assert.equal(counts.get("answer"), 2, "a new message object (the test's documents are new each time)");
	});

	it("a slot's change notifies its call's listeners alone", () => {
		const { live, frame } = store();
		const first = { callId: "c1", name: "bash", status: "running" };
		live.set({ "pi.live": { tools: [first, { callId: "c2", name: "read", status: "running" }] } });
		frame();
		const counts = counting(live, ["slot:c1", "slot:c2"]);
		live.set({ "pi.live": { tools: [first, { callId: "c2", name: "read", status: "running", output: "x" }] } });
		frame();
		assert.deepEqual([...counts], [["slot:c2", 1]]);
	});

	it("keeps unchanged slots and slices: the same documents mark nothing", () => {
		const { live, frame } = store();
		const tools = [{ callId: "c1", name: "bash", status: "running" }];
		const docs = { "pi.live": { tools } };
		live.set(docs);
		frame();
		const counts = counting(live, ["slot:c1", "busy", "answer"]);
		live.set({ "pi.live": { tools } });
		live.set(docs);
		frame();
		assert.equal(counts.size, 0);
		live.set({ "pi.live": {} });
		frame();
		assert.deepEqual([...counts], [["slot:c1", 1]]);
		assert.equal(live.get("slot:c1"), undefined);
	});

	it("keeps the nested map while its groups stay: an inbox change notifies nothing nested", () => {
		const { live, frame } = store();
		const doc = {
			nestedTools: [{ parentCallId: "s", callId: "s/c1", name: "read", arguments: {}, status: "running" }],
		};
		live.set({ "pi.live": doc });
		frame();
		const before = live.get("nested");
		const counts = counting(live, ["nested", "nested:s", "queued"]);
		live.set({ "pi.live": doc, "pi.inbox": { items: [{ id: 1, mode: "followUp", content: "new input" }] } });
		frame();
		assert.equal(live.get("nested"), before, "the same map");
		assert.deepEqual([...counts], [["queued", 1]]);
	});
});

describe("closing", () => {
	// Astra, round 1 (must 9) and Opus M1: the last part leaving before the frame dropped what was pending, and the
	// same documents coming back marked nothing: busy (or the run's end) never showed.
	it("settles what is pending, both ways: a part coming back reads the newest slices", () => {
		let frame: (() => void) | undefined;
		const live = new LiveStore((flush) => {
			frame = flush;
			return () => {
				frame = undefined;
			};
		});
		const busy = { "pi.live": { run: { taskId: 1, inputs: [], turns: 1 } } };
		live.set(busy);
		live.settle();
		live.set(busy);
		frame?.();
		assert.equal(live.get("busy"), true);
		const ended = { "pi.live": {} };
		live.set(ended);
		live.settle();
		live.set(ended);
		assert.equal(live.get("busy"), false);
	});
});
