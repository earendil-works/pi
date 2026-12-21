// The tally kind on the server: who gets what (Count includes Read, which a withheld Read row doesn't take away; Count withheld leaves a reader), a make's start
// written by `making`, the goal as a setting behind Edit, the event after the add, and the row gone with the thing.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, Workspace } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { TallyKind } from "../contract.ts";
import { tallyPlugin } from "../plugin.ts";
import tallyServer from "../server.ts";
import { TallyStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TallyKind>;
beforeEach(async () => {
	k = await kindServer({ name: tallyPlugin.name, root: ROOT, server: tallyServer }, TallyKind, context);
});
afterEach(() => k.close());

describe("who gets what", () => {
	it("gives a Participant Count, which includes Read", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.role(k.pi, tally, { kind: "person", person: ann.person }, "participant");
		assert.deepEqual(await k.granted(ann, k.pi, tally), ["add", "count", "counted", "goal", "read", "write"]);
	});

	it("leaves a Viewer a reader", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.role(k.pi, tally, { kind: "person", person: ann.person }, "viewer");
		await k.holding(ann, k.pi, tally, async (ref) => {
			assert.equal(ref.add, undefined);
			assert.notEqual(ref.count, undefined);
		});
	});
});

describe("counting", () => {
	it("counts up for Count and shows the count to Read", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.holding(ann, k.pi, tally, async (ref, ctx) => {
			assert.equal(await ref.add!({ by: 2 }, ctx), 2);
			await until(ref.count!, (count) => count === 2, within("the count", ctx));
		});
	});

	it("fires counted after the add, to a reader", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.holding(ann, k.pi, tally, async (ref, ctx) => {
			const heard = Promise.withResolvers<number>();
			await ref.counted!.on(({ value }) => heard.resolve(value.count), ctx);
			await ref.add!({ by: 3 }, ctx);
			assert.equal(await heard.promise, 3);
		});
	});

	it("starts at the make's start, made by an Editor (its make)", async () => {
		const ann = await k.person("Ann");
		const tally = await k.host.root(
			async (ctx) => {
				const pi = await ctx.get(Workspace, { workspace: k.pi });
				await until(pi.state, () => pi.makeThing !== undefined, within("Make in Pi", ctx));
				const input = { start: 10 };
				return (await pi.makeThing!({ kind: TallyKind.name, name: "Pushups", input }, ctx)).thing;
			},
			context,
			{ principal: ann },
		);
		await k.holding(ann, k.pi, tally, async (ref, ctx) => {
			await until(ref.count!, (count) => count === 10, within("the start", ctx));
		});
	});
});

describe("counting many at once, read at the place a tally is counted from", () => {
	it("lets a place's Editor count many through it, and its Participant one at a time", async () => {
		// A tally living at Pi, counted from a place below it: there everyone is at most a Participant on it.
		const tally = await k.thingIn(k.pi);
		const place = await k.workspace(ids.session("s1"));
		const anna = await k.person("Anna", place);
		const ben = await k.person("Ben", place);
		await k.role(place, place, { kind: "person", person: ben.person }, "participant");
		await k.holding(anna, place, tally, async (ref, ctx) => assert.equal(await ref.add!({ by: 3 }, ctx), 3));
		await k.holding(ben, place, tally, async (ref, ctx) => {
			assert.equal(await ref.add!({ by: 1 }, ctx), 4);
			await refused(ref.add!({ by: 3 }, ctx), "forbidden", "oneAtATime");
		});
	});
});

describe("the goal, a setting", () => {
	it("is set by Edit and refused outside its schema", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.holding(ann, k.pi, tally, async (ref, ctx) => {
			await ref.setGoal!({ goal: 50 }, ctx);
			await until(ref.goal!, (goal) => goal === 50, within("the goal", ctx));
			await refused(ref.setGoal!({ goal: -1 }, ctx), "invalid");
		});
	});

	it("is not settable with Count alone (a Participant)", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.role(k.pi, tally, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, tally, async (ref) => assert.equal(ref.setGoal, undefined));
	});
});

describe("deleting", () => {
	it("clears the row, and clearing again is harmless", async () => {
		const tally = await k.thingIn(k.pi, "Laps", { start: 4 });
		const store = await k.host.get(TallyStore, {}, context);
		await store.clear({ tally }, context);
		await store.clear({ tally }, context);
		assert.deepEqual((await store.rows.one.page({ tally }, 1, context)).items, []);
	});
});
