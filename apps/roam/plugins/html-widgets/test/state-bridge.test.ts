// `pi.state` in a widget's frame (`state-bridge.ts`), driven through a stand-in of the inline bridge's channel: `watch`
// called at once once the state loaded and after every change; a change drawn before it returns, its ops posted, one
// pending; confirmed by `changed`, it stays on top of older values and goes once a pushed value is at its revision;
// another person's value keeps an unconfirmed change on top; a refusal takes it back and rejects; a change asked before
// the state loaded waits for it; a change that changes nothing posts nothing, and one whose function throws shows
// nothing; a change that doesn't apply over a pushed value is not drawn, the frame going on, and is settled by its own
// answer alone (a refusal before it rejects nothing else); a watcher that changes the state again posts after the change it saw. The committed module the view posts
// (`state-bridge.generated.ts`) is a fresh build of it.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { stateBridgeModule } from "../build-state-bridge.ts";
import { type StateInfo, stateBridge, type WidgetStateApi } from "../state-bridge.ts";

describe("the module the view posts", () => {
	it("is committed as a fresh build makes it", async () => {
		const committed = await readFile(new URL("../state-bridge.generated.ts", import.meta.url), "utf8");
		assert.equal(
			committed,
			await stateBridgeModule(),
			"state-bridge.generated.ts is stale: run build-state-bridge.ts",
		);
	});
});

/** What the frame posted, what its watcher saw, and a way to post to it as the view does. */
type Bridged = {
	readonly api: WidgetStateApi;
	readonly posted: Record<string, unknown>[];
	readonly seen: { readonly state: Record<string, unknown>; readonly info: StateInfo }[];
	readonly push: (message: Record<string, unknown>) => void;
};

/** `pi.state` on a stand-in channel, one watcher watching from the start. */
function bridged(): Bridged {
	const posted: Record<string, unknown>[] = [];
	let heard: (message: Record<string, unknown>) => void = () => assert.fail("nothing listens");
	const api = stateBridge({
		post: (message) => posted.push(message),
		listen: (listener) => {
			heard = listener;
		},
	});
	const seen: Bridged["seen"][number][] = [];
	api.watch((state, info) => seen.push({ state, info }));
	return { api, posted, seen, push: (message) => heard(message) };
}

/** The server's state at `revision`, as the view posts it. */
const state = (value: Record<string, unknown>, revision: number) => ({ kind: "state", value, revision });

/** The last change the frame posted. */
const lastChange = (b: Bridged) => b.posted.filter(({ kind }) => kind === "change").at(-1);

describe("watch", () => {
	it("is called once the state loaded, at once for a watcher added later, and after every change until stopped", () => {
		const b = bridged();
		assert.deepEqual([b.seen, b.api.value], [[], undefined], "nothing before the state");
		b.push(state({ n: 1 }, 1));
		assert.deepEqual(b.seen, [{ state: { n: 1 }, info: { pending: 0 } }]);
		const later: unknown[] = [];
		const stop = b.api.watch((value) => later.push(value));
		assert.deepEqual(later, [{ n: 1 }], "at once");
		b.push(state({ n: 2 }, 2));
		stop();
		b.push(state({ n: 3 }, 3));
		assert.deepEqual(later, [{ n: 1 }, { n: 2 }]);
		assert.deepEqual(
			b.seen.map(({ state }) => state),
			[{ n: 1 }, { n: 2 }, { n: 3 }],
		);
	});
});

describe("a change", () => {
	it("is shown before it returns, one pending, its ops posted", () => {
		const b = bridged();
		b.push(state({ n: 1 }, 1));
		void b.api.change((draft) => {
			draft.n = 2;
		});
		assert.deepEqual(b.seen.at(-1), { state: { n: 2 }, info: { pending: 1 } });
		assert.deepEqual([b.api.value, b.api.pending], [{ n: 2 }, 1]);
		const posted = lastChange(b);
		assert.deepEqual(posted?.ops, [["s", ["n"], 2]]);
		assert.equal(typeof posted?.id, "string");
	});

	it("is settled by `changed`, kept on top of older values, and dropped once a pushed value is at its revision", async () => {
		const b = bridged();
		b.push(state({ n: 1 }, 1));
		const done = b.api.change((draft) => {
			draft.n = 2;
		});
		b.push({ kind: "changed", id: lastChange(b)?.id, ok: true, revision: 3 });
		await done;
		assert.equal(b.api.pending, 0, "confirmed: no longer pending");
		// A value from before the change's revision: the change stays on top.
		b.push(state({ n: 1, m: 1 }, 2));
		assert.deepEqual(b.api.value, { n: 2, m: 1 });
		b.push(state({ n: 2, m: 1 }, 3));
		// Dropped: a later value that changed `n` shows as the server has it.
		b.push(state({ n: 9, m: 1 }, 4));
		assert.deepEqual(b.api.value, { n: 9, m: 1 });
	});

	it("stays on top of another person's value while unconfirmed", () => {
		const b = bridged();
		b.push(state({}, 1));
		void b.api.change((draft) => {
			draft.mine = true;
		});
		b.push(state({ theirs: 1 }, 2));
		assert.deepEqual(b.seen.at(-1), { state: { theirs: 1, mine: true }, info: { pending: 1 } });
	});

	it("is taken back and rejects when refused", async () => {
		const b = bridged();
		b.push(state({ n: 1 }, 1));
		const done = b.api.change((draft) => {
			draft.n = 2;
		});
		b.push({ kind: "changed", id: lastChange(b)?.id, ok: false, error: "html-widgets: the state is too large" });
		await assert.rejects(done, /the state is too large/);
		assert.deepEqual(b.seen.at(-1), { state: { n: 1 }, info: { pending: 0 } });
	});

	it("asked before the state loaded, waits for the first state and applies to it", async () => {
		const b = bridged();
		const done = b.api.change((draft) => {
			draft.items = ["a"];
		});
		assert.equal(lastChange(b), undefined, "nothing posted before the state");
		b.push(state({ n: 1 }, 4));
		// The change runs once the state's promise settles: drawn then.
		const drawn = await new Promise((resolve) => {
			b.api.watch((value) => {
				if (value.items !== undefined) resolve(value);
			});
		});
		assert.deepEqual(drawn, { n: 1, items: ["a"] });
		assert.deepEqual(lastChange(b)?.ops, [["s", ["items"], ["a"]]]);
		b.push({ kind: "changed", id: lastChange(b)?.id, ok: true, revision: 5 });
		await done;
	});

	it("that changes nothing posts nothing and settles; one whose function throws rejects and shows nothing", async () => {
		const b = bridged();
		b.push(state({ n: 1 }, 1));
		await b.api.change(() => {});
		await assert.rejects(
			b.api.change((draft) => {
				draft.n = 5;
				throw new Error("widget bug");
			}),
			/widget bug/,
		);
		assert.deepEqual([lastChange(b), b.api.value, b.seen.length], [undefined, { n: 1 }, 1]);
	});

	// Astra, review round 3: a push that made a pending change unreplayable threw in the showing, and that change and every
	// later one were never posted.
	it("that a pushed value no longer applies to is not drawn; later changes post and show; its answer settles it", async () => {
		const b = bridged();
		b.push(state({ done: {} }, 1));
		const ticked = b.api.change((draft) => {
			(draft.done as Record<string, boolean>).a = true;
		});
		const tick = lastChange(b)?.id;
		// Another person removed `done` meanwhile.
		b.push(state({}, 2));
		assert.deepEqual([b.api.value, b.api.pending], [{}, 1], "not drawn, still out");
		const next = b.api.change((draft) => {
			draft.b = 1;
		});
		assert.deepEqual(lastChange(b)?.ops, [["s", ["b"], 1]], "posted");
		assert.deepEqual(b.seen.at(-1), { state: { b: 1 }, info: { pending: 2 } });
		b.push({ kind: "changed", id: tick, ok: false, error: 'html-widgets: nothing at ["done"]' });
		await assert.rejects(ticked, /nothing at/);
		b.push({ kind: "changed", id: lastChange(b)?.id, ok: true, revision: 3 });
		await next;
	});

	// Astra, review round 3 recheck: a refusal's replay rejected a later change built on it, which the server then took.
	it("is never rejected by another change's refusal: only its own answer settles it", async () => {
		const b = bridged();
		b.push(state({}, 1));
		const a = b.api.change((draft) => {
			draft.text = "a";
			draft.big = "x";
		});
		const aId = lastChange(b)?.id;
		const appended = b.api.change((draft) => {
			draft.text = `${draft.text as string}b`;
		});
		const bId = lastChange(b)?.id;
		assert.deepEqual(lastChange(b)?.ops, [["a", ["text"], "b"]]);
		// A is refused (too large); B, built on A's text, doesn't apply over {} and is not drawn, but stays out.
		b.push({ kind: "changed", id: aId, ok: false, error: "html-widgets: the state would be too large" });
		await assert.rejects(a, /too large/);
		assert.deepEqual([b.api.value, b.api.pending], [{}, 1]);
		// Another writer set text "c"; the server appends B's "b" to it.
		b.push(state({ text: "c" }, 2));
		assert.deepEqual(b.api.value, { text: "cb" }, "drawn over the value it applies to");
		b.push({ kind: "changed", id: bId, ok: true, revision: 3 });
		await appended;
		b.push(state({ text: "cb" }, 3));
		assert.deepEqual([b.api.value, b.api.pending], [{ text: "cb" }, 0]);
	});

	// Astra, review round 3: the change was posted after its showing, so a watcher's change posted first.
	it("is posted before its watchers run: a watcher that changes n from 1 to 2 leaves the server at 2", () => {
		const b = bridged();
		b.push(state({ n: 0 }, 1));
		b.api.watch((value) => {
			if (value.n === 1)
				void b.api.change((draft) => {
					draft.n = 2;
				});
		});
		void b.api.change((draft) => {
			draft.n = 1;
		});
		const posted = b.posted.filter(({ kind }) => kind === "change").map(({ ops }) => ops as unknown[][]);
		assert.deepEqual(posted, [[["s", ["n"], 1]], [["s", ["n"], 2]]], "in the order made");
		// The server applies them in the order posted.
		const server: Record<string, unknown> = { n: 0 };
		for (const [, , n] of posted.flat()) server.n = n;
		assert.deepEqual([server, b.api.value, b.seen.at(-1)?.state], [{ n: 2 }, { n: 2 }, { n: 2 }]);
	});
});
