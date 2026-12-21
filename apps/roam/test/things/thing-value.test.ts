// A thing value (`thing-value.ts`, target §4 "A value per thing"): a thing's value reads `empty` until written and
// follows each update; concurrent updates each apply to the value before; two values of one kind, and the values of
// two kinds, are apart; deleting a thing retires its values, after the kind's own `deleted`; a value stored at an older
// version migrates when its new owner reads it; a method still running across a reload never writes another version
// of its value, nor waits for a value the reload removed; a value is declared only for its plugin's own kind, and
// served only with it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type IdOf,
	int,
	isChordError,
	method,
	obj,
	type PiRoamPrincipal,
	participant,
	plugin,
	type Reference,
	str,
	type ThingId,
	until,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import type { ThingValueStore } from "../../src/things/thing-value.ts";
import { BY, type Person } from "./kind-server.ts";
import { world } from "./world.ts";

const tally = plugin("test.tally");

const label = (key: string) => ({ namespace: "test.tally", key, params: [] });

/** A tally: a count and a note, Read sees both, Write changes both. */
const Tally = tally.thing("tally", {
	version: 1,
	state: { count: int(), note: str() },
	methods: { increment: method(), setNote: method(obj({ note: str() })) },
	ticks: {
		read: { label: label("read"), gives: ["count", "note"], atLeast: viewer },
		write: { label: label("write"), gives: ["read", "increment", "setNote"], atLeast: participant },
	},
});

/** A second kind of the plugin, with a value and a `deleted` of its own. */
const Score = tally.thing("score", {
	version: 1,
	state: { points: int() },
	methods: { score: method() },
	ticks: { read: { label: label("read"), gives: ["points", "score"], atLeast: viewer } },
});

const Count = tally.thingValue(Tally, "count", { version: 1, schema: int(), empty: 0 });
const Note = tally.thingValue(Tally, "note", { version: 1, schema: str(), empty: "" });
const Points = tally.thingValue(Score, "points", { version: 1, schema: int(), empty: 0 });

/** Count at version 2: the number and who counted last. */
const CountV2 = tally.thingValue(Tally, "count", {
	version: 2,
	schema: obj({ n: int(), by: str() }),
	empty: { n: 0, by: "" },
	migrate: (old) => ({ n: old as number, by: "" }),
});

/** A tally's value at another short name, what a reload may serve in `count`'s place. */
const Renamed = tally.thingValue(Tally, "renamed", { version: 1, schema: int(), empty: 0 });

/**
 * What the tally's `increment` waits for before it updates (`undefined`: nothing), and what tells the case it waits: a
 * method kept running across a reload.
 */
const GATE: { wait?: Promise<void>; entered?: () => void } = {};

/** Waits for `GATE`, telling the case it waits. */
async function gate(): Promise<void> {
	if (GATE.wait === undefined) return;
	GATE.entered?.();
	await GATE.wait;
}

/** The scores whose `deleted` ran, each with its points as the hook read them. */
const SCORES_DELETED: { readonly score: ThingId; readonly points: number | undefined }[] = [];

const server = defineFacet((host) => {
	thingServer(host, Tally, {
		values: [Count, Note],
		implement: ({ thing, self }) => {
			const count = Count.at(self, thing);
			const note = Note.at(self, thing);
			return {
				count: () => count.value,
				note: () => note.value,
				increment: async (ctx) => {
					await gate();
					return count.update((n) => n + 1, ctx);
				},
				setNote: ({ note: text }, ctx) => note.update(() => text, ctx),
			};
		},
	});
	thingServer(host, Score, {
		values: [Points],
		implement: ({ thing, self }) => {
			const points = Points.at(self, thing);
			return { points: () => points.value, score: (ctx) => points.update((n) => n + 10, ctx) };
		},
		deleted: async (score, ctx) => {
			const points = await ctx.get(Points["~owner"].Store, {});
			SCORES_DELETED.push({ score, points: (await points.values.get(score, ctx))?.value as number | undefined });
		},
	});
});

/** The tally's server at version 2: its count read through `CountV2`. */
const serverV2 = defineFacet((host) => {
	thingServer(host, Tally, {
		values: [CountV2, Note],
		implement: ({ thing, self }) => {
			const count = CountV2.at(self, thing);
			const note = Note.at(self, thing);
			return {
				count: () => self.derive([count.value], ([{ n }]) => n),
				note: () => note.value,
				increment: (ctx) => count.update(({ n }) => ({ n: n + 1, by: "v2" }), ctx),
				setNote: ({ note: text }, ctx) => note.update(() => text, ctx),
			};
		},
	});
});

let k: KindServer<typeof Tally>;
let ann: Person;
beforeEach(async () => {
	k = await kindServer({ name: tally.name, root: "", server }, Tally, context);
	ann = await k.person("Ann");
});
afterEach(async () => {
	delete GATE.wait;
	delete GATE.entered;
	await k.close();
});

/** A tally in Pi, Ann a Participant on it. */
async function tallyOfAnn(): Promise<ThingId> {
	const thing = await k.thingIn(k.pi);
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "participant");
	return thing;
}

describe("a value's reads and updates", () => {
	it("reads `empty` until written, then each update's value", async () => {
		const thing = await tallyOfAnn();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			assert.equal(ref.count!.value, 0);
			assert.equal(ref.note!.value, "");
			await ref.increment!(ctx);
			await ref.increment!(ctx);
			await ref.setNote!({ note: "two" }, ctx);
			await until(ref.count!, (count) => count === 2, within("the count", ctx));
			await until(ref.note!, (note) => note === "two", within("the note", ctx));
		});
	});

	it("starts at the value written with `start` (a kind's `making` from its input), updated from there", async () => {
		const thing = await tallyOfAnn();
		// A tally's id: the kind's things are its own.
		await k.host.root(async (ctx) => Count.start(thing as IdOf<typeof Tally>, 7, ctx), context);
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			assert.equal(ref.count!.value, 7);
			await ref.increment!(ctx);
			await until(ref.count!, (n) => n === 8, within("the count", ctx));
		});
	});

	it("applies concurrent updates each to the value the one before left", async () => {
		const thing = await tallyOfAnn();
		const holders = await k.holders([ann, ann, ann], k.pi, thing);
		try {
			await Promise.all(
				holders.held.flatMap(({ ref, ctx }) => Array.from({ length: 20 }, () => ref.increment!(ctx))),
			);
			const [{ ref, ctx }] = holders.held;
			await until(ref!.count!, (count) => count === 60, within("the count", ctx!));
		} finally {
			await holders.release();
		}
	});

	it("keeps two values of one kind, and two things' values, apart", async () => {
		const first = await tallyOfAnn();
		const second = await tallyOfAnn();
		await k.holding(ann, k.pi, first, async (ref, ctx) => {
			await ref.increment!(ctx);
			await until(ref.count!, (count) => count === 1, within("the first's count", ctx));
			assert.equal(ref.note!.value, "", "the note is a value of its own");
		});
		await k.holding(ann, k.pi, second, async (ref, ctx) => {
			await ref.setNote!({ note: "second" }, ctx);
			await until(ref.note!, (note) => note === "second", within("the second's note", ctx));
			assert.equal(ref.count!.value, 0, "the second's count is its own");
		});
	});

	it("keeps two kinds' values apart", async () => {
		const tallyThing = await tallyOfAnn();
		const score = await scoreOfAnn();
		await holdingScore(score, async (ref, ctx) => {
			await ref.score!(ctx);
			await until(ref.points!, (points) => points === 10, within("the points", ctx));
		});
		await k.holding(ann, k.pi, tallyThing, async (ref) => assert.equal(ref.count!.value, 0));
	});
});

describe("deleting a thing", () => {
	it("retires each of its values, after its kind's own `deleted`", async () => {
		const thing = await tallyOfAnn();
		const score = await scoreOfAnn();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			await ref.increment!(ctx);
			await ref.setNote!({ note: "gone soon" }, ctx);
			await until(ref.note!, (note) => note === "gone soon", within("the note", ctx));
		});
		await holdingScore(score, async (ref, ctx) => {
			await ref.score!(ctx);
			await until(ref.points!, (points) => points === 10, within("the points", ctx));
		});
		const counts = await k.host.get(Count["~owner"].Store, {}, context);
		const notes = await k.host.get(Note["~owner"].Store, {}, context);
		const points = await k.host.get(Points["~owner"].Store, {}, context);
		const retirements = [retired(counts, thing), retired(notes, thing), retired(points, score)];
		await k.things.remove({ workspace: k.pi, thing }, context);
		await k.things.remove({ workspace: k.pi, thing: score }, context);
		await Promise.all(await Promise.all(retirements));
		assert.equal(await counts.values.get(thing, context), undefined);
		assert.equal(await notes.values.get(thing, context), undefined);
		assert.equal(await points.values.get(score, context), undefined);
		assert.deepEqual(
			SCORES_DELETED.filter((deleted) => deleted.score === score),
			[{ score, points: 10 }],
			"the kind's own `deleted` ran first, its value still there",
		);
		for (const store of [counts, notes, points]) store.release();
	});
});

describe("a value's next version", () => {
	it("migrates a value the old version stored when its new owner reads it", async () => {
		const thing = await tallyOfAnn();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			for (let i = 0; i < 3; i++) await ref.increment!(ctx);
			await until(ref.count!, (count) => count === 3, within("the count", ctx));
		});
		await k.world.stop(context);
		const next = await world(context, [{ name: tally.name, facet: serverV2 }], { at: k.world.path });
		try {
			const counts = await next.host.get(CountV2["~owner"].Store, {}, context);
			assert.deepEqual(await counts.values.get(thing, context), { value: { n: 3, by: "" } });
			counts.release();
			await next.host.root(
				async (ctx) => {
					const ref = await ctx.get(Tally.contract, { workspace: k.pi, thing });
					await ref.increment!(ctx);
					await until(ref.count!, (count) => count === 4, within("the migrated count", ctx));
				},
				context,
				{ principal: ann },
			);
		} finally {
			await next.close(context);
		}
	});
});

describe("a method still running across a reload", () => {
	it("never runs its old function on the value's next version", async () => {
		const thing = await tallyOfAnn();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			await ref.increment!(ctx);
			const running = await runningIncrement(ref, ctx);
			const reloading = k.world.reload(tally.name, context, serverV2);
			const counts = await k.host.get(CountV2["~owner"].Store, {}, context);
			assert.deepEqual(await counts.values.get(thing, context), { value: { n: 1, by: "" } });
			running.go();
			assert.equal(await running.refused, "contract_mismatch");
			await reloading;
			assert.deepEqual(await counts.values.get(thing, context), { value: { n: 1, by: "" } }, "nothing written");
			counts.release();
		});
	});

	it("is refused at once when the reload removed its value, holding up no drain", async () => {
		const renamed = defineFacet((host) => {
			thingServer(host, Tally, {
				values: [Renamed, Note],
				implement: ({ thing, self }) => {
					const count = Renamed.at(self, thing);
					const note = Note.at(self, thing);
					return {
						count: () => count.value,
						note: () => note.value,
						increment: (ctx) => count.update((n) => n + 1, ctx),
						setNote: ({ note: text }, ctx) => note.update(() => text, ctx),
					};
				},
			});
		});
		const thing = await tallyOfAnn();
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			await ref.increment!(ctx);
			const running = await runningIncrement(ref, ctx);
			const reloading = k.world.reload(tally.name, context, renamed);
			(await k.host.get(Renamed["~owner"].Store, {}, context)).release();
			running.go();
			assert.equal(await running.refused, "released");
			await reloading;
		});
		assert.deepEqual(
			k.world.errors.filter((error) => error.kind === "drain_timeout"),
			[],
			"the reload's drain waited for no writer",
		);
	});
});

describe("declaring and serving a value", () => {
	it("refuses a value of another plugin's kind", () => {
		assert.throws(
			() => plugin("test.other").thingValue(Tally, "count", { version: 1, schema: int(), empty: 0 }),
			/is of kind test\.tally\.tally, another plugin's/,
		);
	});

	it("refuses to serve a value with another kind", async () => {
		const wrong = defineFacet((host) => {
			thingServer(host, Score, {
				// @ts-expect-error: a value of another kind; the load refuses it too, for JavaScript callers.
				values: [Count],
				implement: ({ thing, self }) => ({ points: () => Points.at(self, thing).value, score: async () => null }),
			});
		});
		await assert.rejects(world(context, [{ name: "test.wrong", facet: wrong }]), (error: Error) =>
			/thing value test\.tally\.count is of kind test\.tally\.tally/.test(String(error.cause)),
		);
	});
});

/**
 * An increment of `ref`'s started and held at `GATE` until `go`; `refused` is the code it was refused with (`null` if
 * it was not).
 */
async function runningIncrement(
	ref: Reference<typeof Tally.contract>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly go: () => void; readonly refused: Promise<string | null> }> {
	const entered = Promise.withResolvers<void>();
	const go = Promise.withResolvers<void>();
	GATE.wait = go.promise;
	GATE.entered = entered.resolve;
	const refused = ref.increment!(ctx).then(
		() => null,
		(error: unknown) => (isChordError(error) ? error.code : String(error)),
	);
	await entered.promise;
	return { go: go.resolve, refused };
}

/** A score in Pi, Ann a Viewer on it. */
async function scoreOfAnn(): Promise<ThingId> {
	const score = await k.things.make({ kind: Score.name, name: "Score", workspace: k.pi, input: {}, by: BY }, context);
	await k.role(k.pi, score, { kind: "person", person: ann.person }, "viewer");
	return score;
}

/** Runs `fn` with Ann holding score `score` in Pi. */
function holdingScore<T>(
	score: ThingId,
	fn: (ref: Reference<typeof Score.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return k.host.root(
		async (ctx) => fn(await ctx.get(Score.contract, { workspace: k.pi, thing: score }), ctx),
		context,
		{ principal: ann },
	);
}

/**
 * Resolves, once started, when thing `thing`'s value in `store` is retired: a watch taken while it is stored (the
 * outer promise), then its retirement (the inner one).
 */
async function retired(store: Reference<ThingValueStore>, thing: ThingId): Promise<Promise<void>> {
	const watch = (await store.values.watch(thing, context))!;
	return new Promise<void>((resolve) =>
		watch.start(async (call) => {
			if (call.kind === "value" && call.retired) {
				resolve();
				await watch.stop();
			}
		}),
	);
}
