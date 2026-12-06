// The tally kind on the server: who gets what (Count includes Read, which a withheld Read row doesn't take away; Count withheld leaves a reader), a make's start
// written by `making`, the goal as a setting behind Edit, the event after the add, and the row gone with the thing.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, makeTick, until, Workspace } from "@earendil-works/p4/v1";
import { type KindServer, kindServer, refused } from "../../../../plugins/things/test/kind-server.ts";
import { within } from "../../../../test/until.ts";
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
	it("gives everyone here Count, which includes Read", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		assert.deepEqual(await k.granted(ann, k.pi, tally), ["add", "count", "counted", "goal", "read", "write"]);
	});

	it("keeps Read in effect while Count gives it, though Read is withheld on its own row", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.tick(k.pi, tally, { kind: "person", person: ann.person }, "read", false);
		await k.holding(ann, k.pi, tally, async (ref) => assert.notEqual(ref.count, undefined));
	});

	it("leaves a reader when Count is withheld", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.tick(k.pi, tally, { kind: "person", person: ann.person }, "write", false);
		await k.tick(k.pi, tally, { kind: "person", person: ann.person }, "read", true);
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

	it("starts at the make's start, made by a person with the Make tick", async () => {
		const ann = await k.person("Ann");
		await k.tick(k.pi, k.pi, { kind: "person", person: ann.person }, makeTick(TallyKind), true); // on Pi itself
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

describe("the goal, a setting", () => {
	it("is set by Edit and refused outside its schema", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
		await k.tick(k.pi, tally, { kind: "person", person: ann.person }, "edit", true);
		await k.holding(ann, k.pi, tally, async (ref, ctx) => {
			await ref.setGoal!({ goal: 50 }, ctx);
			await until(ref.goal!, (goal) => goal === 50, within("the goal", ctx));
			await refused(ref.setGoal!({ goal: -1 }, ctx), "invalid");
		});
	});

	it("is not settable with Count alone", async () => {
		const ann = await k.person("Ann");
		const tally = await k.thingIn(k.pi);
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
