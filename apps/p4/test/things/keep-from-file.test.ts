// The keeper loop (`keep-from-file.ts`, target §4 "Kept things"): `keepThingsFrom` keeps one kept thing per entry of a
// config file, over a stand-in of the base's config reader whose states the test publishes (`ServerRuntime.config`:
// `attach`, `current`, `report`). Each case: the verdict a layer's entry gives (keep, hold under an unreadable layer, a
// refused or waiting entry, disabled, removed), the one record per key, the declarations withdrawn per id in the
// change that brings a new state, `settled`, a restore under way, and a pass tied to the wake it read.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	arr,
	type ConfigLayer,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	type JsonValue,
	map,
	obj,
	opt,
	type P4Principal,
	type PluginFacet,
	type PluginPath,
	plugin,
	type Reference,
	str,
	type ThingId,
	ThingId as ThingIdSchema,
	unknown,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	ConfigFiles,
	type ConfigReport,
	type ConfigState,
	defineConfigFile,
	KeptDeclaration,
	keepThingsFrom,
	keptEntry,
	type LayerEntry,
	type LayerRead,
	type LayerValue,
	ServerRuntime,
	Things,
	thingIdFor,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { within } from "@earendil-works/p4/v1/testing";
import { FollowedValue, type ReadonlyJson } from "../../src/followed-value.ts";
import { KEYED_WAITS } from "../../src/things/keyed-make.ts";
import { eventually } from "../until.ts";
import { type World, world } from "./world.ts";

const keeperNames = plugin("p4-test-keeper");

/** The kept kind: an address, its `making` and the keeper's `update` record what they wrote. */
const Item = keeperNames.thing("item", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ url: str() }),
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, atLeast: viewer } },
});

/** A kind the keeper keeps that no plugin serves: its entries wait for it. */
const Absent = keeperNames.thing("absent", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ url: str() }),
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, atLeast: viewer } },
});

/** A kept kind of another plugin, which a case unloads and loads again. */
const otherNames = plugin("p4-test-keeper-other");
const Other = otherNames.thing("gauge", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ url: str() }),
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, atLeast: viewer } },
});

/** The other kind's plugin, as loaded; `UNLOADED` serves nothing (the kind left). */
const OTHER_FACET: PluginFacet<P4Principal> = {
	name: "p4-test-keeper-other",
	facet: defineFacet((host) => thingServer(host, Other, { implement: () => ({}) })),
};
const UNLOADED = defineFacet(() => {});

/** The test's file: `items` maps each key to a raw entry. */
const ItemsFile = defineConfigFile({
	name: "p4-test-keeper.json",
	format: "json",
	schema: obj({ items: opt(map(unknown())) }),
	display: { "/items/*": "present" },
	reporters: [keeperNames.id("keeper")],
});

/** The file's value in either layer, as its schema types it. */
type FileValue = { items?: Record<string, unknown> };

/** The file's value as the test publishes it. */
type Items = { readonly items?: Readonly<Record<string, JsonValue>> };

/** A layer's raw entries: JSON (the reader parsed the file as JSON; the schema types each entry `unknown`). */
const itemsOf = (read: LayerValue<FileValue, FileValue>) => (read.value.items ?? {}) as Record<string, JsonValue>;

/** What the keeper's hooks did, and how a case steers them. */
const KEEPER = {
	/** Each `entries` call's layer, in order. */
	entries: [] as ConfigLayer[],
	/** Each `rawEntries` call's layer. */
	projections: [] as ConfigLayer[],
	/** Each `update` call: the thing, its new address and the generation. */
	updates: [] as { thing: ThingId; url: string; generation: number }[],
	/** What `making` wrote, by thing. */
	urls: new Map<ThingId, string>(),
	/** What the next `entries` call waits for (once), and its arrival. */
	gate: undefined as Promise<void> | undefined,
	entered: Promise.withResolvers<void>(),
	/** What the kept kind's `deleted` waits for (`undefined`: nothing). */
	deleteGate: undefined as Promise<void> | undefined,
	/** Whether `update` throws. */
	failUpdate: false,
	/** The keeper's dependency, raised by a case. */
	dependency: undefined as ((value: number) => void) | undefined,
};

/** A raw entry, as the file holds it: an address, or an entry off, refused or waiting. */
const entry = (url: string, more: Record<string, JsonValue> = {}): JsonValue => ({ url, ...more });

/** The keeper's checks of one layer's entries: `refuse` and `wait` flags stand for an entry's own checks. */
async function entriesOf(read: LayerValue<FileValue, FileValue>): Promise<ReadonlyMap<string, LayerEntry>> {
	KEEPER.entries.push(read.layer);
	const gate = KEEPER.gate;
	if (gate !== undefined) {
		KEEPER.gate = undefined;
		KEEPER.entered.resolve();
		await gate;
	}
	const entries = new Map<string, LayerEntry>();
	for (const [key, raw] of Object.entries(itemsOf(read))) {
		const at = `/items/${key}`;
		const fields = raw as Record<string, JsonValue>;
		if (fields.enabled === false) entries.set(key, { kind: "disabled", at, raw });
		else if (fields.refuse === true) entries.set(key, { kind: "refused", at, raw, reason: "refused by its check" });
		else if (fields.wait === true) entries.set(key, { kind: "waiting", at, raw, reason: "waiting for its seed" });
		else {
			const url = String(fields.url);
			const prepared = {
				key,
				name: String(fields.name ?? key),
				input: { url },
				prepared: { url },
				layer: read.layer,
				at,
				raw,
			};
			entries.set(key, {
				kind: "entry",
				entry:
					fields.absent === true
						? keptEntry(Absent, prepared)
						: fields.other === true
							? keptEntry(Other, prepared)
							: keptEntry(Item, {
									...prepared,
									update: async (thing, generation) => {
										if (KEEPER.failUpdate) throw new Error("the update failed");
										KEEPER.updates.push({ thing, url, generation });
										KEEPER.urls.set(thing, url);
									},
								}),
			});
		}
	}
	return entries;
}

/** The keeper's object: the loop over the file, its declarations and settled ids as members. */
const KeeperObject = keeperNames.local("keeper", {
	version: 1,
	params: {},
	members: { declarations: arr(KeptDeclaration), settled: arr(ThingIdSchema) },
});

/** The kept kind's plugin and the keeper. */
const KEEPER_FACET: PluginFacet<P4Principal> = {
	name: "p4-test-keeper",
	facet: defineFacet((host, self) => {
		self.contribute(ConfigFiles, [ItemsFile]);
		thingServer(host, Item, {
			implement: () => ({}),
			making: async ({ thing, input }) => void KEEPER.urls.set(thing, input.url),
			deleted: async (thing) => {
				await KEEPER.deleteGate;
				KEEPER.urls.delete(thing);
			},
		});
		host.serve(KeeperObject, (_params, self) => {
			const dependency = self.writable(0);
			KEEPER.dependency = (value) => dependency.set(value);
			const kept = keepThingsFrom(self, ItemsFile, {
				keeper: keeperNames.name,
				reporter: keeperNames.id("keeper"),
				kinds: [Item.name, Absent.name, Other.name],
				dependencies: [dependency],
				by: async () => ({ kind: "plugin", plugin: keeperNames.name }),
				pointer: (key) => `/items/${key}`,
				rawEntries: (read) => {
					KEEPER.projections.push(read.layer);
					return itemsOf(read);
				},
				entries: (read) => entriesOf(read),
			});
			return { declarations: kept.declarations, settled: kept.settled };
		});
	}),
};

/** The config reader's stand-in: the file's state, which the test publishes, and the reports the keeper made. */
const CONFIG = {
	state: new FollowedValue<ReadonlyJson>(null),
	reports: [] as ConfigReport[],
};

/** The current state, typed. */
const stateNow = () => CONFIG.state.value as unknown as ConfigState<Items, Items>;

/** The base's runtime as far as the things layer and the keeper read it: the machine and the config reader. */
const RUNTIME: PluginFacet<P4Principal> = {
	name: "pi.server",
	facet: defineFacet((host) => {
		// The declared files, as the base composes them: each name's declarers with their plugins.
		host.serve(ConfigFiles, {
			compose: (table) =>
				new Map(
					[...table].flatMap(({ plugin, value }) =>
						value.map((token) => [token.name, [{ token, plugin: plugin as PluginPath }]] as const),
					),
				),
		});
		host.serve(ServerRuntime, {
			compose: () =>
				({
					machine: { user: "ann", hostname: "test" },
					config: {
						attach: () => CONFIG.state.attach,
						current: (name: string, generation: number) =>
							name === ItemsFile.name && generation === stateNow().generation,
						report: (name: string, report: ConfigReport) => {
							if (name !== ItemsFile.name || report.generation !== stateNow().generation) return false;
							CONFIG.reports.push(report);
							return true;
						},
					},
				}) as unknown as ServerRuntime,
		});
	}),
};

/** A layer read whole with `items`. */
const read = (items: Readonly<Record<string, JsonValue>>): LayerRead<Items> => ({
	kind: "read",
	value: { items },
	sources: [],
});
const ABSENT_LAYER: LayerRead<Items> = { kind: "absent" };
const UNREADABLE: LayerRead<Items> = { kind: "unreadable", problems: [] };

let generation = 0;

/** Publishes the file's next state: its layers (absent unless given). */
function publish(layers: { admin?: LayerRead<Items>; pi?: LayerRead<Items> }): number {
	generation += 1;
	const next: ConfigState<Items, Items> = {
		name: ItemsFile.name,
		generation,
		layers: { admin: layers.admin ?? ABSENT_LAYER, pi: layers.pi ?? ABSENT_LAYER },
		problems: [],
	};
	CONFIG.state.set(next as unknown as ReadonlyJson);
	return generation;
}

let w: World;
let things: Reference<typeof Things>;
let keeper: Reference<typeof KeeperObject>;
let pi: WorkspaceId;

beforeEach(async () => {
	generation = 0;
	CONFIG.reports.length = 0;
	KEEPER.entries.length = 0;
	KEEPER.projections.length = 0;
	KEEPER.updates.length = 0;
	KEEPER.urls.clear();
	KEEPER.gate = undefined;
	KEEPER.entered = Promise.withResolvers<void>();
	KEEPER.failUpdate = false;
	KEEPER.deleteGate = undefined;
	CONFIG.state = new FollowedValue<ReadonlyJson>(null);
	publish({});
	w = await world(context, [RUNTIME, KEEPER_FACET, OTHER_FACET]);
	things = await w.host.get(Things, {}, context);
	pi = await things.pi({}, context);
	keeper = await w.host.get(KeeperObject, {}, context);
	await reported(generation);
});

afterEach(() => w.close(context));

/** The keeper's report of generation `g` (its last), once made. */
async function reported(g: number): Promise<ConfigReport> {
	return eventually(
		() => CONFIG.reports.findLast((report) => report.generation === g),
		(report) => report !== undefined,
	) as Promise<ConfigReport>;
}

/** The record of key `key` in `report`. */
const recordOf = (report: ConfigReport, key: string) => report.entries.find(({ at }) => at === `/items/${key}`);

/** The thing of key `key`. */
const idOf = (key: string) => thingIdFor(pi, Item, key);

/** Who keeps thing `thing` from where now, `null`: gone or not kept. */
const keptOf = (thing: ThingId) => things.keptOf({ thing }, context);

/** The declarations in force now, by key. */
const declared = () => (keeper.declarations.value ?? []).map(({ key, layer }) => `${key}@${layer}`).sort();

describe("the verdicts", () => {
	it("keeps an entry: a kept thing in Pi from its layer, declared, settled, its record applied", async () => {
		const g = publish({ pi: read({ linear: entry("https://a.example/mcp") }) });
		const report = await reported(g);
		assert.deepEqual(recordOf(report, "linear"), {
			at: "/items/linear",
			layer: "pi",
			rule: "strongest",
			status: "applied",
			text: "kept",
		});
		const thing = idOf("linear");
		assert.deepEqual(await keptOf(thing), { keeper: keeperNames.name, layer: "pi", file: ItemsFile.name });
		assert.equal(KEEPER.urls.get(thing), "https://a.example/mcp");
		await until(keeper.declarations, (now) => now.length === 1, within("the declaration", context));
		assert.deepEqual(declared(), ["linear@pi"]);
		await until(keeper.settled, (now) => now.includes(thing), within("settled", context));
	});

	it("changes a live thing through its update, same id; its declaration withdrawn in the change that edits it", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example/mcp") }) }));
		const thing = idOf("linear");
		await until(keeper.settled, (now) => now.includes(thing), within("settled", context));
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		const g = publish({ pi: read({ linear: entry("https://b.example/mcp") }) });
		await KEEPER.entered.promise;
		// The pass waits in its preparation: the edited entry's declaration and settlement are gone already.
		await until(keeper.declarations, (now) => now.length === 0, within("the withdrawal", context));
		await until(keeper.settled, (now) => now.length === 0, within("unsettled", context));
		gate.resolve();
		const report = await reported(g);
		assert.equal(recordOf(report, "linear")?.status, "applied");
		assert.deepEqual(KEEPER.updates, [{ thing, url: "https://b.example/mcp", generation: g }]);
		assert.equal((await keptOf(thing))?.layer, "pi", "the same id, its layer as it was");
		await until(keeper.settled, (now) => now.includes(thing), within("settled again", context));
	});

	it("an admin entry wins over the Pi's: one record, the Pi's overridden; removed, the Pi's takes over, same id", async () => {
		const both = {
			admin: read({ linear: entry("https://admin.example/mcp") }),
			pi: read({ linear: entry("https://pi.example/mcp") }),
		};
		const report = await reported(publish(both));
		assert.deepEqual(report.entries, [
			{
				at: "/items/linear",
				layer: "admin",
				rule: "strongest",
				status: "applied",
				text: "kept; this Pi's file overridden",
			},
		]);
		const thing = idOf("linear");
		assert.equal((await keptOf(thing))?.layer, "admin");
		assert.equal(KEEPER.urls.get(thing), "https://admin.example/mcp");
		await reported(publish({ pi: read({ linear: entry("https://pi.example/mcp") }) }));
		assert.equal((await keptOf(thing))?.layer, "pi", "the Pi's entry takes over the same id");
		assert.equal(KEEPER.urls.get(thing), "https://pi.example/mcp");
	});

	it("an unreadable admin layer holds: an admin-kept id stays, a Pi entry under it is not taken over", async () => {
		await reported(publish({ admin: read({ linear: entry("https://admin.example/mcp") }) }));
		const thing = idOf("linear");
		const report = await reported(
			publish({ admin: UNREADABLE, pi: read({ linear: entry("https://pi.example/mcp") }) }),
		);
		assert.equal(recordOf(report, "linear")?.status, "held", "held under the unreadable admin layer");
		assert.equal((await keptOf(thing))?.layer, "admin", "kept as it was");
		assert.equal(KEEPER.urls.get(thing), "https://admin.example/mcp");
		assert.deepEqual(KEEPER.updates, []);
	});

	it("an unreadable Pi layer holds its things: none removed while the layer can't be read", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example/mcp") }) }));
		const thing = idOf("linear");
		await reported(publish({ pi: UNREADABLE }));
		assert.notEqual(await keptOf(thing), null, "not removed");
	});

	it("a refused admin entry holds and shadows the Pi's; fixed, it applies", async () => {
		await reported(publish({ pi: read({ linear: entry("https://pi.example/mcp") }) }));
		const thing = idOf("linear");
		const report = await reported(
			publish({
				admin: read({ linear: entry("x", { refuse: true }) }),
				pi: read({ linear: entry("https://pi.example/mcp") }),
			}),
		);
		assert.deepEqual(recordOf(report, "linear"), {
			at: "/items/linear",
			layer: "admin",
			rule: "strongest",
			status: "not-applied",
			text: "refused by its check; this Pi's file overridden",
		});
		assert.equal((await keptOf(thing))?.layer, "pi", "a typo never swaps in another server");
		await reported(
			publish({
				admin: read({ linear: entry("https://admin.example/mcp") }),
				pi: read({ linear: entry("https://pi.example/mcp") }),
			}),
		);
		assert.equal((await keptOf(thing))?.layer, "admin");
	});

	it("an admin entry off removes the thing, the Pi's entry on overridden: one record, applied", async () => {
		await reported(publish({ pi: read({ linear: entry("https://pi.example/mcp") }) }));
		const thing = idOf("linear");
		const report = await reported(
			publish({
				admin: read({ linear: entry("https://pi.example/mcp", { enabled: false }) }),
				pi: read({ linear: entry("https://pi.example/mcp") }),
			}),
		);
		assert.deepEqual(report.entries, [
			{
				at: "/items/linear",
				layer: "admin",
				rule: "strongest",
				status: "applied",
				text: "off in its file; this Pi's file overridden",
			},
		]);
		assert.equal(await keptOf(thing), null, "removed");
	});

	it("an entry waiting, and one of a kind not registered, are reported `waiting`; nothing made", async () => {
		const report = await reported(
			publish({
				pi: read({ seed: entry("x", { wait: true }), other: entry("https://o.example", { absent: true }) }),
			}),
		);
		assert.equal(recordOf(report, "seed")?.status, "waiting");
		assert.equal(recordOf(report, "other")?.status, "waiting");
		assert.equal(recordOf(report, "other")?.text, "waiting for p4-test-keeper");
		assert.equal(await keptOf(idOf("seed")), null);
		const settled = await until(keeper.settled, () => true, within("settled", context));
		assert.deepEqual(settled, [], "an entry waiting is never settled");
	});

	it("removes a thing whose key left the file, with no record; again, it comes back under the same id", async () => {
		await reported(
			publish({ pi: read({ linear: entry("https://a.example/mcp"), other: entry("https://o.example") }) }),
		);
		const thing = idOf("linear");
		const report = await reported(publish({ pi: read({ other: entry("https://o.example") }) }));
		assert.equal(recordOf(report, "linear"), undefined);
		assert.equal(await keptOf(thing), null);
		await eventually(
			() => KEEPER.urls.has(thing),
			(has) => !has,
		);
		await reported(
			publish({ pi: read({ linear: entry("https://a.example/mcp"), other: entry("https://o.example") }) }),
		);
		assert.notEqual(await keptOf(thing), null, "the same id again");
	});

	it("finds entries by file key, an own key only: `constructor` is kept, an inherited `toString` is no entry", async () => {
		const items = { constructor: entry("https://c.example", { name: "Builder" }) };
		await reported(publish({ pi: read(items) }));
		assert.notEqual(await keptOf(idOf("constructor")), null);
		await until(keeper.declarations, (now) => now.length === 1, within("declared", context));
		assert.deepEqual(declared(), ["constructor@pi"], "found by its key, not its display name");
		assert.equal(await keptOf(idOf("toString")), null);
	});
});

describe("the declarations", () => {
	it("an admin entry removed during a gated preparation: its declaration goes before the gate opens", async () => {
		const both = {
			admin: read({ linear: entry("https://admin.example/mcp") }),
			pi: read({ linear: entry("https://pi.example/mcp") }),
		};
		await reported(publish(both));
		await until(keeper.declarations, (now) => now.length === 1, within("declared", context));
		assert.deepEqual(declared(), ["linear@admin"]);
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		const g = publish({ pi: both.pi });
		await KEEPER.entered.promise;
		await until(keeper.declarations, (now) => now.length === 0, within("the downgrade's withdrawal", context));
		gate.resolve();
		await reported(g);
		await until(keeper.declarations, (now) => now.length === 1, within("the Pi's declaration", context));
		assert.deepEqual(declared(), ["linear@pi"]);
	});

	it("an unrelated entry's edit withdraws nothing", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example"), other: entry("https://o.example") }) }));
		await until(keeper.declarations, (now) => now.length === 2, within("declared", context));
		const before = keeper.declarations.value;
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		const g = publish({ pi: read({ linear: entry("https://a.example"), other: entry("https://p.example") }) });
		await KEEPER.entered.promise;
		await until(keeper.declarations, (now) => now.length === 1, within("only the edited one goes", context));
		assert.deepEqual(declared(), ["linear@pi"]);
		assert.equal(
			keeper.declarations.value?.[0],
			before?.find(({ key }) => key === "linear"),
		);
		gate.resolve();
		await reported(g);
	});

	it("A, B, then A again with the first preparation gated: the stale A is never published at the third state", async () => {
		const A = { pi: read({ linear: entry("https://a.example") }) };
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		const first = publish(A);
		await KEEPER.entered.promise;
		publish({ pi: read({ linear: entry("https://b.example") }) });
		const third = publish(A);
		gate.resolve();
		await reported(third);
		await until(keeper.declarations, (now) => now.length === 1, within("declared", context));
		assert.equal(keeper.declarations.value?.[0]?.generation, third, "the third state's own preparation");
		assert.equal(
			CONFIG.reports.some((report) => report.generation === first),
			false,
			"the overtaken pass reports nothing",
		);
	});
});

describe("settled", () => {
	it("stays out after a failed update, its record not-applied and its layer as it was; back after a success", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
		const thing = idOf("linear");
		await until(keeper.settled, (now) => now.includes(thing), within("settled", context));
		KEEPER.failUpdate = true;
		const failed = await reported(
			publish({
				admin: read({ linear: entry("https://admin.example") }),
				pi: read({ linear: entry("https://a.example") }),
			}),
		);
		assert.equal(recordOf(failed, "linear")?.status, "not-applied");
		assert.equal((await keptOf(thing))?.layer, "pi", "the layer stays as it was");
		assert.deepEqual(keeper.settled.value, []);
		KEEPER.failUpdate = false;
		KEEPER.dependency?.(1);
		await until(keeper.settled, (now) => now.includes(thing), within("settled after a success", context));
		assert.equal((await keptOf(thing))?.layer, "admin");
	});

	it("an unrelated edit keeps it settled; every entry removed, nothing is settled", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example"), other: entry("https://o.example") }) }));
		const thing = idOf("linear");
		await until(keeper.settled, (now) => now.length === 2, within("settled", context));
		await reported(publish({ pi: read({ linear: entry("https://a.example"), other: entry("https://p.example") }) }));
		await until(keeper.settled, (now) => now.length === 2, within("both settled", context));
		assert.ok(keeper.settled.value?.includes(thing));
		await reported(publish({ pi: read({}) }));
		await until(keeper.settled, (now) => now.length === 0, within("none settled", context));
	});
});

describe("the passes", () => {
	it("reports every generation, an empty one for a file naming nothing", async () => {
		const g = publish({ pi: read({}) });
		assert.deepEqual((await reported(g)).entries, []);
		const h = publish({});
		assert.deepEqual((await reported(h)).entries, []);
	});

	it("projects each read layer's raw entries once per state, never per declaration", async () => {
		const items = Object.fromEntries(Array.from({ length: 20 }, (_, n) => [`k${n}`, entry(`https://${n}.example`)]));
		await reported(publish({ admin: read({ a: entry("https://a.example") }), pi: read(items) }));
		await until(keeper.declarations, (now) => now.length === 21, within("declared", context));
		KEEPER.projections.length = 0;
		const g = publish({
			admin: read({ a: entry("https://a.example") }),
			pi: read({ ...items, k0: entry("https://x.example") }),
		});
		await reported(g);
		await until(keeper.declarations, (now) => now.length === 21, within("declared again", context));
		assert.deepEqual(KEEPER.projections.sort(), ["admin", "pi"], "one projection per read layer");
	});

	it("a dependency's change runs a pass without a file edit", async () => {
		const g = publish({ pi: read({ linear: entry("https://a.example") }) });
		await reported(g);
		const passes = KEEPER.entries.length;
		const reports = CONFIG.reports.length;
		KEEPER.dependency?.(7);
		await eventually(
			() => CONFIG.reports.length,
			(count) => count > reports,
		);
		assert.equal(KEEPER.entries.length, passes + 1, "one more pass, the same generation");
		assert.equal(CONFIG.reports.at(-1)?.generation, g);
	});

	it("one edit from idle runs one pass to its end: no second wake, no retry", async () => {
		const passes = KEEPER.entries.length;
		const g = publish({ pi: read({ linear: entry("https://a.example") }) });
		await reported(g);
		assert.equal(KEEPER.entries.length, passes + 1);
		assert.equal(CONFIG.reports.filter((report) => report.generation === g).length, 1);
	});

	it("a restore under way: every key held, nothing written; its end runs a pass on the newest state", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
		const thing = idOf("linear");
		const { restore } = await things.beginRestore({ kind: Item.name }, context);
		const g = publish({ pi: read({ linear: entry("https://b.example") }) });
		const held = await reported(g);
		assert.equal(recordOf(held, "linear")?.status, "held");
		assert.equal(recordOf(held, "linear")?.text, "a restore is under way: kept as it was");
		assert.deepEqual(KEEPER.updates, []);
		const before = CONFIG.reports.length;
		await things.endRestore({ restore }, context);
		await eventually(
			() => CONFIG.reports.slice(before).find((report) => report.generation === g),
			(report) => report !== undefined && recordOf(report, "linear")?.status === "applied",
		);
		assert.deepEqual(KEEPER.updates, [{ thing, url: "https://b.example", generation: g }]);
	});
});

describe("the passes and their waits", () => {
	it("removes every kept thing past one page of `kept.ofKeeper`", async () => {
		const items = Object.fromEntries(
			Array.from({ length: 1005 }, (_, n) => [`k${n}`, entry(`https://${n}.example`)]),
		);
		await reported(publish({ pi: read(items) }));
		const listed = await things.kept.ofKeeper.page({ keeper: keeperNames.name, file: ItemsFile.name }, 2000, context);
		assert.equal(listed.items.length, 1005);
		await reported(publish({ pi: read({}) }));
		const left = await things.kept.ofKeeper.page({ keeper: keeperNames.name, file: ItemsFile.name }, 2000, context);
		assert.equal(left.items.length, 0, "every one removed, the second page's too");
	});

	it("a kind that leaves mid-pass makes its entry wait, the pass goes on; loaded again, the next pass makes it", async () => {
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		const g = publish({
			pi: read({ gauge: entry("https://g.example", { other: true }), linear: entry("https://a.example") }),
		});
		await KEEPER.entered.promise;
		await w.reload(OTHER_FACET.name, context, UNLOADED);
		gate.resolve();
		const report = await eventually(
			() => CONFIG.reports.findLast((r) => r.generation === g),
			(r) => r !== undefined && recordOf(r, "gauge")?.status === "waiting",
		);
		assert.equal(recordOf(report!, "linear")?.status, "applied", "another entry is applied meanwhile");
		assert.equal(await keptOf(thingIdFor(pi, Other, "gauge")), null);
		await w.reload(OTHER_FACET.name, context, OTHER_FACET.facet);
		await eventually(
			() => CONFIG.reports.findLast((r) => r.generation === g),
			(r) => r !== undefined && recordOf(r, "gauge")?.status === "applied",
		);
		assert.notEqual(await keptOf(thingIdFor(pi, Other, "gauge")), null, "made once its kind is back");
	});

	it("a newer state cancels a pass waiting on an earlier thing's retirement; the newest pass applies", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
		const thing = idOf("linear");
		const deleting = Promise.withResolvers<void>();
		KEEPER.deleteGate = deleting.promise;
		await reported(publish({ pi: read({}) }));
		assert.equal(await keptOf(thing), null);
		const waits = w.count(KEYED_WAITS);
		const stale = publish({ pi: read({ linear: entry("https://b.example") }) });
		// The pass's kept make waits while the earlier thing's retirement runs.
		await eventually(
			() => w.count(KEYED_WAITS),
			(now) => now > waits,
		);
		const passes = KEEPER.entries.length;
		const newest = publish({ pi: read({ linear: entry("https://c.example") }) });
		// The routine is serialized: the newest pass prepares only once the waiting one ended, cancelled.
		await eventually(
			() => KEEPER.entries.length,
			(now) => now > passes,
		);
		deleting.resolve();
		const report = await reported(newest);
		assert.equal(recordOf(report, "linear")?.status, "applied");
		assert.equal(KEEPER.urls.get(thing), "https://c.example");
		assert.equal(
			CONFIG.reports.some((r) => r.generation === stale),
			false,
			"the cancelled pass reports nothing",
		);
		assert.deepEqual(w.errors, [], "no routine failed");
	});

	it("an unrelated edit keeps each unchanged entry's declaration object, from its first preparation", async () => {
		const first = publish({ pi: read({ linear: entry("https://a.example"), other: entry("https://o.example") }) });
		await reported(first);
		await until(keeper.declarations, (now) => now.length === 2, within("declared", context));
		const before = keeper.declarations.value!.find(({ key }) => key === "linear");
		await reported(publish({ pi: read({ linear: entry("https://a.example"), other: entry("https://p.example") }) }));
		await until(
			keeper.declarations,
			(now) =>
				now.some(
					({ key, prepared }) => key === "other" && isDeepStrictEqual(prepared, { url: "https://p.example" }),
				),
			within("the edited one declared again", context),
		);
		const after = keeper.declarations.value!.find(({ key }) => key === "linear");
		assert.ok(after === before, "the same object");
		assert.equal(after?.generation, first, "its first preparation's generation");
	});

	it("an unrelated edit republishes no `settled`", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
		await until(keeper.settled, (now) => now.length === 1, within("settled", context));
		const settled = await keeper.settled.watch(context);
		let calls = 0;
		settled.start(async () => void calls++);
		try {
			// What the watch told of the state before the edit.
			await new Promise((resolve) => setImmediate(resolve));
			const before = calls;
			// A new generation whose entries are the same: an edit elsewhere in the file.
			await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
			assert.equal(calls, before, "settled told nothing new");
		} finally {
			await settled.stop();
		}
	});
});
