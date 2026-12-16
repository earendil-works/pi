// A seeded kind's pushes and lock from the config files (`policy-push.ts`, `policy-locks.ts`, `policy-records.ts`,
// target §4 "Policy"), through a real config reader of the test host's own `pi.json` files: a field the file sets is
// pushed once, again only when the file's field changes (a person's later change stands until then); a field gone from
// the files loses its record, so set again it is pushed again; a lock gates the seed until the store reads the locked
// value, then is in force and refuses a divergent write, server code's too (a field the file doesn't set frozen at the
// value read) and keeps the seed from being hidden below Pi; the records outlast a restart; the Pi's own lock that
// can't apply is released, device policy's held closed; a push that hangs past the deadline releases the lock, and its
// late answer brings it in force only after a fresh read; nothing is pushed while a restore runs, and its end pushes
// what came meanwhile; effects close while a lock is gated (`effectsOpen`). What comes of it is told: `pi.json`'s report (each field at its own pointer, a field the kind
// doesn't have never named in the text, the lock, a kind no plugin registers waiting at its key), owners' values, and
// `FilePolicy` (the seed, the lock, the defaults).

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	type IdOf,
	isChordError,
	keyed,
	method,
	obj,
	oneOf,
	opt,
	plugin,
	type Reference,
	str,
	until,
	viewer,
} from "@earendil-works/p4/v1";
import {
	type Applied,
	checkLocks,
	effectsOpen,
	OneThing,
	policySnapshot,
	ServerRuntime,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { within } from "@earendil-works/p4/v1/testing";
import { PolicySnapshots, ThingsStore } from "../../src/things/contract.server.ts";
import { FilePolicy } from "../../src/things/file-policy.ts";
import type { PolicyNow } from "../../src/things/policy.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { deadlines, eventually } from "../until.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const lights = plugin("acme.lights");
const label = (key: string) => ({ namespace: "acme.lights", key, params: [] });

/** A light's switch and mode. */
const Values = obj({ on: bool(), mode: oneOf("auto", "manual") });

/** A seeded switch: Read gives its values, Edit its setter. */
const Switch = lights.thing("switch", {
	version: 1,
	seed: { name: "Lights", input: {} },
	input: obj({}),
	state: { on: bool(), mode: str() },
	methods: { set: method(obj({ on: opt(bool()), mode: opt(oneOf("auto", "manual")) })) },
	ticks: {
		read: { label: label("read"), gives: ["on", "mode"], atLeast: viewer },
		edit: { label: label("edit"), gives: ["read", "set"], atLeast: editor },
	},
});

type SwitchId = IdOf<typeof Switch>;

/** A thing never written: off, automatic. */
const FIRST = { on: false, mode: "auto" } as const;

const Documents = lights.document("values", {
	schema: Values,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => FIRST,
	checkpointWhen: () => true,
});

/** The switches' store: each write checks the lock in its commit. */
const Store = lights.local("store", {
	version: 1,
	params: {},
	members: {
		values: keyed(Values),
		set: method(
			obj({ thing: str<SwitchId>(), values: obj({ on: opt(bool()), mode: opt(oneOf("auto", "manual")) }) }),
		),
	},
});

/** Whether effects may act on the light's values now (`effectsOpen`). */
const Effects = lights.local("effects", { version: 1, params: {}, members: { open: bool() } });

/** The pushes the kind's `apply` was asked for, in order; `hold` (when set) holds each until it resolves. */
const pushes: Record<string, unknown>[] = [];
let hold: Promise<void> | undefined;

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

const LIGHTS = {
	name: "acme-lights",
	facet: defineFacet((host) => {
		host.serve(Effects, (_params, self) => ({ open: effectsOpen(self, Switch.name) }));
		host.serve(Store, (_params, self) => {
			const values = self.document(Documents);
			const policy = policySnapshot(self);
			return {
				values,
				set: ({ thing, values: given }, ctx) =>
					self.tx(async (tx) => {
						const draft = await tx.draft(values, thing);
						const changes: { field: string; from: string | boolean; to: string | boolean }[] = [];
						if (given.on !== undefined) {
							changes.push({ field: "on", from: draft.on, to: given.on });
							draft.on = given.on;
						}
						if (given.mode !== undefined) {
							changes.push({ field: "mode", from: draft.mode, to: given.mode });
							draft.mode = given.mode;
						}
						tx.check(() => checkLocks(policy, Switch.name, thing, changes));
						return null;
					}, ctx),
			};
		});
		thingServer(host, Switch, {
			implement: ({ thing, self }) => {
				const store = self.get(Store, {});
				const value = store.values.at(thing);
				return {
					on: () => self.derive([value], ([now]) => now.on),
					mode: () => self.derive([value], ([now]) => now.mode),
					set: (values, ctx) => store.set({ thing, values }, ctx),
				};
			},
			policy: {
				value: {
					fields: { on: bool(), mode: oneOf("auto", "manual") },
					read: async (thing, ctx) => (await (await ctx.get(Store, {})).values.get(thing, ctx)) ?? FIRST,
					apply: async (thing, values, ctx) => {
						pushes.push({ ...values });
						await hold;
						await (await ctx.get(Store, {})).set({ thing, values }, ctx);
						return Object.fromEntries(Object.keys(values).map((field) => [field, WRITTEN]));
					},
				},
				lock: { withholds: ["edit"] },
			},
		});
	}),
};

let admin: string;
let w: World;
let store: Reference<typeof Store>;
let snapshot: { readonly value: PolicyNow | undefined };
let lamp: SwitchId;
let generation = 0;

/** Writes `kinds` into the `pi.json` of `layer` (the Pi's own, or device policy's), and waits for its install. */
async function file(kinds: object, layer: "pi" | "admin" = "pi"): Promise<void> {
	const folder = layer === "pi" ? w.configDir : admin;
	const before = snapshot.value?.compiled.generation ?? 0;
	// The Pi's own file takes a key the base doesn't read (`n`): a new content each time, so the reader publishes it;
	// device policy's is closed, so a test changes its entries.
	const content = layer === "pi" ? { kinds, n: ++generation } : { kinds };
	await writeFile(join(folder, "pi.json"), JSON.stringify(content), { mode: 0o600 });
	await until(
		snapshot as Parameters<typeof until>[0],
		(now) => ((now as PolicyNow | undefined)?.compiled.generation ?? 0) > before,
		within("the file installed", context),
	);
}

/** The light's values as stored. */
async function stored() {
	return (await store.values.get(lamp, context)) ?? FIRST;
}

/** Waits until the stored values pass `done` (what the test's store shows only by a read). */
function storedUntil(done: (values: { on: boolean; mode: string }) => boolean): Promise<unknown> {
	return eventually(stored, done);
}

/** Waits until the snapshot passes `done`. */
function policyUntil(done: (now: PolicyNow) => boolean, what: string): Promise<unknown> {
	return until(
		snapshot as Parameters<typeof until>[0],
		(now) => now !== undefined && done(now as PolicyNow),
		within(what, context),
	);
}

/** A write of `values` as server code: `undefined`, or the refusal's code. */
async function write(values: { on?: boolean; mode?: "auto" | "manual" }): Promise<string | undefined> {
	try {
		await store.set({ thing: lamp, values }, context);
		return undefined;
	} catch (error) {
		if (isChordError(error)) return error.code;
		throw error;
	}
}

beforeEach(async () => {
	pushes.length = 0;
	hold = undefined;
	admin = await realpath(await mkdtemp(join(tmpdir(), "p4-admin-")));
	w = await world(context, [LIGHTS], { admin: { folder: admin } });
	store = await w.host.get(Store, {}, context);
	snapshot = await w.host.registry(PolicySnapshots, context);
	const one = await w.host.get(OneThing, { kind: Switch.name }, context);
	lamp = (await until(one.thing, (id) => id !== "", within("the seeded light", context))) as SwitchId;
	one.release();
});

afterEach(async () => {
	await w.close(context);
	await rm(admin, { recursive: true, force: true });
});

describe("pushing a file's values", () => {
	it("pushes a field once, again only when the file's field changes: a person's change stands until then", async () => {
		await file({ "acme.lights.switch": { value: { on: true } } });
		await storedUntil((now) => now.on);
		assert.deepEqual(pushes, [{ on: true }]);
		await write({ on: false });
		await file({ "acme.lights.switch": { value: { on: true } }, "acme.other": { value: { x: 1 } } });
		await file({ "acme.lights.switch": { value: { on: true, mode: "manual" } } });
		await storedUntil((now) => now.mode === "manual");
		assert.deepEqual(pushes, [{ on: true }, { mode: "manual" }], "only the field that changed");
		assert.equal((await stored()).on, false, "the person's change stands");
	});

	it("keeps its records across a restart: the same file pushes nothing again", async (t) => {
		await file({ "acme.lights.switch": { value: { on: true } } });
		await storedUntil((now) => now.on);
		await write({ on: false });
		const first = w;
		await first.stop(context);
		w = await world(context, [LIGHTS], { at: first.path, admin: { folder: admin }, configDir: first.configDir });
		// The first world's directory holds the store and the config: removed with the case, after the second closed.
		t.after(() => first.close(context));
		store = await w.host.get(Store, {}, context);
		snapshot = await w.host.registry(PolicySnapshots, context);
		await file({ "acme.lights.switch": { value: { on: true } } });
		await file({ "acme.lights.switch": { value: { on: true } }, "acme.other": { value: { x: 1 } } });
		assert.deepEqual(pushes, [{ on: true }], "recorded as pushed before the restart");
		assert.equal((await stored()).on, false, "the person's change stands");
	});

	it("drops a removed field's record: set again, it is pushed again", async () => {
		await file({ "acme.lights.switch": { value: { on: true } } });
		await storedUntil((now) => now.on);
		await write({ on: false });
		await file({});
		await file({ "acme.lights.switch": { value: { on: true } } });
		await storedUntil((now) => now.on);
		assert.deepEqual(pushes, [{ on: true }, { on: true }]);
	});
});

describe("a lock", () => {
	it("gates the seed until the store reads the locked value, then refuses a divergent write, server code's too", async () => {
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		assert.equal((await stored()).on, true);
		const entry = snapshot.value!.locked.get(Switch.name)!;
		assert.equal(entry.seed, lamp, "it binds the seeded light");
		assert.equal(await write({ on: false }), "forbidden", "a divergent write refused");
		assert.equal(await write({ on: true }), undefined, "the locked value admitted");
		assert.equal(await write({ mode: "manual" }), "forbidden", "a field the file doesn't set: kept as read");
		await file({ "acme.lights.switch": { value: { on: true } } });
		await policyUntil((now) => !now.locked.has(Switch.name) && !now.gates.has(Switch.name), "unlocked");
		assert.equal(await write({ on: false }), undefined, "writable once unlocked");
		assert.deepEqual(pushes, [{ on: true }], "nothing pushed at the unlock: the record matches");
	});

	it("keeps the seed from being hidden below Pi while locked; unlocked, it may be hidden", async () => {
		const things = await w.host.get(ThingsStore, {}, context);
		const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const by = { kind: "plugin", plugin: lights.name } as const;
		const leaf = await things.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "leaf", input: {}, by },
			context,
		);
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		const hide = () =>
			things.setSwitch({ workspace: leaf, item: { kind: "thing", thing: lamp }, shown: false }, context).then(
				() => "hidden",
				(error: unknown) => (isChordError(error) ? error.code : String(error)),
			);
		assert.equal(await hide(), "forbidden");
		await file({ "acme.lights.switch": { value: { on: true } } });
		await policyUntil((now) => !now.locked.has(Switch.name), "unlocked");
		assert.equal(await hide(), "hidden");
	});

	it("releases the Pi's own lock that can't apply, and holds device policy's closed", async () => {
		await file({ "acme.lights.switch": { value: { mode: "dimmed" }, lock: true } });
		await policyUntil((now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name), "released");
		assert.equal(await write({ mode: "manual" }), undefined, "a released lock refuses nothing");
		await file({ "acme.lights.switch": { value: { mode: "dimmed" }, lock: true } }, "admin");
		await policyUntil((now) => now.gates.get(Switch.name)?.kind === "heldClosed", "held closed");
		assert.equal(await write({ mode: "auto" }), "forbidden", "a lock held closed keeps the store as it is");
	});

	it("closes effects while a lock is held closed, open again once it's in force or gone", async () => {
		const effects = await w.host.get(Effects, {}, context);
		await until(effects.open, (open) => open, within("open with no lock", context));
		await file({ "acme.lights.switch": { value: { mode: "dimmed" }, lock: true } }, "admin");
		await policyUntil((now) => now.gates.get(Switch.name)?.kind === "heldClosed", "held closed");
		await until(effects.open, (open) => !open, within("closed while held closed", context));
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } }, "admin");
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		await until(effects.open, (open) => open, within("open once in force", context));
		effects.release();
	});

	it("releases a lock whose push outlasts its deadline; the late answer brings it in force after a fresh read", async (t) => {
		const armed = deadlines(t);
		const { promise, resolve } = Promise.withResolvers<void>();
		hold = promise;
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
		await eventually(
			async () => pushes.length,
			(n) => n === 1,
		);
		const deadline = (await eventually(
			// The lock's deadline as armed last (binding the lock armed it anew): a minute from its request (other waits arm
			// their own timeouts).
			async () => armed.findLast(({ ms }) => ms > 50_000 && ms <= 60_000),
			(found) => found !== undefined,
		))!;
		deadline.pass();
		await policyUntil((now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name), "released");
		resolve();
		await policyUntil((now) => now.locked.has(Switch.name), "in force after the late answer");
		assert.equal((await stored()).on, true);
	});
});

describe("what comes of the files", () => {
	it("is reported per field and lock, an unknown field unnamed; FilePolicy names the seed, lock and defaults", async () => {
		await file({
			"acme.lights.switch": { value: { on: true, colour: "red" }, lock: true },
			"acme.lamps.dimmer": { value: { level: 3 } },
		});
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		const runtime = (await w.host.registry(ServerRuntime, context)).value;
		const entries = await eventually(
			async () => {
				const [report] = (await runtime.config.reports(context)).filter(({ name }) => name === "pi.json");
				return (report?.entries ?? []).filter(({ reporter }) => reporter === "pi.things.policy-values");
			},
			(found) =>
				found.some(({ text }) => text === "on: pushed") && found.some(({ text }) => text.startsWith("locked")),
		);
		assert.deepEqual(
			entries.map(({ at, status, text }) => [at, status, text]).sort(),
			[
				["/kinds/acme.lights.switch/lock", "applied", "locked: on, mode"],
				["/kinds/acme.lights.switch/value", "applied", "on: pushed"],
				["/kinds/acme.lights.switch/value", "not-applied", "this field: This kind has no such field."],
				["/kinds/acme.lamps.dimmer", "waiting", "waiting for acme.lamps"],
			].sort(),
		);
		assert.ok(!JSON.stringify(entries).includes("red"), "no file value in the report");
		const things = await w.host.get(ThingsStore, {}, context);
		const values = things.policyValues.value!;
		assert.deepEqual(
			values.entries
				.find(({ key }) => key === Switch.name)!
				.fields.map(({ field, known, state }) => [field, known, state.kind]),
			[
				["on", true, "pushed"],
				["colour", false, "leftOut"],
			],
		);
		const view = await w.host.get(FilePolicy, {}, context);
		assert.deepEqual(view.kinds.value, [
			{ kind: Switch.name, seed: lamp, lock: { by: "pi", fields: ["on", "mode"], state: "inForce" }, defaults: [] },
		]);
		await file({ "acme.lights.switch": { value: { on: true } } });
		await until(view.kinds, (rows) => rows[0]?.lock === null, within("unlocked", context));
		assert.deepEqual(view.kinds.value[0]?.defaults, [{ field: "on", by: "pi" }]);
		view.release();
	});
});

describe("a restore", () => {
	it("pushes nothing while it runs; its end pushes what came meanwhile", async () => {
		const things = await w.host.get(ThingsStore, {}, context);
		const { restore } = await things.beginRestore({ kind: Switch.name }, context);
		await file({ "acme.lights.switch": { value: { on: true } } });
		assert.deepEqual(pushes, [], "nothing pushed while the restore runs");
		await things.endRestore({ restore }, context);
		await storedUntil((now) => now.on);
		assert.deepEqual(pushes, [{ on: true }]);
	});
});
