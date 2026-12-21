// A seeded kind's pushes and lock from the config files (`policy-push.ts`, `policy-locks.ts`, `policy-records.ts`,
// target §4 "Policy"), through a real config reader of the test host's own `pi.json` files: a field the file sets is
// pushed once, again only when the file's field changes (a person's later change stands until then); a field gone from
// the files loses its record, so set again it is pushed again; a lock gates the seed until the store reads the locked
// value, then is in force and refuses a divergent write, server code's too (a field the file doesn't set frozen at the
// value read) and keeps the seed from being hidden below Pi; the records outlast a restart; the Pi's own lock that
// can't apply is released, device policy's held closed; a push that hangs past the deadline releases the lock, and its
// late answer brings it in force only after a fresh read; nothing is pushed while a restore runs, and its end pushes
// what came meanwhile; effects close while a lock is gated (`effectsOpen`).
// Pushes: the record cleared before a push; a store from before the records opens with none (every entry pushed once);
// the record names the value pushed (a file that moved on meanwhile is pushed again); a field whose push failed is
// retried alone with no file event, its sibling's later change standing.
// A lock's states: the seed the store has frozen from the install; a locked field waiting on a seed keeps the lock
// gated until its deadline (released then, saying what for); a retry after a real deadline gets a minute of its own; a
// read made before a release is made again under a new gate; a request's deadline is its own though an older push
// hangs; unlocking over a value a person picked pushes nothing; a weaker layer's invalid field doesn't close a stronger
// lock; a store already matching is settled with one read; a hook that throws is settled and reported before the retry.
// Records and removals: an answer from before a removal is refused once the field is named again (its sibling's
// recorded); a record that fails to write is kept and written later, the push never repeated; nothing counts as removed
// while a layer can't be read; a delete a restore refused runs at its end; a removal is forgotten once nothing older
// is left.
// A lock on a seed not made yet: gated from a fresh Pi's start, bound to none, the seed's making waking the step with
// no other file event (a value with no lock pushed then too); with the seed never made, the Pi's own lock released at
// its deadline saying what it waits for, device policy's held closed, in force once the seed is made. Across a reload
// of the kind's plugin: the old registration's push, stalled before its write, finishes once (never cancelled, never
// repeated), and the new registration's step runs its own hooks and puts the lock in force for it.
// A lock's edges: gated, the seed answers server code only; in force, people lose Edit and server code keeps it; a lock
// with no value freezes every field at the value read; a request runs one step (its own bind
// and settle wake nothing); an answer a restore refused to record is kept and written first after it, a person's edit
// then standing.
// What comes of it is told: `pi.json`'s report (each field at its own pointer, a field the kind doesn't have never named
// in the text, the lock, a kind no plugin registers waiting at its key; a typo with a slash left out, values on a
// workspace kind problems, the kind's plugin's own reason in its words by the messages its hook hands over), owners'
// values, and `FilePolicy` (the seed, the lock, the defaults).
// A server per case: each case writes the files, the store and the clock its own way.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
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
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	type Applied,
	type Converted,
	checkLocks,
	effectsOpen,
	type FieldInput,
	OneThing,
	policySnapshot,
	ServerRuntime,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { editorIn } from "../../src/api/v1/testing/kind-server.ts";
import { PolicySnapshots, ThingsStore } from "../../src/things/contract.server.ts";
import { FilePolicy } from "../../src/things/file-policy.ts";
import type { PolicyNow } from "../../src/things/policy.ts";
import { PushRecords } from "../../src/things/policy-records.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { deadlines, eventually } from "../until.ts";
import { TestArea } from "./kinds.ts";
import { storedRows, type World, world } from "./world.ts";

const lights = plugin("acme.lights");

/** The fixture plugin's own reasons, handed to its value hook (`policy.value.messages`). */
const lightsMessages = lights.messages({ en: { modeUnknown: "This mode isn't known here." } });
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

/**
 * How the kind's hooks behave in a case: `convert` held until `converting` resolves, `mode` answered waiting on a seed
 * never made (`waitMode`); the first `throwReads` reads throw, every read after the first held until `later`
 * resolves; `apply` held after its store write until `applied` resolves; `failOnce` names a field `apply` answers
 * failed (a retry may help) the first time; `leaveOutMode` leaves `mode` out with the plugin's own reason; the seed's
 * `making` held until `making` resolves (`madeStarted` told when it begins). Counted: conversions and reads.
 */
let hooks: {
	making?: Promise<void>;
	madeStarted?: () => void;
	converting?: Promise<void>;
	waitMode?: boolean;
	throwReads?: number;
	later?: Promise<void>;
	applied?: Promise<void>;
	failOnce?: string;
	leaveOutMode?: boolean;
} = {};
let conversions = 0;
let reads = 0;

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

/** That `apply` couldn't write a field now (a retry may help). */
const FAILED: Applied = { kind: "failed", why: { namespace: "acme.lights", key: "busy", params: [] }, retry: true };

/** A field waiting on a seeded thing never made (the test area's kind has none). */
const WAITING = { kind: "waiting", on: TestArea.name } as const;

/** Field input `input` converted as it is, an invalid one left out. */
function asIs<V>(input: FieldInput): Converted<V> {
	return input.kind === "invalid"
		? { kind: "leftOut", why: input.why }
		: { kind: "converted", value: input.value as V };
}

/** The registration each conversion and push ran under, in order (`lightsFacet`'s label). */
const ranUnder: string[] = [];

/** The lights' plugin's facet, its hooks recording `label` in `ranUnder` (a reload gives a new label). */
const lightsFacet = (label: string) =>
	defineFacet((host) => {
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
						tx.check(() => checkLocks(policy, Switch.name, thing, changes, ctx));
						return null;
					}, ctx),
			};
		});
		thingServer(host, Switch, {
			making: async () => {
				hooks.madeStarted?.();
				await hooks.making;
			},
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
					convert: async (_thing, { on, mode }) => {
						conversions++;
						ranUnder.push(`${label} convert`);
						await hooks.converting;
						return {
							...(on === undefined ? {} : { on: asIs<boolean>(on) }),
							...(mode === undefined
								? {}
								: {
										mode:
											hooks.leaveOutMode === true
												? { kind: "leftOut", why: lightsMessages.message("modeUnknown") }
												: hooks.waitMode === true
													? WAITING
													: asIs<"auto" | "manual">(mode),
									}),
						};
					},
					read: async (thing, ctx) => {
						reads++;
						if (reads <= (hooks.throwReads ?? 0)) throw new Error("test: the store can't be read");
						if (reads > 1) await hooks.later;
						return (await (await ctx.get(Store, {})).values.get(thing, ctx)) ?? FIRST;
					},
					apply: async (thing, values, ctx) => {
						pushes.push({ ...values });
						ranUnder.push(`${label} apply`);
						await hold;
						await (await ctx.get(Store, {})).set({ thing, values }, ctx);
						await hooks.applied;
						const failing = hooks.failOnce;
						hooks.failOnce = undefined;
						return Object.fromEntries(
							Object.keys(values).map((field) => [field, field === failing ? FAILED : WRITTEN]),
						);
					},
					messages: lightsMessages,
				},
				lock: { withholds: ["edit"] },
			},
		});
	});

const LIGHTS = { name: "acme-lights", facet: lightsFacet("A") };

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

/** The switch's lock now: being applied, held closed, in force, or released. */
function lockState(): string {
	return (
		snapshot.value?.gates.get(Switch.name)?.kind ?? (snapshot.value?.locked.has(Switch.name) ? "inForce" : "released")
	);
}

/** The records' table in the things store's SQLite file. */
const PUSHED_TABLE = "pi.things.store:pi.things.policy-pushed";

/** Waits until a step of the installed generation reported the switch's field `field` as `state` (owners' values). */
async function reported(field: string, state: string): Promise<void> {
	const things = await w.host.get(ThingsStore, {}, context);
	const generation = snapshot.value!.compiled.generation;
	await until(
		things.policyValues,
		(values) =>
			values?.generation === generation &&
			values.entries.some(
				({ key, fields }) =>
					key === Switch.name && fields.some((row) => row.field === field && row.state.kind === state),
			),
		within(`${field} reported ${state}`, context),
	);
}

/**
 * Starts a fresh Pi (a store of its own) in place of the case's, its `pi.json` (the Pi's own, or device policy's)
 * holding `kinds` from the start and its light's making held: resolves once the making waits, with how to let it go.
 */
async function freshPi(t: TestContext, kinds: object, layer: "pi" | "admin" = "pi"): Promise<() => void> {
	await w.close(context);
	const configDir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-config-")));
	t.after(() => rm(configDir, { recursive: true, force: true }));
	await writeFile(join(layer === "pi" ? configDir : admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
	const making = Promise.withResolvers<void>();
	const started = Promise.withResolvers<void>();
	hooks.making = making.promise;
	hooks.madeStarted = started.resolve;
	t.after(() => making.resolve());
	w = await world(context, [LIGHTS], { admin: { folder: admin }, configDir });
	store = await w.host.get(Store, {}, context);
	snapshot = await w.host.registry(PolicySnapshots, context);
	await started.promise;
	return making.resolve;
}

/** The light's seeded thing, once made. */
async function seededLight(): Promise<SwitchId> {
	const one = await w.host.get(OneThing, { kind: Switch.name }, context);
	try {
		return (await until(one.thing, (id) => id !== "", within("the seeded light", context))) as SwitchId;
	} finally {
		one.release();
	}
}

/** Restarts the host on the same store and config folder; the first one's folder removed with the case. */
async function restart(t: TestContext, before?: () => Promise<void>): Promise<void> {
	const first = w;
	await first.stop(context);
	await before?.();
	w = await world(context, [LIGHTS], { at: first.path, admin: { folder: admin }, configDir: first.configDir });
	t.after(() => first.close(context));
	store = await w.host.get(Store, {}, context);
	snapshot = await w.host.registry(PolicySnapshots, context);
}

beforeEach(async () => {
	pushes.length = 0;
	ranUnder.length = 0;
	hold = undefined;
	hooks = {};
	conversions = 0;
	reads = 0;
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
	w = await world(context, [LIGHTS], { admin: { folder: admin } });
	store = await w.host.get(Store, {}, context);
	snapshot = await w.host.registry(PolicySnapshots, context);
	lamp = await seededLight();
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

	it("clears a field's record before its push: a stop during the push pushes it again at the next start", async () => {
		await file({ "acme.lights.switch": { value: { on: true } } });
		await reported("on", "pushed");
		const record = () => storedRows(w.path, "policy-pushed").filter(({ field }) => field === "on");
		assert.equal(record().length, 1, "recorded once pushed");
		const applied = Promise.withResolvers<void>();
		hooks.applied = applied.promise;
		try {
			await file({ "acme.lights.switch": { value: { on: false } } });
			await eventually(
				async () => pushes.length,
				(n) => n === 2,
			);
			assert.deepEqual(record(), [], "the record is cleared before the push");
		} finally {
			applied.resolve();
		}
	});

	it("keeps its records across a restart: the same file pushes nothing again", async (t) => {
		await file({ "acme.lights.switch": { value: { on: true } } });
		await storedUntil((now) => now.on);
		await write({ on: false });
		await restart(t);
		await file({ "acme.lights.switch": { value: { on: true } } });
		await file({ "acme.lights.switch": { value: { on: true } }, "acme.other": { value: { x: 1 } } });
		assert.deepEqual(pushes, [{ on: true }], "recorded as pushed before the restart");
		assert.equal((await stored()).on, false, "the person's change stands");
	});

	it("opens a store from before the records: the table made empty, so the first start pushes every entry once", async (t) => {
		await file({ "acme.lights.switch": { value: { on: true } } });
		await reported("on", "pushed");
		assert.equal(await write({ on: false }), undefined);
		await restart(t, async () => {
			// The store as a version without the records left it: no table, no catalog record of it.
			const db = new DatabaseSync(w.path);
			try {
				db.exec(`DROP TABLE "${PUSHED_TABLE}"`);
				db.prepare("DELETE FROM chord_tables WHERE name = ?").run(PUSHED_TABLE);
			} finally {
				db.close();
			}
		});
		await file({ "acme.lights.switch": { value: { on: true } } });
		await reported("on", "pushed");
		assert.deepEqual(pushes, [{ on: true }, { on: true }], "pushed again: nothing recorded it");
		assert.equal((await stored()).on, true);
	});

	it("records the value it pushed: a file that moved on while it pushed is pushed again", async () => {
		await file({ "acme.lights.switch": { value: { mode: "manual" } } });
		await storedUntil((now) => now.mode === "manual");
		const applied = Promise.withResolvers<void>();
		hooks.applied = applied.promise;
		try {
			await file({ "acme.lights.switch": { value: { mode: "auto" } } });
			await eventually(
				async () => pushes.length,
				(n) => n === 2,
			);
			await file({ "acme.lights.switch": { value: { mode: "manual" } } });
			applied.resolve();
			await eventually(
				async () => pushes.length,
				(n) => n === 3,
			);
			await storedUntil((now) => now.mode === "manual");
			assert.deepEqual(pushes, [{ mode: "manual" }, { mode: "auto" }, { mode: "manual" }]);
		} finally {
			applied.resolve();
		}
	});

	it("retries only the field whose push failed, with no file event; a person's change of its sibling stands", async () => {
		hooks.failOnce = "mode";
		const applied = Promise.withResolvers<void>();
		hooks.applied = applied.promise;
		await file({ "acme.lights.switch": { value: { on: true, mode: "manual" } } });
		await eventually(
			async () => pushes.length,
			(n) => n === 1,
		);
		hooks.applied = undefined;
		applied.resolve();
		await reported("mode", "failed");
		assert.equal(await write({ on: false }), undefined);
		await eventually(
			async () => pushes.length,
			(n) => n === 2,
		);
		await storedUntil((now) => now.mode === "manual");
		assert.deepEqual(pushes, [{ on: true, mode: "manual" }, { mode: "manual" }], "only the failed field again");
		assert.equal((await stored()).on, false, "the sibling's change stands");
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

describe("a lock's states", () => {
	it("freezes the seed the store already has from the request's install, before its conversion", async () => {
		const converting = Promise.withResolvers<void>();
		hooks.converting = converting.promise;
		try {
			await file({ "acme.lights.switch": { value: { on: true }, lock: true } }, "admin");
			await eventually(
				async () => conversions,
				(n) => n > 0,
			);
			assert.equal(snapshot.value!.gates.get(Switch.name)?.seed, lamp, "bound at the install");
			assert.equal(await write({ mode: "manual" }), "forbidden", "a divergent write refused while converting");
		} finally {
			converting.resolve();
		}
	});

	it("stays gated while a locked field waits on a seed, an independent field pushed; released at the deadline, saying what for", async (t) => {
		const armed = deadlines(t);
		hooks.waitMode = true;
		await file({ "acme.lights.switch": { value: { on: true, mode: "manual" }, lock: true } });
		await reported("mode", "waiting");
		assert.equal((await stored()).on, true, "the independent field pushed");
		assert.equal(lockState(), "applying");
		const deadline = (await eventually(
			async () => armed.findLast(({ ms }) => ms > 50_000 && ms <= 60_000),
			(found) => found !== undefined,
		))!;
		deadline.pass();
		await policyUntil((now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name), "released");
		const things = await w.host.get(ThingsStore, {}, context);
		const lock = await until(
			things.policyValues,
			(values) => values?.entries.find(({ key }) => key === Switch.name)?.lock?.kind === "released",
			within("the lock reported released", context),
		);
		const released = lock!.entries.find(({ key }) => key === Switch.name)!.lock!;
		assert.deepEqual(released.kind === "released" && [released.why.key, released.why.params], [
			"policyLockWaiting",
			[TestArea.name],
		]);
	});

	it("comes in force once a push answered after its deadline really passed: gated again with a minute of its own", async (t) => {
		const armed = deadlines(t);
		const now = Date.now.bind(Date);
		let offset = 0;
		t.mock.method(Date, "now", () => now() + offset);
		const { promise, resolve } = Promise.withResolvers<void>();
		hold = promise;
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
		await eventually(
			async () => pushes.length,
			(n) => n === 1,
		);
		const deadline = (await eventually(
			async () => armed.findLast(({ ms }) => ms > 50_000 && ms <= 60_000),
			(found) => found !== undefined,
		))!;
		offset = 61_000;
		deadline.pass();
		await policyUntil((now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name), "released");
		resolve();
		await policyUntil((now) => now.locked.has(Switch.name), "in force after the late answer");
	});

	it("reads again under a new gate when the deadline released it while it read: then in force", async (t) => {
		const armed = deadlines(t);
		const later = Promise.withResolvers<void>();
		hooks.later = later.promise;
		try {
			await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
			await eventually(
				async () => reads,
				(n) => n === 2,
			);
			assert.equal((await stored()).on, true);
			armed.findLast(({ ms }) => ms > 50_000 && ms <= 60_000)!.pass();
			await policyUntil(
				(now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name),
				"released during the read",
			);
			later.resolve();
			await policyUntil((now) => now.locked.has(Switch.name), "in force after a fresh read");
			assert.equal(reads, 3, "the read made before the release isn't the one that settles");
		} finally {
			later.resolve();
		}
	});

	it("gives a lock request its own deadline though an older step still runs its push", async (t) => {
		const armed = deadlines(t);
		const { promise, resolve } = Promise.withResolvers<void>();
		hold = promise;
		try {
			await file({ "acme.lights.switch": { value: { on: true } } });
			await eventually(
				async () => pushes.length,
				(n) => n === 1,
			);
			await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
			const deadline = (await eventually(
				async () => armed.findLast(({ ms }) => ms > 50_000 && ms <= 60_000),
				(found) => found !== undefined,
			))!;
			deadline.pass();
			await policyUntil(
				(now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name),
				"released at its own deadline while the older push hangs",
			);
		} finally {
			resolve();
		}
		await policyUntil((now) => now.locked.has(Switch.name), "in force once the push answered");
	});

	it("unlocked after a lock over a value a person picked: nothing pushed, the record already says it", async () => {
		await file({ "acme.lights.switch": { value: { mode: "manual" } } });
		await storedUntil((now) => now.mode === "manual");
		assert.equal(await write({ mode: "auto" }), undefined);
		await file({ "acme.lights.switch": { value: { mode: "auto" }, lock: true } });
		await policyUntil((now) => now.locked.has(Switch.name), "in force over the person's value");
		await file({ "acme.lights.switch": { value: { mode: "auto" } } });
		await policyUntil((now) => !now.locked.has(Switch.name) && !now.gates.has(Switch.name), "unlocked");
		await reported("mode", "pushed");
		assert.deepEqual(pushes, [{ mode: "manual" }], "nothing pushed at the lock nor at the unlock");
	});

	it("doesn't hold device policy's lock closed for a weaker layer's invalid field: that field reported left out", async () => {
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } }, "admin");
		await policyUntil((now) => now.locked.has(Switch.name), "the admin's lock in force");
		await file({ "acme.lights.switch": { value: { mode: "dimmed" } } });
		await reported("on", "pushed");
		const things = await w.host.get(ThingsStore, {}, context);
		const own = things.policyValues.value!.entries.find(({ layer, key }) => layer === "pi" && key === Switch.name);
		assert.equal(own?.fields.find(({ field }) => field === "mode")?.state.kind, "leftOut");
		assert.equal(lockState(), "inForce");
	});

	it("settles with the step's own read when the store already holds the locked values: one read, no push", async () => {
		await write({ on: true });
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		await reported("on", "pushed");
		assert.deepEqual({ reads, pushes }, { reads: 1, pushes: [] });
	});

	it("settles and reports a read that throws before Chord's backoff runs it again, then comes in force", async () => {
		const later = Promise.withResolvers<void>();
		hooks.throwReads = 1;
		hooks.later = later.promise;
		try {
			await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
			await policyUntil(
				(now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name),
				"released when the read threw",
			);
			await reported("on", "failed");
			later.resolve();
			await policyUntil((now) => now.locked.has(Switch.name), "in force on the retry, with no file event");
		} finally {
			later.resolve();
		}
	});
});

describe("a lock on a seed not made yet", () => {
	it("is gated from a fresh Pi's start; the seed's making wakes the step, with no other file event: in force", async (t) => {
		const made = await freshPi(t, { "acme.lights.switch": { value: { on: true }, lock: true } });
		const gate = snapshot.value!.gates.get(Switch.name);
		assert.deepEqual([gate?.kind, gate?.seed], ["applying", ""], "gated before the seed exists, bound to none");
		const generation = snapshot.value!.compiled.generation;
		assert.deepEqual({ conversions, pushes }, { conversions: 0, pushes: [] }, "nothing converted with no seed");
		made();
		lamp = await seededLight();
		await policyUntil((now) => now.locked.get(Switch.name)?.seed === lamp, "in force, bound to the seed made");
		assert.equal(snapshot.value!.compiled.generation, generation, "no other file event");
		assert.deepEqual(pushes, [{ on: true }]);
		assert.equal((await stored()).on, true);
	});

	it("pushes a fresh Pi's value (no lock) once the seed is made: the seeds wake the step", async (t) => {
		const made = await freshPi(t, { "acme.lights.switch": { value: { on: true } } });
		assert.deepEqual({ conversions, pushes }, { conversions: 0, pushes: [] }, "nothing converted with no seed");
		made();
		lamp = await seededLight();
		await storedUntil((now) => now.on);
		assert.deepEqual(pushes, [{ on: true }]);
	});

	it("releases the Pi's own lock at its deadline, saying what it waits for; device policy's is held closed; the seed made later puts it in force", async (t) => {
		const armed = deadlines(t);
		const made = await freshPi(t, { "acme.lights.switch": { value: { on: true }, lock: true } });
		/** Passes the newest lock deadline armed (a minute from its attempt; other waits arm their own timeouts). */
		const passDeadline = async (after: number) =>
			(await eventually(
				async () => armed.findLast(({ ms }, i) => i >= after && ms > 50_000 && ms <= 60_000),
				(found) => found !== undefined,
			))!.pass();
		await passDeadline(0);
		await policyUntil((now) => !now.gates.has(Switch.name) && !now.locked.has(Switch.name), "released");
		const things = await w.host.get(ThingsStore, {}, context);
		const released = await until(
			things.policyValues,
			(values) => values?.entries.find(({ key }) => key === Switch.name)?.lock?.kind === "released",
			within("the lock reported released", context),
		);
		const lock = released!.entries.find(({ key }) => key === Switch.name)!.lock!;
		assert.deepEqual(lock.kind === "released" && [lock.why.key, lock.why.params], ["policyLockWaiting", ["Lights"]]);
		const before = armed.length;
		await writeFile(
			join(admin, "pi.json"),
			JSON.stringify({ kinds: { "acme.lights.switch": { value: { on: true }, lock: true } } }),
			{
				mode: 0o600,
			},
		);
		await policyUntil((now) => now.gates.get(Switch.name)?.by === "admin", "device policy's lock gated");
		await passDeadline(before);
		await policyUntil((now) => now.gates.get(Switch.name)?.kind === "heldClosed", "held closed");
		assert.deepEqual(pushes, [], "nothing pushed with no seed");
		made();
		lamp = await seededLight();
		await policyUntil((now) => now.locked.get(Switch.name)?.seed === lamp, "gated again, read, then in force");
		assert.equal((await stored()).on, true);
		assert.deepEqual(pushes, [{ on: true }]);
	});
});

describe("a lock across a reload of its kind's plugin", () => {
	it("lets the old registration's push finish after the reload, and the new registration's step settle the lock", async () => {
		const { promise, resolve } = Promise.withResolvers<void>();
		hold = promise;
		let old: unknown;
		try {
			await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
			await eventually(
				async () => pushes.length,
				(n) => n === 1,
			);
			old = snapshot.value!.gates.get(Switch.name)!.registration;
			// Reloaded while the old registration's push is stalled before its store write.
			await w.reload(LIGHTS.name, context, lightsFacet("B"));
			await policyUntil((now) => now.gates.get(Switch.name)?.registration !== old, "the new registration gated");
		} finally {
			resolve();
		}
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		assert.notEqual(snapshot.value!.locked.get(Switch.name)!.registration, old, "in force for the new registration");
		assert.ok(ranUnder.includes("B convert"), "the new registration's step ran its own hooks");
		assert.equal(ranUnder.filter((step) => step === "A apply").length, 1, "the old push ran once, never again");
		assert.equal((await stored()).on, true);
		await reported("on", "pushed");
		assert.deepEqual(w.errors, []);
	});
});

describe("a lock's edges", () => {
	it("freezes every field at the value read for a lock with no value: nothing pushed, only unchanged writes pass", async () => {
		assert.equal(await write({ mode: "manual" }), undefined);
		await file({ "acme.lights.switch": { lock: true } });
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		assert.deepEqual(
			[...snapshot.value!.locked.get(Switch.name)!.fields],
			[
				["on", { kind: "value", value: false }],
				["mode", { kind: "value", value: "manual" }],
			],
			"each field held at the value read",
		);
		assert.deepEqual(pushes, []);
		assert.equal(await write({ mode: "manual" }), undefined, "an unchanged write passes");
		assert.equal(await write({ on: true }), "forbidden", "a change refused");
	});

	it("closes the seed to all but server code while gated; in force, people lose Edit, server code keeps it", async () => {
		const things = await thingsStore(w.host, context);
		const ed = await editorIn(things, "Ed", things.pi, context);
		/** The ticks `principal` holds on the light (`refused`: no answer). */
		const ticksOf = (principal?: PagePerson) =>
			w.host
				.root(
					async (ctx) => {
						const ref = await ctx.get(Switch.contract, { workspace: things.pi, thing: lamp });
						try {
							return (["read", "edit"] as const).filter((tick) => withTicks(ref, tick) !== undefined);
						} finally {
							ref.release();
						}
					},
					context,
					principal === undefined ? {} : { principal },
				)
				.catch((error: unknown) => (isChordError(error, "forbidden") ? "refused" : Promise.reject(error)));
		assert.deepEqual(await ticksOf(ed), ["read", "edit"], "an Editor before the lock");
		const converting = Promise.withResolvers<void>();
		hooks.converting = converting.promise;
		try {
			await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
			await eventually(
				async () => conversions,
				(n) => n > 0,
			);
			assert.equal(await ticksOf(ed), "refused", "gated: no answer to people");
			assert.deepEqual(await ticksOf(), ["read", "edit"], "server code keeps every tick");
		} finally {
			converting.resolve();
		}
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		assert.deepEqual(await ticksOf(ed), ["read"], "in force: Edit withheld");
		assert.deepEqual(await ticksOf(), ["read", "edit"], "server code keeps every tick");
	});

	it("runs one step for a lock request: binding and settling it wake nothing", async () => {
		await file({ "acme.lights.switch": { value: { on: true }, lock: true } });
		await policyUntil((now) => now.locked.has(Switch.name), "in force");
		await reported("on", "pushed");
		assert.equal(conversions, 1, "one conversion: its own bind and settle are no inputs");
	});

	it("keeps an answer a restore refused to record and writes it first after: a person's edit then stands", async () => {
		const applied = Promise.withResolvers<void>();
		hooks.applied = applied.promise;
		const things = await w.host.get(ThingsStore, {}, context);
		try {
			await file({ "acme.lights.switch": { value: { on: true } } });
			await eventually(
				async () => pushes.length,
				(n) => n === 1,
			);
			const { restore } = await things.beginRestore({ kind: Switch.name }, context);
			applied.resolve();
			// The step answered: its record refused by the restore's gate (nothing on disk), kept; the restore ends unfinished.
			await reported("on", "pushed");
			assert.deepEqual(storedRows(w.path, "policy-pushed"), [], "not written while the restore runs");
			await things.endRestore({ restore }, context);
			assert.equal(await write({ on: false }), undefined);
			await file({ "acme.lights.switch": { value: { on: true } }, "acme.other": { value: { x: 1 } } });
			await reported("on", "pushed");
			assert.deepEqual(pushes, [{ on: true }], "the kept answer recorded, never pushed again");
			assert.equal((await stored()).on, false, "the person's edit stands");
		} finally {
			applied.resolve();
		}
	});
});

describe("records and removals", () => {
	it("refuses an answer from before a field's removal once it is named again, its sibling's recorded", async () => {
		const applied = Promise.withResolvers<void>();
		hooks.applied = applied.promise;
		try {
			await file({ "acme.lights.switch": { value: { on: true, mode: "manual" } } });
			await storedUntil((now) => now.on && now.mode === "manual");
			await file({ "acme.lights.switch": { value: { mode: "manual" } } });
			assert.equal(await write({ on: false, mode: "auto" }), undefined);
			await file({ "acme.lights.switch": { value: { on: true, mode: "manual" } } });
			applied.resolve();
			// Reported by the step of the file naming it again: pushed by then, or recorded and left as the person set it.
			await reported("on", "pushed");
			assert.deepEqual(await stored(), { on: true, mode: "auto" }, "only the field named again is pushed again");
		} finally {
			applied.resolve();
		}
	});

	it("keeps every field of an answered push when the first record fails to write: written at the next step, the push never repeated", async (t) => {
		const failed = Promise.withResolvers<void>();
		const retry = Promise.withResolvers<void>();
		const write_ = PushRecords.prototype.write;
		let fail = true;
		t.mock.method(
			PushRecords.prototype,
			"write",
			async function (this: PushRecords, ...args: Parameters<typeof write_>) {
				if (fail && args[0] === Switch.name) {
					fail = false;
					failed.resolve();
					await retry.promise;
					throw new Error("test: the record can't be written now");
				}
				return write_.apply(this, args);
			},
		);
		const both = { "acme.lights.switch": { value: { on: true, mode: "manual" } } };
		try {
			await file(both);
			await failed.promise;
			assert.deepEqual(await stored(), { on: true, mode: "manual" });
			assert.equal(await write({ on: false, mode: "auto" }), undefined);
			retry.resolve();
			await eventually(
				async () => w.errors.length,
				(n) => n > 0,
			);
			// A new generation (another key changed), so the step read here is the next one, not the failed one's report.
			await file({ ...both, "acme.other": { value: { x: 1 } } });
			await reported("mode", "pushed");
			assert.deepEqual(pushes, [{ on: true, mode: "manual" }], "neither field pushed again");
			assert.deepEqual(await stored(), { on: false, mode: "auto" }, "the person's changes after the push stand");
		} finally {
			retry.resolve();
		}
	});

	it("removes nothing while a layer can't be read at a start: the old record outlasts it", async (t) => {
		await file({ "acme.lights.switch": { value: { on: true } } });
		await reported("on", "pushed");
		assert.equal(await write({ on: false }), undefined);
		const piJson = join(w.configDir, "pi.json");
		await restart(t, () => writeFile(piJson, "{bad", { mode: 0o600 }));
		const things = await w.host.get(ThingsStore, {}, context);
		assert.equal(things.policyReport.value?.layers.find(({ layer }) => layer === "pi")?.read, "unreadable");
		await file({ "acme.lights.switch": { value: { on: true } } });
		await reported("on", "pushed");
		assert.deepEqual(pushes, [{ on: true }]);
		assert.equal((await stored()).on, false, "the person's change stands");
	});

	it("deletes at a restore's end the records of fields removed while it ran", async (t) => {
		const kinds = { "acme.lights.switch": { value: { on: true } } };
		await file(kinds);
		await reported("on", "pushed");
		assert.equal(await write({ on: false }), undefined);
		const things = await w.host.get(ThingsStore, {}, context);
		const { restore } = await things.beginRestore({ kind: Switch.name }, context);
		await file({});
		await things.endRestore({ restore }, context);
		const piJson = join(w.configDir, "pi.json");
		// Deleted in the background after the end: the restart's open finds the store as its last commit left it.
		await eventually(
			async () => storedRows(w.path, "policy-pushed").length,
			(rows) => rows === 0,
		);
		await restart(t, () => writeFile(piJson, JSON.stringify({ kinds }), { mode: 0o600 }));
		await storedUntil((now) => now.on);
		assert.deepEqual(pushes, [{ on: true }, { on: true }], "named again after its removal: pushed again");
	});

	it("forgets a removal once nothing older than it is left", async (t) => {
		let records: PushRecords | undefined;
		const removeUnnamed = PushRecords.prototype.removeUnnamed;
		t.mock.method(
			PushRecords.prototype,
			"removeUnnamed",
			function (this: PushRecords, ...args: Parameters<typeof removeUnnamed>) {
				records = this;
				return removeUnnamed.apply(this, args);
			},
		);
		const applied = Promise.withResolvers<void>();
		hooks.applied = applied.promise;
		try {
			await file({ "acme.lights.switch": { value: { on: true, mode: "manual" } } });
			await eventually(
				async () => pushes.length,
				(n) => n === 1,
			);
			await file({ "acme.lights.switch": { value: { mode: "manual" } } });
			assert.deepEqual([...records!.removalsOf(Switch.name).keys()], ["on"], "kept while an older push runs");
			applied.resolve();
			await reported("mode", "pushed");
			await eventually(
				async () => records!.removalsOf(Switch.name).size,
				(n) => n === 0,
			);
		} finally {
			applied.resolve();
		}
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

describe("what comes of a file's unknown keys", () => {
	it("reports a reason of the kind's own plugin in its words, by the messages its value hook hands over", async () => {
		hooks.leaveOutMode = true;
		await file({ "acme.lights.switch": { value: { on: true, mode: "manual" } } });
		await reported("mode", "leftOut");
		const runtime = (await w.host.registry(ServerRuntime, context)).value;
		const texts = await eventually(
			async () => {
				const [report] = (await runtime.config.reports(context)).filter(({ name }) => name === "pi.json");
				return (report?.entries ?? []).map(({ text }) => text);
			},
			(found) => found.some((text) => text.startsWith("mode: ")),
		);
		assert.ok(texts.includes("mode: This mode isn't known here."), texts.join(" | "));
	});

	it("reports a typo naming a pointer's separator as left out, never as being applied", async () => {
		await file({ "acme.lights.switch": { value: { on: true, "bad/key": false } } });
		await reported("bad/key", "leftOut");
	});

	it("reports values and a lock on a workspace kind as problems, not as waiting for a plugin", async () => {
		await file({
			"acme.lights.switch": { value: { on: true } },
			[TestArea.name]: { value: { colour: true }, lock: true },
		});
		await reported("on", "pushed");
		const things = await w.host.get(ThingsStore, {}, context);
		const row = things.policyValues.value!.entries.find(({ key }) => key === TestArea.name)!;
		assert.deepEqual([row.waiting, row.lock?.kind, row.fields[0]?.state.kind], [undefined, "leftOut", "leftOut"]);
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
