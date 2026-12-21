// One declaration's publisher (`src/config/publisher.ts`), driven by observations a test gives it: a first state, no
// publication for what didn't change, a settle before anything that may be passing counts (bad bytes, an empty file,
// a source gone), the last good value kept and cleared, an overtaken observation dropped, an unstable one never
// published (a file that kept changing cleared once quiet, every wait ended), held values only since the last confirmed
// absence (a drop-in folder that can't be listed is no absence of its entries), and a close that ends its followers at
// once.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import type { JsonValue } from "@earendil-works/chord/json";
import { BACKGROUND_CONTEXT as context, lit, map, obj, str, union, unknown } from "@earendil-works/pi-roam/v1";
import { CONFIG_FILE, declaredFile } from "../../src/config/config-file.ts";
import type { Observation, SourceSeen } from "../../src/config/observation.ts";
import { type AnyState, Publisher, SETTLE_MS } from "../../src/config/publisher.ts";
import { recording } from "../observer.ts";

const FILE = declaredFile({
	name: "acme.json",
	format: "json",
	schema: map(unknown()),
	adminSchema: map(unknown()),
	display: {},
	reporters: [{ id: "acme.keeper", by: "server" }],
});

const PI = "/config/acme.json";

/** A source of the Pi's file: good with `value`, bad (`hash`), or unreadable. */
function source(outcome: SourceSeen["outcome"], key = PI): SourceSeen {
	return { source: { kind: "file", path: key }, key, outcome, ownership: [] };
}

const good = (value: JsonValue, hash = JSON.stringify(value)): SourceSeen["outcome"] => ({
	kind: "good",
	hash,
	value,
	empty: false,
	dropped: [],
});

const bad = (hash: string): SourceSeen["outcome"] => ({
	kind: "bad",
	hash,
	problems: [{ kind: "syntax", line: 1, column: 2, text: "not valid JSON at line 1, column 2" }],
});

function stable(pi: readonly SourceSeen[], admin: readonly SourceSeen[] = []): Observation {
	return {
		kind: "stable",
		layers: { admin: { looked: [], sources: admin }, pi: { looked: [PI], sources: pi } },
		looked: { folders: [], walks: [] },
	};
}

const UNSTABLE: Observation = { kind: "unstable", looked: { folders: [], walks: [] } };

/** A publisher whose observations are `seen()`'s, each optionally held until released; and its publications. */
function publisher(t: TestContext, seen: () => Observation) {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let gate: Promise<void> | undefined;
	let observations = 0;
	const published: AnyState[] = [];
	const made = new Publisher(FILE[CONFIG_FILE], {
		observe: async () => {
			observations++;
			const observation = seen();
			await gate;
			return { observation, armed: false };
		},
		extraProblems: () => NO_PROBLEMS,
		piSource: { kind: "file", path: PI },
		published: (p) => published.push(p.state!),
	});
	t.after(() => made.close());
	return {
		publisher: made,
		published,
		observations: () => observations,
		hold: () => {
			const held = Promise.withResolvers<void>();
			gate = held.promise;
			return () => {
				gate = undefined;
				held.resolve();
			};
		},
	};
}

const NO_PROBLEMS = [] as const;

/** The Pi layer of `publisher`'s state now. */
function piLayer(publisher: Publisher): AnyState["layers"]["pi"] {
	return publisher.state!.layers.pi;
}

/** The admin layer of `publisher`'s state now. */
function adminLayer(publisher: Publisher): AnyState["layers"]["admin"] {
	return publisher.state!.layers.admin;
}

/** Lets every pending promise reaction run. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("a config file's publisher", () => {
	it("publishes its first state, and nothing for an observation that saw the same", async (t) => {
		const p = publisher(t, () => stable([source(good({ a: 1 }))]));
		const first = await p.publisher.first();
		assert.equal(first.layers.pi.kind, "read");
		assert.deepEqual(first.layers.pi.kind === "read" && first.layers.pi.value, { a: 1 });
		assert.equal(first.layers.admin.kind, "absent");
		await p.publisher.settled(context);
		assert.equal(p.published.length, 1, "the same seen again publishes nothing");
		assert.equal(p.publisher.current(first.generation), true);
	});

	it("waits a settle before bad bytes count, then publishes them with no value at a first read", async (t) => {
		const p = publisher(t, () => stable([source(bad("x"))]));
		p.publisher.request();
		await settled();
		assert.equal(p.published.length, 0, "bad bytes wait for the settle");
		t.mock.timers.tick(SETTLE_MS);
		const state = await p.publisher.first();
		assert.equal(state.layers.pi.kind, "unreadable");
		assert.equal(state.layers.pi.kind === "unreadable" && state.layers.pi.held, undefined);
		assert.deepEqual(
			state.problems.map(({ kind, applied }) => [kind, applied]),
			[["syntax", "left-out"]],
		);
	});

	it("keeps a source's last good value for bad bytes, and clears it once good again", async (t) => {
		let now = stable([source(good({ a: 1 }))]);
		const p = publisher(t, () => now);
		await p.publisher.first();
		now = stable([source(bad("broken"))]);
		p.publisher.request();
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		const kept = p.publisher.state!;
		assert.equal(kept.layers.pi.kind, "read", "the last good value is kept");
		assert.deepEqual(
			kept.layers.pi.kind === "read" && kept.layers.pi.sources[0],
			{ source: { kind: "file", path: PI }, value: { a: 1 }, kept: true },
			"the last good value is kept",
		);
		assert.equal(kept.problems[0]?.applied, "last-good");
		now = stable([source(good({ a: 1 }))]);
		await p.publisher.settled(context);
		const back = p.publisher.state!;
		assert.equal(back.layers.pi.kind === "read" && back.layers.pi.sources[0]?.kept, false);
		assert.deepEqual(back.problems, []);
	});

	it("drops an observation overtaken by a request made while it ran", async (t) => {
		let value = 1;
		const p = publisher(t, () => stable([source(good({ v: value }))]));
		await p.publisher.first();
		const release = p.hold();
		value = 2;
		p.publisher.request();
		await settled();
		value = 3;
		p.publisher.request();
		release();
		await p.publisher.settled(context);
		assert.deepEqual(
			p.published.map((state) => state.layers.pi.kind === "read" && state.layers.pi.value),
			[{ v: 1 }, { v: 3 }],
			"the overtaken { v: 2 } published nothing",
		);
	});

	it("never publishes an unstable observation, and says the file keeps changing after a whole settle", async (t) => {
		let now = stable([source(good({ a: 1 }))]);
		const p = publisher(t, () => now);
		await p.publisher.first();
		now = UNSTABLE;
		p.publisher.request();
		await settled();
		assert.equal(p.published.length, 1);
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		const changing = p.publisher.state!;
		assert.equal(p.published.length, 2);
		assert.equal(changing.problems.at(-1)?.text, "the file keeps changing");
		assert.deepEqual(changing.layers.pi, p.published[0]!.layers.pi, "the layers as they were");
		now = stable([source(good({ a: 2 }))]);
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		assert.deepEqual(p.publisher.state!.layers.pi.kind === "read" && p.publisher.state!.layers.pi.value, { a: 2 });
	});

	/** A publisher whose file kept changing for a whole settle after its first state `{ a: 1 }`, and its seen setter. */
	async function changing(t: TestContext) {
		let now = stable([source(good({ a: 1 }))]);
		const p = publisher(t, () => now);
		await p.publisher.first();
		now = UNSTABLE;
		p.publisher.request();
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		assert.equal(p.publisher.state!.problems.at(-1)?.text, "the file keeps changing");
		return {
			p,
			seen: (next: Observation) => {
				now = next;
			},
		};
	}

	// Opus and Astra, code review: the published observation still compared equal, so the problem stayed for good.
	it("clears 'the file keeps changing' once the file settles back to what was published", async (t) => {
		const { p, seen } = await changing(t);
		seen(stable([source(good({ a: 1 }))]));
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		assert.deepEqual(p.publisher.state!.problems, [], "a quiet file clears 'keeps changing'");
	});

	// Astra, code review: once said, a file still changing left every later waiter (an apply, a check) waiting for good.
	it("ends a later wait on a file still changing with that result", async (t) => {
		const { p } = await changing(t);
		let done = false;
		void p.publisher.settled(context).then(() => {
			done = true;
		});
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		assert.equal(done, true, "the wait ended with 'still changing'");
	});

	// Astra, code review: a drop-in folder that can't be listed took its entries' last good values as removed.
	it("keeps a drop-in's last good value while its folder can't be listed", async (t) => {
		const folder = "/etc/acme.d";
		const entry = `${folder}/10.json`;
		const unreadable: SourceSeen["outcome"] = { kind: "unreadable", cause: "unreadable", text: "no access" };
		let now = stable([], [source(good({ a: 1 }), entry)]);
		const p = publisher(t, () => now);
		await p.publisher.first();
		now = stable([], [source(unreadable, folder)]);
		p.publisher.request();
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		assert.equal(p.publisher.state!.layers.admin.kind, "unreadable");
		now = stable([], [source(bad("b"), entry)]);
		p.publisher.request();
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		const admin = adminLayer(p.publisher);
		assert.deepEqual(
			admin.kind === "read" ? admin.sources.map(({ kept, value }) => ({ kept, value })) : admin.kind,
			[{ kept: true, value: { a: 1 } }],
			"the entry's last good value still stands",
		);
	});

	it("holds a layer's last read value while unreadable, never one from before a confirmed absence", async (t) => {
		const unreadable: SourceSeen["outcome"] = { kind: "unreadable", cause: "unreadable", text: "no access" };
		let now = stable([source(good({ a: 1 }))]);
		const p = publisher(t, () => now);
		await p.publisher.first();
		now = stable([source(unreadable)]);
		p.publisher.request();
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		const held = p.publisher.state!.layers.pi;
		assert.equal(held.kind === "unreadable" && JSON.stringify(held.held?.value), '{"a":1}');
		now = stable([]);
		p.publisher.request();
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		assert.equal(p.publisher.state!.layers.pi.kind, "absent", "a source gone, confirmed");
		now = stable([source(unreadable)]);
		p.publisher.request();
		await settled();
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		const after = piLayer(p.publisher);
		assert.equal(after.kind, "unreadable");
		assert.equal(
			after.kind === "unreadable" ? after.held : "not unreadable",
			undefined,
			"the removed value never returns",
		);
	});

	it("waits a settle for a source that went, and for an empty file even at its first read", async (t) => {
		const empty: SourceSeen["outcome"] = { kind: "good", hash: "e", value: {}, empty: true, dropped: [] };
		const p = publisher(t, () => stable([source(empty)]));
		p.publisher.request();
		await settled();
		assert.equal(p.published.length, 0, "an empty file at the start waits for the settle");
		t.mock.timers.tick(SETTLE_MS);
		await settled();
		assert.equal(p.published.length, 1);
	});

	// Astra, code review: a file of one union branch and a drop-in of another merged into a value neither fits.
	it("hands out a layer only as its schema fits it: sources that fit alone but not merged are a problem", async (t) => {
		const schema = union([obj({ kind: lit("a"), a: str() }), obj({ kind: lit("b"), b: str() })]);
		const shaped = declaredFile({
			name: "acme.json",
			format: "json",
			schema,
			adminSchema: schema,
			display: {},
			reporters: [],
		});
		const made = new Publisher(shaped[CONFIG_FILE], {
			observe: async () => ({
				observation: stable(
					[],
					[
						source(good({ kind: "a", a: "apple" }), "/etc/acme.json"),
						source(good({ kind: "b", b: "boat" }), "/etc/acme.d/10.json"),
					],
				),
				armed: false,
			}),
			extraProblems: () => NO_PROBLEMS,
			piSource: { kind: "file", path: PI },
			published: () => {},
		});
		t.after(() => made.close());
		const first = await made.first();
		assert.equal(first.layers.admin.kind, "unreadable", "the merged layer doesn't fit: not handed out");
		assert.equal(first.problems[0]?.kind, "schema");
	});

	it("closes at once: its generation no longer current, its followers ended, no report kept", async (t) => {
		const p = publisher(t, () => stable([source(good({ a: 1 }))]));
		const first = await p.publisher.first();
		const observer = recording<AnyState>();
		await p.publisher.attach(observer);
		assert.equal(p.publisher.report({ generation: first.generation, reporter: "acme.keeper", entries: [] }), true);
		p.publisher.close();
		assert.equal(p.publisher.current(first.generation), false);
		assert.deepEqual(observer.ended, { kind: "ended" });
		assert.equal(p.publisher.report({ generation: first.generation, reporter: "acme.keeper", entries: [] }), false);
	});

	it("keeps a report only for the current generation, replaced by the reporter's next, dropped at a new one", async (t) => {
		let now = stable([source(good({ a: 1 }))]);
		const p = publisher(t, () => now);
		const first = await p.publisher.first();
		assert.equal(
			p.publisher.report({ generation: first.generation - 1, reporter: "acme.keeper", entries: [] }),
			false,
		);
		assert.equal(p.publisher.report({ generation: first.generation, reporter: "acme.keeper", entries: [] }), true);
		const entry = { at: "/a", status: "applied", text: "a" } as const;
		p.publisher.report({ generation: first.generation, reporter: "acme.keeper", entries: [entry] });
		assert.deepEqual(p.publisher.reports.get("acme.keeper")?.entries, [entry]);
		now = stable([source(good({ a: 2 }))]);
		await p.publisher.settled(context);
		assert.equal(p.publisher.reports.size, 0, "a new generation drops the old one's reports");
		assert.equal(p.observations() >= 2, true);
	});
});
