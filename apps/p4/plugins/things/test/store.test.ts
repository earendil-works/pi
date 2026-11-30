// The store's write discipline and effects (`store.ts`, `one.ts`, `lifecycle.ts`): a plugin's one thing (target §3's
// `one`) seeded in Pi at the start by its plugin, once, with its declared input; `ensure` answers it; a reload makes no
// second; `OneThing` names it live and, deleted, it is made again at once; linked elsewhere and unlinked from Pi it
// stays; a kind that asks for none is refused. Races and failures: two unlinks at once of a thing's two links remove
// it; a failed `deleted` is tried again (also in a fresh host on the same disk); a delete whose kind no plugin serves
// waits for it; one thing's `deleted` never runs twice at once.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	obj,
	type Reference,
	str,
	until,
} from "@earendil-works/p4/v1";
import { eventually, within } from "../../../test/until.ts";
import { OneThing, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { defineThing } from "../kind.ts";
import { thingServer } from "../thing-server.ts";
import { BOARD_PLUGIN, Board, boardFacet, HOOKS } from "./kinds.ts";
import { storedRows, THINGS, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const label = (key: string) => ({ namespace: "test", key, params: [] });

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	HOOKS.length = 0;
});

afterEach(() => w.close(context));

/** A kind with a one thing: this device, its folder as its make input. */
const Machine = defineThing("test.machine", {
	version: 1,
	methods: { doUse: method() },
	ticks: { use: { label: label("use"), gives: ["doUse"] } },
	input: obj({ folder: str() }),
	one: { name: "This machine", input: { folder: "/" } },
});

/** A world with the machine kind's plugin, its hooks recorded in `calls`. */
async function machineWorld(t: TestContext, calls: string[]) {
	const facet = defineFacet((host) =>
		thingServer(host, Machine, {
			implement: () => ({ doUse: async () => null }),
			making: async ({ thing, input }) => void calls.push(`making ${thing} ${input.folder}`),
			deleted: async (thing) => void calls.push(`deleted ${thing}`),
		}),
	);
	const at = await world(context, [{ name: "machine", facet }]);
	t.after(() => at.close(context));
	const things = await at.host.get(ThingsStore, {}, context);
	const root = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	return { w: at, store: things, pi: root, facet };
}

const machines = (path: string) => storedRows(path, "things").filter(({ kind }) => kind === Machine.name);

describe("a plugin's one thing", () => {
	it("is seeded in Pi at the start by its plugin, once, with its input; ensure answers it; a reload makes no second", async (t) => {
		const calls: string[] = [];
		const at = await machineWorld(t, calls);
		await eventually(
			() => machines(at.w.path).length,
			(count) => count === 1,
		);
		const [row] = machines(at.w.path);
		assert.deepEqual([row?.name, row?.madeByKey], ["This machine", "plugin/machine"]);
		assert.deepEqual(
			at.w
				.rows("links")
				.filter((link) => link.thing === row?.thing)
				.map(({ workspace }) => workspace),
			[at.pi],
		);
		const [a, b] = await Promise.all([
			at.store.ensure({ kind: Machine.name }, context),
			at.store.ensure({ kind: Machine.name }, context),
		]);
		assert.deepEqual([a, b], [row?.thing, row?.thing]);
		assert.deepEqual(calls, [`making ${a} /`]);
		await at.w.reload(THINGS.name, context);
		await at.w.reload("machine", context, at.facet);
		assert.equal(await (await at.w.host.get(ThingsStore, {}, context)).ensure({ kind: Machine.name }, context), a);
		assert.equal(machines(at.w.path).length, 1);
	});

	it("is named live by `OneThing`: deleted, it is made again at once and `OneThing` names the new one", async (t) => {
		const calls: string[] = [];
		const at = await machineWorld(t, calls);
		const one = await at.w.host.get(OneThing, { kind: Machine.name }, context);
		const first = await until(one.thing, (thing) => thing !== "", within("seeded", context));
		await at.store.unlink({ workspace: at.pi, thing: first }, context);
		const second = await until(one.thing, (thing) => thing !== "" && thing !== first, within("made again", context));
		assert.deepEqual(
			machines(at.w.path).map(({ thing }) => thing),
			[second],
		);
		await eventually(
			() => calls,
			(done) => done.includes(`deleted ${first}`),
		);
		one.release();
	});

	it("stays the seeded thing when unlinked from Pi but linked elsewhere", async (t) => {
		const at = await machineWorld(t, []);
		const leaf = await at.store.make(
			{ kind: "things.workspace", familyMember: "things.plain", workspace: at.pi, name: "leaf", input: {}, by: BY },
			context,
		);
		const thing = await at.store.ensure({ kind: Machine.name }, context);
		await at.store.link({ workspace: leaf, thing }, context);
		await at.store.unlink({ workspace: at.pi, thing }, context);
		await at.w.reload(THINGS.name, context);
		const again = await at.w.host.get(ThingsStore, {}, context);
		assert.equal(await again.ensure({ kind: Machine.name }, context), thing);
		const one = await at.w.host.get(OneThing, { kind: Machine.name }, context);
		assert.equal(await until(one.thing, (id) => id !== "", within("named", context)), thing);
		one.release();
	});

	it("is refused for a kind that asks for none, and `OneThing` names none of its things", async () => {
		await assert.rejects(store.ensure({ kind: Board.name }, context), /has no one thing/);
		await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		const one = await w.host.get(OneThing, { kind: Board.name }, context);
		assert.equal(one.thing.value, "");
		one.release();
	});
});

describe("races, failures and restarts", () => {
	it("two unlinks at once of a thing's two links remove it, its `deleted` run once", async () => {
		const team = await store.make(
			{ kind: "things.workspace", familyMember: "things.plain", workspace: pi, name: "Team", input: {}, by: BY },
			context,
		);
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await store.link({ workspace: team, thing }, context);
		await Promise.all([
			store.unlink({ workspace: pi, thing }, context),
			store.unlink({ workspace: team, thing }, context),
		]);
		assert.deepEqual((await store.things.one.page({ thing }, 1, context)).items, []);
		await eventually(
			() => HOOKS.filter((hook) => hook === `deleted ${thing}`).length,
			(count) => count === 1,
		);
	});

	it("tries a failed `deleted` again: after a while in the same store, and in a fresh host on the same disk", async (t) => {
		t.mock.method(console, "error", () => {});
		let failing = true;
		const calls: string[] = [];
		const Flaky = defineThing("test.flaky", { version: 1, ticks: { use: { label: label("use") } } });
		const facet = defineFacet((host) =>
			thingServer(host, Flaky, {
				implement: () => ({}),
				deleted: async (thing) => {
					calls.push(thing);
					if (failing) throw new Error("not yet");
				},
			}),
		);
		const first = await world(context, [{ name: "flaky", facet }]);
		const things = await first.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const thing = await things.make({ kind: Flaky.name, name: "f", workspace: root, input: {}, by: BY }, context);
		await things.unlink({ workspace: root, thing }, context);
		await eventually(
			() => calls.length,
			(count) => count >= 1,
		);
		assert.equal(first.rows("pending").length, 1);
		// The host ends; a fresh one on the same file runs the delete again at its start.
		await first.stop(context);
		failing = false;
		const second = await world(context, [{ name: "flaky", facet }], { at: first.path });
		t.after(async () => {
			await second.close(context);
			await first.close(context);
		});
		await eventually(
			() => second.rows("pending").length,
			(count) => count === 0,
		);
		assert.ok(calls.length >= 2);
	});

	it("waits with a delete whose kind no plugin serves, and runs it once the plugin is back", async () => {
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await w.reload(
			BOARD_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await store.unlink({ workspace: pi, thing }, context);
		assert.equal(w.rows("pending").length, 1);
		assert.ok(!HOOKS.includes(`deleted ${thing}`));
		await w.reload(BOARD_PLUGIN, context, boardFacet);
		await eventually(
			() => w.rows("pending").length,
			(count) => count === 0,
		);
		assert.ok(HOOKS.includes(`deleted ${thing}`));
	});
});
