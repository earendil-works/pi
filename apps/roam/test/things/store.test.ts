// The store's write discipline and effects (`store.ts`, `one.ts`, `lifecycle.ts`): a plugin's one thing (target §3's
// `one`) seeded in Pi at the start by its plugin, once, with its declared input; a reload makes no second; `OneThing`
// names it; it is fixed in Pi (no unlink, move or link elsewhere, for server code and for the owner over the wire, its
// row marked fixed); a kind that asks for none is refused; a kind registered once the store is live gets its one thing
// too, its `making` reaching other objects (`ctx.get`). Races and failures: two unlinks at once of a thing's two
// links remove it; a failed `deleted` is tried again (also in a fresh host on the same disk); a delete whose kind no
// plugin serves waits for it (a kind implementing an interface: for its own plugin, not the interface owner's); one
// thing's `deleted` never runs twice at once. A one thing's failed attempt is reported once per kind's registration,
// and a reload of its kind's plugin during a failing attempt makes it with the new hooks.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type KindName,
	method,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	type Source,
	str,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { OneThing, thingInterface, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { KindHooks, ThingsStore } from "../../src/things/contract.server.ts";
import { OneSeeding } from "../../src/things/one.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { DEVICE_HOOKS, DEVICES, Device, Local, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { BOARD_PATH, Board, boardFacet, HOOKS, TestArea } from "./kinds.ts";
import { storedRows, THINGS, type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

const label = (key: string) => ({ namespace: "test", key, params: [] });

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	HOOKS.length = 0;
});

afterEach(() => w.close(context));

/** A kind with a one thing: this device, its folder as its make input. */
const Machine = testNames.thing("machine", {
	version: 1,
	methods: { doUse: method() },
	ticks: { use: { label: label("use"), gives: ["doUse"] } },
	input: obj({ folder: str() }),
	seed: { name: "This machine", input: { folder: "/" } },
});

/** A second kind with a one thing: a lamp. */
const Lamp = testNames.thing("lamp", {
	version: 1,
	methods: { doUse: method() },
	ticks: { use: { label: label("use"), gives: ["doUse"] } },
	input: obj({}),
	seed: { name: "Lamp", input: {} },
});

/** A world with the machine kind's plugin, its hooks recorded in `calls`, and `more` plugins. */
async function machineWorld(t: TestContext, calls: string[], more: readonly PluginFacet<PiRoamPrincipal>[] = []) {
	const facet = defineFacet((host) =>
		thingServer(host, Machine, {
			implement: () => ({ doUse: async () => null }),
			making: async ({ thing, input }) => void calls.push(`making ${thing} ${input.folder}`),
			deleted: async (thing) => void calls.push(`deleted ${thing}`),
		}),
	);
	const at = await world(context, [{ name: "machine", facet }, ...more]);
	t.after(() => at.close(context));
	const things = await at.host.get(ThingsStore, {}, context);
	const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	return { w: at, store: things, pi: root, facet };
}

/** Kind `kind`'s one thing once `OneThing` names it. */
async function oneThing(at: World, kind: KindName) {
	const one = await at.host.get(OneThing, { kind }, context);
	const thing = await until(one.thing, (id) => id !== "", within("the one thing", context));
	one.release();
	return thing;
}

/** A refusal as `<code> <message key>`. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
	} catch (error) {
		if (!isChordError(error)) throw error;
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return `${error.code} ${details?.message?.key ?? ""}`.trim();
	}
	throw new Error("refusal: it was not refused");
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
		assert.deepEqual([row?.name, row?.madeByKey], ["This machine", "plugin/test"]);
		assert.deepEqual(
			at.w
				.rows("places")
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

	it("is fixed in Pi: server code may not remove or move it; its row is marked fixed", async (t) => {
		const calls: string[] = [];
		const at = await machineWorld(t, calls);
		const thing = await oneThing(at.w, Machine.name);
		const leaf = await at.store.makeWorkspace(
			{ kind: TestArea.name, workspace: at.pi, name: "leaf", input: {}, by: BY },
			context,
		);
		assert.equal(await refusal(at.store.remove({ workspace: at.pi, thing }, context)), "invalid fixedStays");
		assert.equal(
			await refusal(at.store.move({ workspace: leaf, from: at.pi, thing }, context)),
			"invalid fixedStays",
		);
		assert.deepEqual(
			machines(at.w.path).map((row) => [row.thing, row.fixed]),
			[[thing, 1]],
		);
		assert.deepEqual(
			calls.filter((call) => call.startsWith("deleted")),
			[],
		);
	});

	it("is refused Delete and Move to the owner over the wire, an Admin from Pi down", async (t) => {
		const at = await machineWorld(t, []);
		const thing = await oneThing(at.w, Machine.name);
		const { person, name } = await at.store.machineOwner({}, context);
		const leaf = await at.store.makeWorkspace(
			{ kind: TestArea.name, workspace: at.pi, name: "leaf", input: {}, by: BY },
			context,
		);
		await at.w.host.root(
			async (ctx) => {
				const inPi = await ctx.get(Workspace, { workspace: at.pi }, { readyTimeout: 500 });
				const inLeaf = await ctx.get(Workspace, { workspace: leaf }, { readyTimeout: 500 });
				await until(inPi.state, () => inPi.removeThing !== undefined, within("Move in Pi", ctx));
				await until(inLeaf.state, () => inLeaf.moveThing !== undefined, within("Move in the leaf", ctx));
				assert.equal(await refusal(inPi.removeThing!({ thing }, ctx)), "invalid fixedStays");
				assert.equal(await refusal(inLeaf.moveThing!({ thing, from: at.pi }, ctx)), "invalid fixedStays");
			},
			context,
			{ principal: { kind: "person", person: person, name } },
		);
		assert.equal(await oneThing(at.w, Machine.name), thing);
	});

	it("is made for a kind registered once the store is live, its making reaching another object", async (t) => {
		// A plugin loaded at the start without its seeded kind, which a reload brings; the machine's one thing made as
		// the store went live (its seeding done: the store's going live has nothing left to seed).
		const late = { name: "late-lamp", facet: defineFacet(() => {}) };
		const at = (await machineWorld(t, [], [late])).w;
		await oneThing(at, Machine.name);
		const made: string[] = [];
		const Notes = testNames.local("lamp-notes", {
			version: 1,
			params: {},
			members: { note: method(obj({ thing: str() })) },
		});
		const facet = defineFacet((host) => {
			host.serve(Notes, () => ({
				note: async ({ thing }) => {
					made.push(thing);
					return null;
				},
			}));
			thingServer(host, Lamp, {
				implement: () => ({ doUse: async () => null }),
				making: async ({ thing }, ctx) => {
					await (await ctx.get(Notes, {})).note({ thing }, ctx);
				},
			});
		});
		await at.reload(late.name, context, facet);
		const thing = await oneThing(at, Lamp.name);
		assert.deepEqual(made, [thing], "made through its making, which reached the notes");
	});

	it("is none for a kind that asks for none: `OneThing` names none of its things", async () => {
		await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		const one = await w.host.get(OneThing, { kind: Board.name }, context);
		assert.equal(one.thing.value, "");
		one.release();
	});
});

describe("races, failures and restarts", () => {
	it("two removals at once of a thing remove it, its `deleted` run once", async () => {
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await Promise.allSettled([
			store.remove({ workspace: pi, thing }, context),
			store.remove({ workspace: pi, thing }, context),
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
		const Flaky = testNames.thing("flaky", { version: 1, ticks: { use: { label: label("use") } } });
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
		const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const thing = await things.make({ kind: Flaky.name, name: "f", workspace: root, input: {}, by: BY }, context);
		await things.remove({ workspace: root, thing }, context);
		await eventually(
			() => calls.length,
			(count) => count >= 1,
		);
		assert.equal(first.runs("pi.things.retire"), 1);
		// The host ends; a fresh one on the same file runs the delete again at its start.
		await first.stop(context);
		failing = false;
		const second = await world(context, [{ name: "flaky", facet }], { at: first.path });
		t.after(async () => {
			await second.close(context);
			await first.close(context);
		});
		await eventually(
			() => second.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.ok(calls.length >= 2);
	});

	it("waits with a delete whose kind no plugin serves, and runs it once the plugin is back", async () => {
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet(() => {}),
		);
		await store.remove({ workspace: pi, thing }, context);
		assert.equal(w.runs("pi.things.retire"), 1);
		assert.ok(!HOOKS.includes(`deleted ${thing}`));
		await w.reload(BOARD_PATH, context, boardFacet);
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.ok(HOOKS.includes(`deleted ${thing}`));
	});

	it("waits with an implementing kind's delete for its own plugin, not the interface owner's, then runs its hook", async () => {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const box = await store.make(
			{ kind: Remote.name, name: "box", workspace: pi, input: { address: { host: "box" } }, by: BY },
			context,
		);
		DEVICE_HOOKS.length = 0;
		await w.reload(REMOTE.name, context, NO_REMOTE);
		await store.remove({ workspace: pi, thing: box }, context);
		assert.equal(w.runs("pi.things.retire"), 1);
		// The interface owner's plugin reloaded (its kinds registered anew): the delete still waits for the remote kind.
		await w.reload(DEVICES.name, context);
		assert.deepEqual(DEVICE_HOOKS, []);
		assert.equal(w.runs("pi.things.retire"), 1);
		await w.reload(REMOTE.name, context, REMOTE.facet);
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(DEVICE_HOOKS, [`remote deleted ${box}`]);
	});
});

describe("an implementing kind's one thing", () => {
	/** The device interface's owner plugin with `making` as its local device's hook. */
	const devices = (making: () => Promise<void>) =>
		defineFacet((host) => {
			thingInterface(host, Device);
			thingServer(host, Local, {
				making,
				implement: () => ({ status: constant("ready" as const), doUse: async () => "" }),
			});
		});

	it("reports a failed attempt once per registration of its kind (Astra P86)", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const attempts = attemptsOf(t);
		await w.close(context);
		const failing = devices(async () => {
			throw new Error("disk went offline");
		});
		w = await world(context, [{ name: DEVICES.name, facet: failing }]);
		store = await w.host.get(ThingsStore, {}, context);
		await assert.rejects((await attempts.next()).seeded, /disk went offline/);
		await eventually(
			() => reports(reported, "disk went offline"),
			(count) => count === 1,
		);
		// Another plugin's reload asks again with the same registration: failed, not reported a second time.
		attempts.clear();
		await w.reload(BOARD_PATH, context);
		await assert.rejects((await attempts.next()).seeded, /disk went offline/);
		assert.equal(reports(reported, "disk went offline"), 1);
		// The kind's plugin reloaded is another registration: its failure is reported too.
		await w.reload(DEVICES.name, context, { ...failing });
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
		const first = devices(async () => {
			// The start's make fails at once; the next one (asked when another plugin reloads) waits, then fails.
			if (++oldCalls === 1) throw new Error("the old kind hook failed");
			started.resolve();
			await release.promise;
			throw new Error("the old kind hook failed");
		});
		await w.close(context);
		w = await world(context, [{ name: DEVICES.name, facet: first }]);
		store = await w.host.get(ThingsStore, {}, context);
		const one = await w.host.get(OneThing, { kind: Local.name }, context);
		// Another plugin's reload asks for the one thing again: that attempt waits in the old hook.
		const asked = w.reload(BOARD_PATH, context);
		await started.promise;
		// The kind's facet reloads (same declaration, new hooks) while the old attempt runs: once its hooks are in, the
		// old attempt fails, and its retry uses the new registration.
		const hooks = await w.host.registry(KindHooks, context);
		const old = hooks.value.get(Local.name)?.value;
		const reloaded = w.reload(
			DEVICES.name,
			context,
			devices(async () => void newCalls++),
		);
		try {
			await until(hooks, (now) => now.get(Local.name)?.value !== old, within("the new hooks", context));
		} finally {
			release.resolve();
		}
		await Promise.all([asked, reloaded]);
		await until(one.thing, (thing) => thing !== "", within("the one thing, with the new hooks", context));
		assert.equal(newCalls, 1);
		one.release();
	});
});

/** How many reports `reported` (console.error, mocked) heard whose first argument says `text`. */
function reports(reported: { mock: { calls: { arguments: unknown[] }[] } }, text: string): number {
	return reported.mock.calls.filter((call) => String(call.arguments[0]).includes(text)).length;
}

/**
 * The local device's one-thing asks (`OneSeeding.thing`), in order: `next` the next one not taken yet (waiting for
 * it), `clear` forgets those asked so far.
 */
function attemptsOf(t: TestContext): { next(): Promise<{ readonly seeded: Promise<string> }>; clear(): void } {
	const asked: Promise<string>[] = [];
	const waiting: ((seeded: Promise<string>) => void)[] = [];
	const thing = OneSeeding.prototype.thing;
	t.mock.method(OneSeeding.prototype, "thing", function (this: OneSeeding, ...args: Parameters<typeof thing>) {
		const seeded = thing.apply(this, args);
		if (args[0] === Local.name) {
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
