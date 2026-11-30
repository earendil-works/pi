// The store's write discipline and effects (`store.ts`, `one.ts`, `lifecycle.ts`): a plugin's one thing (target §3's
// `one`) seeded in Pi at the start by its plugin, once, with its declared input; a reload makes no second; `OneThing`
// names it live and, deleted, it is made again at once; linked elsewhere and unlinked from Pi it stays; a kind that
// asks for none is refused. Races and failures: two unlinks at once of a thing's two links remove it; a failed
// `deleted` is tried again (also in a fresh host on the same disk); a delete whose kind no plugin serves waits for it,
// and so does one whose family member is not installed, or installed at an older version than the thing's (target §7:
// neither part's hook runs until a member at that version or newer is back, then the member's first; also across a
// restart); one thing's `deleted` never runs twice at once. A family's one thing waits, unreported, for the member it
// names and is made once it registers, from a plugin of its own; a failed attempt is reported once per kind's and
// member's registration, and an install during a failing attempt is made with the new member.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	constant,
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
import { OneSeeding } from "../one.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import { DEVICE_HOOKS, DEVICES, Device, Local, NO_REMOTE, REMOTE, REMOTE_V1, serveDevices } from "./devices.ts";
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

/** Kind `kind`'s one thing once `OneThing` names it. */
async function oneThing(at: World, kind: string): Promise<string> {
	const one = await at.host.get(OneThing, { kind }, context);
	const thing = await until(one.thing, (id) => id !== "", within("the one thing", context));
	one.release();
	return thing;
}

const machines = (path: string) => storedRows(path, "things").filter(({ kind }) => kind === Machine.name);

describe("a plugin's one thing", () => {
	it("is seeded in Pi at the start by its plugin, once, with its input; `OneThing` names it; a reload makes no second", async (t) => {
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
		// The start's seeding pass and the kinds' arrival both asked for it: made once.
		const a = await oneThing(at.w, Machine.name);
		assert.equal(a, row?.thing);
		assert.deepEqual(calls, [`making ${a} /`]);
		await at.w.reload(THINGS.name, context);
		await at.w.reload("machine", context, at.facet);
		assert.equal(await oneThing(at.w, Machine.name), a);
		assert.equal(machines(at.w.path).length, 1);
		assert.deepEqual(calls, [`making ${a} /`]);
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
		const thing = await oneThing(at.w, Machine.name);
		await at.store.link({ workspace: leaf, thing }, context);
		await at.store.unlink({ workspace: at.pi, thing }, context);
		await at.w.reload(THINGS.name, context);
		assert.equal(await oneThing(at.w, Machine.name), thing);
		assert.equal(machines(at.w.path).length, 1);
	});

	it("is none for a kind that asks for none: `OneThing` names none of its things", async () => {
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

	it("waits with a delete whose family member is not installed, both parts' hooks, then runs them, the member's first", async () => {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const box = await store.make(
			{
				kind: Device.name,
				familyMember: "test.remote",
				name: "box",
				workspace: pi,
				input: { config: { host: "box" } },
				by: BY,
			},
			context,
		);
		DEVICE_HOOKS.length = 0;
		await w.reload(REMOTE.name, context, NO_REMOTE);
		await store.unlink({ workspace: pi, thing: box }, context);
		assert.equal(w.rows("pending").length, 1);
		// The family's plugin reloaded (its hooks registered anew): the delete still waits for the member.
		await w.reload(DEVICES.name, context);
		assert.deepEqual(DEVICE_HOOKS, []);
		assert.equal(w.rows("pending").length, 1);
		await w.reload(REMOTE.name, context, REMOTE.facet);
		await eventually(
			() => w.rows("pending").length,
			(count) => count === 0,
		);
		assert.deepEqual(DEVICE_HOOKS, [`remote deleted ${box}`, `family deleted ${box}`]);
	});

	it("waits with a delete whose member is installed at an older version than the thing's, also across a restart (Astra P54)", async (t) => {
		await w.close(context);
		const first = await world(context, [DEVICES, REMOTE]);
		const things = await first.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const box = await things.make(
			{
				kind: Device.name,
				familyMember: "test.remote",
				name: "box",
				workspace: root,
				input: { config: { host: "box" } },
				by: BY,
			},
			context,
		);
		DEVICE_HOOKS.length = 0;
		await first.reload(REMOTE.name, context, REMOTE_V1);
		await things.unlink({ workspace: root, thing: box }, context);
		// The family's plugin reloaded (its hooks registered anew): version 1's code doesn't clear a version-2 thing.
		await first.reload(DEVICES.name, context);
		assert.deepEqual(
			first.rows("pending").map(({ thing, familyMember, memberVersion }) => [thing, familyMember, memberVersion]),
			[[box, "test.remote", 2]],
		);
		// A fresh host on the same disk, still at version 1: the delete waits on; version 2 back runs it.
		await first.stop(context);
		w = await world(context, [DEVICES, { name: REMOTE.name, facet: REMOTE_V1 }], { at: first.path });
		const second = w;
		t.after(async () => {
			await second.close(context);
			await first.close(context);
		});
		store = await w.host.get(ThingsStore, {}, context);
		assert.equal(w.rows("pending").length, 1);
		await w.reload(REMOTE.name, context, REMOTE.facet);
		await eventually(
			() => w.rows("pending").length,
			(count) => count === 0,
		);
		assert.deepEqual(DEVICE_HOOKS, [`remote deleted ${box}`, `family deleted ${box}`]);
	});
});

describe("a family's one thing", () => {
	it("waits unreported for the family member it names, and is made once it registers, from a plugin of its own", async (t) => {
		// The family's plugin brings no member: its one thing can't be made yet; it waits, which is no failure.
		const reported = t.mock.method(console, "error", () => {});
		const attempts = attemptsOf(t);
		await w.close(context);
		// The local device comes from a plugin of its own, later: the kinds registry unchanged, only the family members'
		// registry tells the store.
		const family = defineFacet((host) => serveDevices(host));
		const local = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, Local, { connect: async () => "", describe: async () => "" }),
		);
		w = await world(context, [
			{ name: DEVICES.name, facet: family },
			{ name: "test-local", facet: defineFacet(() => {}) },
		]);
		store = await w.host.get(ThingsStore, {}, context);
		const one = await w.host.get(OneThing, { kind: Device.name }, context);
		// The start's attempt settled: waiting, unreported.
		await assert.rejects((await attempts.next()).seeded, /waits for its family member/);
		assert.equal(one.thing.value, "");
		assert.equal(reports(reported, `the one thing of ${Device.name}`), 0);
		await w.reload("test-local", context, local);
		const made = await until(one.thing, (thing) => thing !== "", within("the one thing", context));
		const [row] = (await store.things.one.page({ thing: made }, 1, context)).items;
		assert.deepEqual([row?.familyMember, row?.name], [Local.name, "Local"]);
		one.release();
	});

	it("reports a real failure once its member is installed, though it waited for the member before (Astra P86)", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const attempts = attemptsOf(t);
		await w.close(context);
		w = await world(context, [
			{ name: DEVICES.name, facet: defineFacet((host) => serveDevices(host)) },
			{ name: "test-local", facet: defineFacet(() => {}) },
		]);
		store = await w.host.get(ThingsStore, {}, context);
		await assert.rejects((await attempts.next()).seeded, /waits for its family member/);
		const failing = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, Local, {
				connect: async () => "",
				describe: async () => "",
				making: async () => {
					throw new Error("disk went offline");
				},
			}),
		);
		await w.reload("test-local", context, failing);
		await eventually(
			() => reports(reported, "disk went offline"),
			(count) => count === 1,
		);
		// Another plugin's reload asks again with the same registrations: failed, not reported a second time.
		attempts.clear();
		await w.reload(BOARD_PLUGIN, context);
		await assert.rejects((await attempts.next()).seeded, /disk went offline/);
		assert.equal(reports(reported, "disk went offline"), 1);
		// Another member's registration is another pair: its failure is reported too.
		await w.reload("test-local", context, { ...failing });
		await eventually(
			() => reports(reported, "disk went offline"),
			(count) => count === 2,
		);
	});

	it("is made with the kind's new hooks when its facet reloads while its old attempt is failing (Astra N3)", async (t) => {
		t.mock.method(console, "error", () => {});
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let oldCalls = 0;
		let newCalls = 0;
		/** The device family's plugin with `making` as the kind's hook, the same `Device` declaration each time. */
		const family = (making: () => Promise<void>) =>
			defineFacet((host) =>
				thingServer(host, Device, {
					making,
					implement: (args) => ({
						status: constant("ready"),
						config: () => args.config,
						setConfig: ({ config }, ctx) => args.writeConfig(config, ctx),
						doUse: async () => "",
					}),
				}),
			);
		const first = family(async () => {
			// The start's make succeeds; the make after its delete waits, then fails.
			if (++oldCalls === 1) return;
			started.resolve();
			await release.promise;
			throw new Error("the old kind hook failed");
		});
		const local = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, Local, { connect: async () => "", describe: async () => "" }),
		);
		await w.close(context);
		w = await world(context, [
			{ name: DEVICES.name, facet: first },
			{ name: "test-local", facet: local },
		]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const one = await w.host.get(OneThing, { kind: Device.name }, context);
		const seeded = await until(one.thing, (thing) => thing !== "", within("the first one thing", context));
		await store.unlink({ workspace: pi, thing: seeded }, context);
		await started.promise;
		// The kind's facet reloads (same declaration, new hooks) and asks for the one thing while the old attempt runs.
		const attempts = attemptsOf(t);
		try {
			await w.reload(
				DEVICES.name,
				context,
				family(async () => void newCalls++),
			);
			await attempts.next();
		} finally {
			release.resolve();
		}
		const remade = await until(one.thing, (thing) => thing !== "" && thing !== seeded, within("the remake", context));
		assert.equal(newCalls, 1);
		assert.ok(remade !== seeded);
		one.release();
	});

	it("is made with a member installed while an older member's attempt is failing (Astra P94)", async (t) => {
		t.mock.method(console, "error", () => {});
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let made = 0;
		const first = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, Local, {
				connect: async () => "",
				describe: async () => "",
				making: async () => {
					// The start's make succeeds; the make after its delete waits, then fails.
					if (++made === 1) return;
					started.resolve();
					await release.promise;
					throw new Error("the old member failed");
				},
			}),
		);
		await w.close(context);
		w = await world(context, [
			{ name: DEVICES.name, facet: defineFacet((host) => serveDevices(host)) },
			{ name: "test-local", facet: first },
		]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const one = await w.host.get(OneThing, { kind: Device.name }, context);
		const seeded = await until(one.thing, (thing) => thing !== "", within("the first one thing", context));
		await store.unlink({ workspace: pi, thing: seeded }, context);
		await started.promise;
		// The new member's install asks for the one thing while the old attempt runs: it joins it.
		const attempts = attemptsOf(t);
		let fresh = 0;
		const second = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, Local, {
				connect: async () => "",
				describe: async () => "",
				making: async () => void fresh++,
			}),
		);
		try {
			await w.reload("test-local", context, second);
			await attempts.next();
		} finally {
			release.resolve();
		}
		const remade = await until(one.thing, (thing) => thing !== "" && thing !== seeded, within("the remake", context));
		assert.equal(fresh, 1);
		assert.ok(remade !== seeded);
		one.release();
	});
});

/** How many reports `reported` (console.error, mocked) heard whose first argument says `text`. */
function reports(reported: { mock: { calls: { arguments: unknown[] }[] } }, text: string): number {
	return reported.mock.calls.filter((call) => String(call.arguments[0]).includes(text)).length;
}

/**
 * The device family's one-thing asks (`OneSeeding.thing`), in order: `next` the next one not taken yet (waiting for
 * it), `clear` forgets those asked so far.
 */
function attemptsOf(t: TestContext): { next(): Promise<{ readonly seeded: Promise<string> }>; clear(): void } {
	const asked: Promise<string>[] = [];
	const waiting: ((seeded: Promise<string>) => void)[] = [];
	const thing = OneSeeding.prototype.thing;
	t.mock.method(OneSeeding.prototype, "thing", function (this: OneSeeding, ...args: Parameters<typeof thing>) {
		const seeded = thing.apply(this, args);
		if (args[0] === Device.name) {
			const taker = waiting.shift();
			if (taker === undefined) asked.push(seeded);
			else taker(seeded);
		}
		return seeded;
	});
	return {
		next: () => {
			const seeded = asked.shift();
			if (seeded !== undefined) return Promise.resolve({ seeded });
			return new Promise((resolve) => waiting.push((next) => resolve({ seeded: next })));
		},
		clear: () => {
			asked.length = 0;
		},
	};
}
