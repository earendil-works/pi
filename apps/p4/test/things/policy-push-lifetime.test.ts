// A seeded kind's pusher (`policy-push.ts`, `policy-records.ts`) where its kind's plugin and the seeds it waits on come
// and go, through a real config reader of the test host's own `pi.json`: a push answered after the kind's plugin went
// away (the pusher ended meanwhile) is still recorded, and the plugin back with the same file pushes nothing again, so
// a person's later edit stands, whether it answered before the plugin was back or after (the new pusher's step begins
// once the old one's ended), as it does when the plugin is reloaded straight away; a seed a field references, made
// while the conversion that found it missing still ran, wakes the next step with no other file event. A kind's steps
// begin one at a time at the store (`PushRecords.beginStep`): the next once the running one ended, another kind's at
// once, a wait its context ends refused. A host per case: each loads its own fixture plugin.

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
	plugin,
	str,
	ThingByKey,
	until,
	viewer,
	withCancel,
} from "@earendil-works/p4/v1";
import { type Applied, thingNamed, thingServer } from "@earendil-works/p4/v1/server";
import { ids, within } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { PushRecords } from "../../src/things/policy-records.ts";
import { LAMP_HOLDS, LAMP_OFF, LAMP_PATH, Lamp, lampFacet, resetLamp } from "./lamp.ts";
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
	const admin = await realpath(await mkdtemp(join(tmpdir(), "p4-admin-")));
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

describe("a kind's steps at the store", () => {
	it("begin one at a time: the next once the running one ended, another kind's at once, a wait its context ends refused", async () => {
		// Beginning and ending a step touch neither the table nor a transaction.
		const records = new PushRecords({} as never, (() => Promise.reject(new Error("no transaction"))) as never);
		const kind = ids.kind("acme.prefs.prefs");
		const first = await records.beginStep(kind, 1, context);
		let second: number | undefined;
		const next = records.beginStep(kind, 1, context).then((step) => {
			second = step;
			return step;
		});
		assert.ok(
			typeof (await records.beginStep(ids.kind("acme.other.thing"), 1, context)) === "number",
			"another kind at once",
		);
		await turn();
		assert.equal(second, undefined, "the kind's next step waits for the running one");
		records.endStep(kind, first);
		const begun = await next;
		const { context: waiting, cancel } = withCancel(context);
		const refused = records.beginStep(kind, 1, waiting);
		cancel(new Error("test: the waiting step's context ended"));
		await assert.rejects(refused, /ended/);
		records.endStep(kind, begun);
	});
});
