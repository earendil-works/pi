// A seeded kind's pusher (`policy-push.ts`, `policy-records.ts`) where its kind's plugin and the seeds it waits on come
// and go, through a real config reader of the test host's own `pi.json`. A push that outlives its pusher: answered
// after the kind's plugin went (also after the pusher's object drained and lost its references), it is still recorded
// and the kind freed, so the plugin back with the same file pushes nothing again and a person's later edit stands,
// whether it answered before the plugin was back or after, as when the plugin is reloaded straight away; one that
// doesn't answer within `STEP_DEADLINE` after its pusher ended is given up (the kind freed, the field pushed again, a
// later answer changing nothing): its root is sealed first, so its write after the give-up is refused, also one already
// queued for its commit (`checkLocks` checks the call's cancellation at the commit; one paused in its body is the
// control), and none of its references stays (an answered apply's root is sealed too); a pusher ending while it takes
// the kind's claim leaves the kind free. A seed a field references: made while the conversion that found it missing
// still ran, it wakes the next step with no other file event; one whose kind's plugin went is waited for without a spin
// while an independent field is pushed, and the plugin back wakes it. A kind's steps at the store
// (`PushRecords.beginStep`): one at a time by their pushers' claims, another kind's at once; no claim is left behind by
// a wait its context ends, a claim ended while it waits (also in the turn the running one ends), a context ended before
// the turn, or a caller cancelled after the store took the claim (it ends the claim by its name). A host per case: each
// loads its own fixture plugin.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	obj,
	plugin,
	type Reference,
	Server,
	str,
	ThingByKey,
	until,
	untilAborted,
	viewer,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	type Applied,
	checkLocks,
	OneThing,
	policySnapshot,
	thingNamed,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { PolicySnapshots, ThingsStore } from "../../src/things/contract.server.ts";
import { STEP_DEADLINE } from "../../src/things/policy-push.ts";
import { PushRecords } from "../../src/things/policy-records.ts";
import { deadlines, eventually } from "../until.ts";
import { LAMP, LAMP_HOLDS, LAMP_OFF, LAMP_PATH, Lamp, lampFacet, resetLamp } from "./lamp.ts";
import { world } from "./world.ts";

const prefsPlugin = plugin("acme.prefs");

/** A seeded kind with no state: its values live in the test's memory (`stored`). */
const Prefs = prefsPlugin.thing("prefs", {
	version: 1,
	seed: { name: "Prefs", input: {} },
	ticks: { use: { label: { namespace: "acme.prefs", key: "use", params: [] }, atLeast: viewer } },
});

/** The fixture plugin's path. */
const PREFS = "acme-prefs";

const WRITTEN: Applied = { kind: "written" };

/** Every field given, answered written. */
const allWritten = (given: Record<string, unknown>) =>
	Object.fromEntries(Object.keys(given).map((field) => [field, WRITTEN]));

/** A test host with `facets` and a real config reader; its `pi.json` writer; removed with the case. */
async function hostWith(t: TestContext, facets: Parameters<typeof world>[1]) {
	resetLamp();
	const admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
	const w = await world(context, facets, { admin: { folder: admin } });
	t.after(async () => {
		await w.close(context);
		await rm(admin, { recursive: true, force: true });
	});
	const store = await w.host.get(ThingsStore, {}, context);
	let n = 0;
	const file = (kinds: object) =>
		writeFile(join(w.configDir, "pi.json"), JSON.stringify({ kinds, n: ++n }), { mode: 0o600 });
	return { w, store, file };
}

/** Waits until a step reported field `field` of the prefs pushed. */
function pushed(store: Awaited<ReturnType<typeof hostWith>>["store"], field: string, what: string): Promise<unknown> {
	return until(
		store.policyValues,
		(values) =>
			values?.entries.some(
				(entry) =>
					entry.key === Prefs.name &&
					entry.fields.some((row) => row.field === field && row.state.kind === "pushed"),
			) === true,
		within(what, context),
	);
}

/**
 * The prefs' facet as `label` registers it, its value `on` kept in `stored`: `apply` writes, records its label in
 * `applies`, then holds its answer until `release` (and tells `answered` when it answers).
 */
function heldPrefs(
	label: string,
	stored: { on: boolean },
	applies: string[],
	gates: { readonly committed: () => void; readonly release: Promise<void>; readonly answered: () => void },
) {
	return defineFacet((host) =>
		thingServer(host, Prefs, {
			implement: () => ({}),
			policy: {
				value: {
					fields: { on: bool() },
					read: async () => ({ ...stored }),
					apply: async (_prefs, given) => {
						Object.assign(stored, given);
						applies.push(label);
						gates.committed();
						await gates.release;
						gates.answered();
						return allWritten(given);
					},
				},
			},
		}),
	);
}

/** A drain's report for the pushers' objects (their end waited past the host's drain bound). */
const pusherDrained = (error: { readonly kind: string; readonly object?: string }) =>
	error.kind === "drain_timeout" && error.object?.includes("policy-push") === true;

describe("a push that outlives its pusher", () => {
	// Waits out the host's close drain of the pusher's object (Chord's `closeTimeout`, 30 s): only then does it lose its
	// references, which a late answer must not need.
	it("records an answer that came after its pusher's drain ended, and frees the kind: the plugin back pushes nothing again (slow)", async (t) => {
		const stored = { on: false };
		const applies: string[] = [];
		const committed = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const answered = Promise.withResolvers<void>();
		t.after(() => release.resolve());
		const gates = { committed: committed.resolve, release: release.promise, answered: answered.resolve };
		const { w, store, file } = await hostWith(t, [{ name: PREFS, facet: heldPrefs("A", stored, applies, gates) }]);
		await until(store.seeds, (seeds) => seeds[Prefs.name] !== undefined, within("the prefs made", context));
		await file({ [Prefs.name]: { value: { on: true } } });
		await committed.promise;
		stored.on = false;
		await w.reload(
			PREFS,
			context,
			defineFacet(() => {}),
		);
		await eventually(
			async () => w.errors.some(pusherDrained),
			(drained) => drained,
		);
		await w.reload(PREFS, context, heldPrefs("B", stored, applies, gates));
		release.resolve();
		await answered.promise;
		await pushed(store, "on", "the field reported pushed under the new registration");
		assert.deepEqual(applies, ["A"], "the late answer recorded: pushed once");
		assert.equal(stored.on, false, "the person's edit stands");
		assert.deepEqual(
			w.errors.filter((error) => !pusherDrained(error)),
			[],
		);
	});

	it("gives up an answer that doesn't come within the deadline after its pusher ended: the kind freed, pushed again", async (t) => {
		const armed = deadlines(t);
		const stored = { on: false };
		const applies: string[] = [];
		const committed = Promise.withResolvers<void>();
		const never = Promise.withResolvers<void>();
		const answered = Promise.withResolvers<void>();
		t.after(() => never.resolve());
		const a = { committed: committed.resolve, release: never.promise, answered: answered.resolve };
		const { w, store, file } = await hostWith(t, [{ name: PREFS, facet: heldPrefs("A", stored, applies, a) }]);
		await until(store.seeds, (seeds) => seeds[Prefs.name] !== undefined, within("the prefs made", context));
		await file({ [Prefs.name]: { value: { on: true } } });
		await committed.promise;
		stored.on = false;
		await w.reload(
			PREFS,
			context,
			defineFacet(() => {}),
		);
		const deadline = (await eventually(
			async () => armed.findLast(({ ms }) => ms === STEP_DEADLINE),
			(found) => found !== undefined,
		))!;
		const b = { committed: () => {}, release: Promise.resolve(), answered: () => {} };
		await w.reload(PREFS, context, heldPrefs("B", stored, applies, b));
		deadline.pass();
		await pushed(store, "on", "pushed again by the new registration");
		assert.deepEqual(applies, ["A", "B"], "the unanswered push pushed again");
		assert.equal(stored.on, true);
		// The old answer coming at last changes nothing.
		never.resolve();
		await answered.promise;
		await turn();
		assert.equal(stored.on, true);
	});

	it("frees the kind when its pusher ends while it takes the kind's claim (the answer never reaching it)", async (t) => {
		const flush = PushRecords.prototype.flush;
		const taking = Promise.withResolvers<void>();
		const hold = Promise.withResolvers<void>();
		t.after(() => hold.resolve());
		const { w, store, file } = await hostWith(t, [LAMP]);
		await until(store.seeds, (seeds) => seeds[Lamp.name] !== undefined, within("the lamp made", context));
		let first = true;
		t.mock.method(
			PushRecords.prototype,
			"flush",
			async function (this: PushRecords, ...args: Parameters<typeof flush>) {
				await flush.call(this, ...args);
				// The first step of the lamp after the file: held while the store answers it.
				if (args[0] === Lamp.name && first) {
					first = false;
					taking.resolve();
					await hold.promise;
				}
			},
		);
		await file({ [Lamp.name]: { value: { on: true } } });
		await taking.promise;
		await w.reload(LAMP_PATH, context, LAMP_OFF.facet);
		hold.resolve();
		await w.reload(LAMP_PATH, context, lampFacet);
		await until(
			store.policyValues,
			(values) =>
				values?.entries.some(
					(entry) =>
						entry.key === Lamp.name &&
						entry.fields.some((row) => row.field === "on" && row.state.kind === "pushed"),
				) === true,
			within("the lamp's field pushed by the plugin back", context),
		);
	});
});

/** The prefs' values as a store keeps them: a document, written in a transaction (the write a given-up push makes). */
const PrefsValues = prefsPlugin.document("values", {
	schema: obj({ on: bool() }),
	version: 1,
	persist: true,
	initial: () => ({ on: false }),
	checkpointWhen: () => true,
});

/** The prefs' store: its `on`, and its write. */
const PrefsStore = prefsPlugin.local("store", { version: 1, params: {}, members: { on: bool(), set: method(bool()) } });

/**
 * The prefs' facet as `label` registers it, its value in `PrefsStore`; A's `apply` holds the seed (a reference of its
 * scope), tells `entered` its scope's signal and that reference, then waits for `release` before its store write.
 */
function storedPrefs(
	label: "A" | "B",
	gates: {
		readonly entered: (got: { readonly signal: AbortSignal; readonly held: Reference<typeof OneThing> }) => void;
		readonly release: Promise<void>;
		readonly writes: string[];
		/** Told once a write's body staged its change; the body then waits for `body` (none: it goes on). */
		readonly staged?: () => void;
		readonly body?: Promise<void>;
	},
) {
	return defineFacet((host) => {
		host.serve(PrefsStore, (_params, self) => {
			const values = self.document(PrefsValues);
			const policy = policySnapshot(self);
			const seed = self.get(OneThing, { kind: Prefs.name });
			return {
				on: self.derive([values], ([now]) => now.on),
				// A value field's write: checked at its commit (`checkLocks`, the call's context with it).
				set: (on, ctx) =>
					self.tx(async (tx) => {
						const draft = await tx.draft(values);
						const from = draft.on;
						draft.on = on;
						tx.check(() =>
							checkLocks(policy, Prefs.name, seed.thing.value, [{ field: "on", from, to: on }], ctx),
						);
						gates.staged?.();
						await gates.body;
						return null;
					}, ctx),
			};
		});
		thingServer(host, Prefs, {
			implement: () => ({}),
			policy: {
				value: {
					fields: { on: bool() },
					read: async (_prefs, ctx) => ({ on: (await ctx.get(PrefsStore, {})).on.value }),
					apply: async (_prefs, given, ctx) => {
						if (label === "A") {
							gates.entered({ signal: ctx.abortSignal!, held: await ctx.get(OneThing, { kind: Prefs.name }) });
							await gates.release;
						}
						await (await ctx.get(PrefsStore, {})).set(given.on as boolean, ctx);
						gates.writes.push(`${label} ${String(given.on)}`);
						return allWritten(given);
					},
				},
			},
		});
	});
}

describe("a push given up", () => {
	it("is sealed before the kind is freed: its write after the give-up is refused, the new registration's value stands", async (t) => {
		const armed = deadlines(t);
		const entered = Promise.withResolvers<{
			readonly signal: AbortSignal;
			readonly held: Reference<typeof OneThing>;
		}>();
		const release = Promise.withResolvers<void>();
		t.after(() => release.resolve());
		const writes: string[] = [];
		const gates = { entered: entered.resolve, release: release.promise, writes };
		const { w, store, file } = await hostWith(t, [{ name: PREFS, facet: storedPrefs("A", gates) }]);
		await until(store.seeds, (seeds) => seeds[Prefs.name] !== undefined, within("the prefs made", context));
		await file({ [Prefs.name]: { value: { on: true } } });
		// A waits before its write; its plugin goes, the file turns it off, B registers, A is given up.
		const old = await entered.promise;
		const before = armed.length;
		await w.reload(
			PREFS,
			context,
			defineFacet(() => {}),
		);
		const deadline = (await eventually(
			async () => armed.slice(before).findLast(({ ms }) => ms === STEP_DEADLINE),
			(found) => found !== undefined,
		))!;
		await file({ [Prefs.name]: { value: { on: false } } });
		await w.reload(PREFS, context, storedPrefs("B", gates));
		deadline.pass();
		await pushed(store, "on", "B's value pushed");
		const values = await w.host.get(PrefsStore, {}, context);
		await until(values.on, (on) => !on, within("B's value stored", context));
		assert.equal(old.signal.aborted, true, "the given-up apply's scope sealed");
		assert.notEqual(old.held.state.value.kind, "live", "its references released");
		// A goes on at last: its write is refused, B's value stands through the file's next generation.
		release.resolve();
		await turn();
		await file({ [Prefs.name]: { value: { on: false } } });
		await pushed(store, "on", "the next generation's step");
		assert.equal(values.on.value, false, "the given-up write never landed");
		assert.deepEqual(
			writes.filter((write) => write.startsWith("A")),
			[],
			"A's write refused",
		);
		values.release();
	});

	for (const phase of ["queued for its commit", "in its body"] as const) {
		it(`refuses its write ${phase} at the give-up: the value stands as the new registration left it`, async (t) => {
			const armed = deadlines(t);
			const entered = Promise.withResolvers<{
				readonly signal: AbortSignal;
				readonly held: Reference<typeof OneThing>;
			}>();
			const release = Promise.withResolvers<void>();
			const staged = Promise.withResolvers<void>();
			const body = Promise.withResolvers<void>();
			t.after(() => {
				release.resolve();
				body.resolve();
			});
			const writes: string[] = [];
			const a = {
				entered: entered.resolve,
				release: release.promise,
				writes,
				staged: staged.resolve,
				...(phase === "in its body" ? { body: body.promise } : {}),
			};
			const { w, store, file } = await hostWith(t, [{ name: PREFS, facet: storedPrefs("A", a) }]);
			await until(store.seeds, (seeds) => seeds[Prefs.name] !== undefined, within("the prefs made", context));
			await file({ [Prefs.name]: { value: { on: true } } });
			const old = await entered.promise;
			// A's plugin goes, the file withdraws the value, B registers: the store keeps `false`.
			const before = armed.length;
			await w.reload(
				PREFS,
				context,
				defineFacet(() => {}),
			);
			const deadline = (await eventually(
				async () => armed.slice(before).findLast(({ ms }) => ms === STEP_DEADLINE),
				(found) => found !== undefined,
			))!;
			await file({});
			// B serves the store now: its writes are staged and held as A's were (B itself writes nothing: no value).
			await w.reload(PREFS, context, storedPrefs("B", { ...a, entered: () => {}, release: Promise.resolve() }));
			const values = await w.host.get(PrefsStore, {}, context);
			assert.equal(values.on.value, false);
			// The store's commit queue held (an export reads it), A writes: its change staged, its commit waits.
			const exported = w.host.exportHostData(Server(), context);

			await exported.next();
			release.resolve();
			await staged.promise;

			await turn();
			deadline.pass();

			await until(old.held.state, (state) => state.kind !== "live", within("A given up", context));
			assert.equal(old.signal.aborted, true);
			body.resolve();
			for await (const _part of exported);
			// Every earlier commit settled once another export takes the queue: A's among them.
			for await (const _part of w.host.exportHostData(Server(), context));
			assert.equal(values.on.value, false, "a given-up write never lands, queued or not");
			values.release();
		});
	}

	it("leaves no scope or reference behind: an answered apply's root is sealed, a given-up one's too", async (t) => {
		const armed = deadlines(t);
		for (const given of [false, true]) {
			const entered = Promise.withResolvers<{
				readonly signal: AbortSignal;
				readonly held: Reference<typeof OneThing>;
			}>();
			const facet = defineFacet((host) =>
				thingServer(host, Prefs, {
					implement: () => ({}),
					policy: {
						value: {
							fields: { on: bool() },
							read: async () => ({ on: false }),
							apply: async (_prefs, values, ctx) => {
								entered.resolve({
									signal: ctx.abortSignal!,
									held: await ctx.get(OneThing, { kind: Prefs.name }),
								});
								// Given up: an apply that waits for its scope's end and never answers before.
								if (given) await untilAborted(ctx);
								ctx.abortSignal?.throwIfAborted();
								return allWritten(values);
							},
						},
					},
				}),
			);
			const { w, store, file } = await hostWith(t, [{ name: PREFS, facet }]);
			await until(store.seeds, (seeds) => seeds[Prefs.name] !== undefined, within("the prefs made", context));
			await file({ [Prefs.name]: { value: { on: true } } });
			const old = await entered.promise;
			if (given) {
				const before = armed.length;
				await w.reload(
					PREFS,
					context,
					defineFacet(() => {}),
				);
				(await eventually(
					async () => armed.slice(before).findLast(({ ms }) => ms === STEP_DEADLINE),
					(found) => found !== undefined,
				))!.pass();
			} else await pushed(store, "on", "answered");
			await until(
				old.held.state,
				(state) => state.kind !== "live",
				within(`the ${given ? "given-up" : "answered"} apply's reference released`, context),
			);
			assert.equal(old.signal.aborted, true, "its scope sealed");
		}
	});
});

describe("a push answered while its kind's plugin goes", () => {
	for (const [away, answer] of [
		["reloaded at once", "after"],
		["taken out, answered before it is back", "before"],
		["taken out, back before it answers", "after"],
	] as const) {
		it(`is recorded: the plugin back with the same file pushes nothing again, a person's later edit stands (${away})`, async (t) => {
			const stored = { on: false };
			const applies: string[] = [];
			const committed = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const answered = Promise.withResolvers<void>();
			t.after(() => release.resolve());
			/** The prefs' facet: `apply` writes, then holds its answer until `release`. */
			const facet = (label: string) =>
				defineFacet((host) =>
					thingServer(host, Prefs, {
						implement: () => ({}),
						policy: {
							value: {
								fields: { on: bool() },
								read: async () => ({ ...stored }),
								apply: async (_prefs, given) => {
									Object.assign(stored, given);
									applies.push(label);
									committed.resolve();
									await release.promise;
									answered.resolve();
									return allWritten(given);
								},
							},
						},
					}),
				);
			const { w, store, file } = await hostWith(t, [{ name: PREFS, facet: facet("A") }]);
			await until(store.seeds, (seeds) => seeds[Prefs.name] !== undefined, within("the prefs made", context));
			await file({ [Prefs.name]: { value: { on: true } } });
			await committed.promise;
			// A person turns it back off after the push committed, before its answer.
			stored.on = false;
			if (away !== "reloaded at once")
				await w.reload(
					PREFS,
					context,
					defineFacet(() => {}),
				);
			if (answer === "before") {
				release.resolve();
				await answered.promise;
			}
			// Back: a new pusher, whose step begins once the old one's ended, its answer kept.
			await w.reload(PREFS, context, facet("B"));
			release.resolve();
			await pushed(store, "on", "the field reported pushed under the new registration");
			assert.deepEqual(applies, ["A"], "pushed once, never again by the new registration");
			assert.equal(stored.on, false, "the person's edit stands");
			assert.deepEqual(w.errors, []);
		});
	}
});

describe("a seed a field references, made while the conversion that found it missing still runs", () => {
	it("wakes the next step, which pushes the reference with no other file event", async (t) => {
		const stored = { reference: "", other: false };
		const conversions: string[] = [];
		const found = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		t.after(() => finish.resolve());
		const facet = defineFacet((host) =>
			thingServer(host, Prefs, {
				implement: () => ({}),
				policy: {
					value: {
						fields: { reference: str(), other: bool() },
						file: { reference: ThingByKey },
						convert: async (_prefs, _inputs, ctx) => {
							// The reference read first, the other field converted after (session defaults' order).
							const reference = await thingNamed({ thing: Lamp.name }, ctx);
							conversions.push(reference.kind);
							found.resolve();
							await finish.promise;
							return { reference, other: { kind: "converted", value: true } };
						},
						read: async () => ({ ...stored }),
						apply: async (_prefs, given) => {
							Object.assign(stored, given);
							return allWritten(given);
						},
					},
				},
			}),
		);
		const making = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		t.after(() => making.resolve());
		const { w, store, file } = await hostWith(t, [{ name: PREFS, facet }, LAMP_OFF]);
		await until(store.seeds, (seeds) => seeds[Prefs.name] !== undefined, within("the prefs made", context));
		// The lamp registered, its seed's making held: the reference waits on it.
		LAMP_HOLDS.making = making.promise;
		LAMP_HOLDS.started = { making: started.resolve };
		await w.reload(LAMP_PATH, context, lampFacet);
		await started.promise;
		await file({ [Prefs.name]: { value: { reference: { thing: Lamp.name }, other: true } } });
		await found.promise;
		assert.deepEqual(conversions, ["waiting"]);
		// The lamp is made while the conversion still runs, after it found the lamp missing.
		making.resolve();
		const lamp = (await until(store.seeds, (seeds) => seeds[Lamp.name] !== undefined, within("the lamp", context)))[
			Lamp.name
		];
		finish.resolve();
		await pushed(store, "reference", "the reference pushed without another file event");
		assert.equal(stored.reference, lamp);
		assert.equal(stored.other, true);
		assert.deepEqual(w.errors, []);
	});
});

describe("a seed a field references, whose kind's plugin went", () => {
	it("waits without spinning while an independent field is pushed, and wakes once the plugin is back", async (t) => {
		const stored = { reference: "", other: false };
		const conversions: string[] = [];
		const facet = defineFacet((host) =>
			thingServer(host, Prefs, {
				implement: () => ({}),
				policy: {
					value: {
						fields: { reference: str(), other: bool() },
						file: { reference: ThingByKey },
						convert: async (_prefs, _inputs, ctx) => {
							const reference = await thingNamed({ thing: Lamp.name }, ctx);
							conversions.push(reference.kind);
							return { reference, other: { kind: "converted", value: true } };
						},
						read: async () => ({ ...stored }),
						apply: async (_prefs, given) => {
							Object.assign(stored, given);
							return allWritten(given);
						},
					},
				},
			}),
		);
		const { w, store, file } = await hostWith(t, [{ name: PREFS, facet }, LAMP]);
		const made = (
			await until(
				store.seeds,
				(seeds) => seeds[Prefs.name] !== undefined && seeds[Lamp.name] !== undefined,
				within("the prefs and the lamp made", context),
			)
		)[Lamp.name];
		// The lamp's plugin goes: its seed's id stays in the store's map, but nothing resolves it.
		await w.reload(LAMP_PATH, context, LAMP_OFF.facet);
		await file({ [Prefs.name]: { value: { reference: { thing: Lamp.name }, other: true } } });
		await pushed(store, "other", "the independent field pushed");
		await turn();
		const waited = conversions.length;
		assert.ok(waited <= 2, `converted ${waited} times while the reference waits: no spin`);
		assert.equal(stored.other, true);
		await w.reload(LAMP_PATH, context, lampFacet);
		await pushed(store, "reference", "the reference pushed once the lamp's plugin is back");
		assert.equal(stored.reference, made);
	});
});

describe("a kind's steps at the store", () => {
	it("begin one at a time by their claims: the next once the running one ended, another kind's at once", async () => {
		// Beginning and ending a step touch neither the table nor a transaction.
		const records = new PushRecords({} as never, (() => Promise.reject(new Error("no transaction"))) as never);
		const kind = ids.kind("acme.prefs.prefs");
		await records.beginStep(kind, 1, "first", context);
		let begun = false;
		const next = records.beginStep(kind, 1, "second", context).then(() => {
			begun = true;
		});
		await records.beginStep(ids.kind("acme.other.thing"), 1, "other", context);
		await turn();
		assert.equal(begun, false, "the kind's next step waits for the running one");
		records.endStep(kind, "first");
		await next;
		assert.equal(begun, true);
		records.endStep(kind, "second");
	});

	it("leave no claim behind: a wait its context ends, a claim ended while it waits, a context ended before the turn", async () => {
		const records = new PushRecords({} as never, (() => Promise.reject(new Error("no transaction"))) as never);
		const kind = ids.kind("acme.prefs.prefs");
		await records.beginStep(kind, 1, "running", context);
		const { context: waiting, cancel } = withCancel(context);
		const cancelled = records.beginStep(kind, 1, "cancelled", waiting);
		cancel(new Error("test: the waiting step's context ended"));
		await assert.rejects(cancelled, /ended/);
		let stopped = false;
		const ended = records.beginStep(kind, 1, "ended", context).catch((error: unknown) => {
			stopped = String(error).includes("claim ended");
		});
		records.endStep(kind, "ended");
		await turn();
		assert.ok(stopped, "a claim ended while it waits stops its wait");
		await ended;
		const { context: gone, cancel: end } = withCancel(context);
		end(new Error("test: the caller went"));
		await assert.rejects(records.beginStep(kind, 1, "gone", gone), /went/);
		records.endStep(kind, "unknown");
		records.endStep(kind, "running");
		// A waiting claim ended in the same turn as the running one, either first: never taken.
		for (const order of [
			["late", "holding"],
			["holding", "late"],
		] as const) {
			await records.beginStep(kind, 1, "holding", context);
			const late = records.beginStep(kind, 1, "late", context).then(
				() => "taken",
				(error: unknown) => String(error),
			);
			for (const claim of order) records.endStep(kind, claim);
			assert.match(
				await late,
				/claim ended/,
				`a claim ended with the running one (${order.join(", ")}) isn't taken`,
			);
		}
		// Nothing of those is left: the next claim begins at once.
		await records.beginStep(kind, 1, "next", context);
		records.endStep(kind, "next");
	});

	it("are freed by the caller's end of a claim whose answer it never got (cancelled after the store took it)", async (t) => {
		const { w, store } = await hostWith(t, [{ name: PREFS, facet: defineFacet(() => {}) }]);
		const snapshot = await w.host.registry(PolicySnapshots, context);
		const at = { kind: Prefs.name, generation: snapshot.value!.compiled.generation };
		const { context: caller, cancel } = withCancel(context);
		const taking = store.pushStep({ ...at, claim: "first" }, caller);
		cancel(new Error("test: the pusher ended"));
		await assert.rejects(taking);
		// The pusher ends its claim whatever came of it.
		await store.endPushStep({ kind: Prefs.name, claim: "first" }, context);
		const next = await store.pushStep({ ...at, claim: "next" }, context);
		assert.ok(next !== null, "the next step begins");
		await store.endPushStep({ kind: Prefs.name, claim: "next" }, context);
	});
});
