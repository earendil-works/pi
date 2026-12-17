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
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	type JsonValue,
	map,
	obj,
	opt,
	type P4Principal,
	type PluginFacet,
	plugin,
	type Reference,
	str,
	type ThingId,
	ThingId as ThingIdSchema,
	unknown,
	until,
	viewer,
	type Watchable,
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
import { serveConfigFiles, within } from "@earendil-works/p4/v1/testing";
import { ATTACH_DECLARED } from "../../src/config/config-file.ts";
import { FollowedValue, type ReadonlyJson } from "../../src/followed-value.ts";
import { KEYED_WAITS } from "../../src/things/keyed-make.ts";
import { RestoreGate } from "../../src/things/restores.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { eventually } from "../until.ts";
import { Board } from "./kinds.ts";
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

/** A kind no keeper keeps, which device policy may restrict: a policy for it is no keeper's concern. */
const Spare = otherNames.thing("spare", {
	version: 1,
	make: { atLeast: editor },
	input: obj({}),
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, atLeast: viewer } },
});

/** The other kind's plugin (and `Spare`), as loaded; `UNLOADED` serves nothing (the kinds left). */
const OTHER_FACET: PluginFacet<P4Principal> = {
	name: "p4-test-keeper-other",
	facet: defineFacet((host) => {
		thingServer(host, Other, { implement: () => ({}) });
		thingServer(host, Spare, { implement: () => ({}), policy: { restrict: {} } });
	}),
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
	settlementReads: 0,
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
	/** What the next `update` waits for (once), and its arrival. */
	updateGate: undefined as Promise<void> | undefined,
	updating: Promise.withResolvers<void>(),
	/** How many of the next makes of the kept kind fail in `making`. */
	failMakings: 0,
	/** What the next `making` of the kept kind waits for (once), and its arrival. */
	makeGate: undefined as Promise<void> | undefined,
	makingEntered: Promise.withResolvers<void>(),
	/** The address every entry is prepared with in place of its own (a placement a dependency changed). */
	placed: undefined as string | undefined,
	/** What the maker's lookup (`by`) waits for, given its context's signal (`undefined`: nothing). */
	byWait: undefined as ((signal: AbortSignal) => Promise<void>) | undefined,
	/** The keeper's dependency, raised by a case. */
	dependency: undefined as ((value: number) => void) | undefined,
};

/** A raw entry, as the file holds it: an address, or an entry off, refused or waiting. */
const entry = (url: string, more: Record<string, JsonValue> = {}): JsonValue => ({ url, ...more });

/** Rejects with `context`'s reason once it is cancelled (a wait that honours it). */
function cancellation(context: Context): Promise<never> {
	return new Promise((_resolve, reject) => {
		const signal = context.abortSignal;
		if (signal === undefined) return;
		if (signal.aborted) reject(signal.reason);
		else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
}

/**
 * The keeper's checks of one layer's entries, waiting at the case's gate under `context` as a placement would:
 * `refuse`, `wait`, `absent`, `other` and `board` flags stand for an entry's own checks and its kind.
 */
async function entriesOf(
	read: LayerValue<FileValue, FileValue>,
	context: Context,
): Promise<ReadonlyMap<string, LayerEntry>> {
	KEEPER.entries.push(read.layer);
	const gate = KEEPER.gate;
	if (gate !== undefined) {
		KEEPER.gate = undefined;
		KEEPER.entered.resolve();
		await Promise.race([gate, cancellation(context)]);
	}
	const entries = new Map<string, LayerEntry>();
	for (const [key, raw] of Object.entries(itemsOf(read))) {
		const fields = raw as Record<string, JsonValue>;
		if (fields.enabled === false) entries.set(key, { kind: "disabled" });
		else if (fields.refuse === true) entries.set(key, { kind: "refused", reason: "refused by its check" });
		else if (fields.wait === true) entries.set(key, { kind: "waiting", reason: "waiting for its seed" });
		else {
			const url = KEEPER.placed ?? String(fields.url);
			const prepared = {
				key,
				name: String(fields.name ?? key),
				input: { url },
				prepared: { url },
				layer: read.layer,
			};
			entries.set(key, {
				kind: "entry",
				entry:
					fields.board === true
						? keptEntry(Board, { ...prepared, input: {} })
						: fields.absent === true
							? keptEntry(Absent, prepared)
							: fields.other === true
								? keptEntry(Other, prepared)
								: keptEntry(Item, {
										...prepared,
										update: async (thing, generation) => {
											const gate = KEEPER.updateGate;
											if (gate !== undefined) {
												KEEPER.updateGate = undefined;
												KEEPER.updating.resolve();
												await gate;
											}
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
			// Restrictable: device policy's part for it wakes the keeper.
			policy: { restrict: {} },
			making: async ({ thing, input }) => {
				const gate = KEEPER.makeGate;
				if (gate !== undefined) {
					KEEPER.makeGate = undefined;
					KEEPER.makingEntered.resolve();
					await gate;
				}
				if (KEEPER.failMakings > 0) {
					KEEPER.failMakings--;
					throw new Error("the making failed");
				}
				KEEPER.urls.set(thing, input.url);
			},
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
				kinds: [Item.name, Absent.name, Other.name, Board.name],
				dependencies: [dependency],
				by: async (_ctx, context) => {
					await KEEPER.byWait?.(context.abortSignal!);
					return { kind: "plugin", plugin: keeperNames.name };
				},
				pointer: (key) => `/items/${key}`,
				rawEntries: (read) => {
					KEEPER.projections.push(read.layer);
					return itemsOf(read);
				},
				entries: (read, _ctx, context) => entriesOf(read, context),
			});
			return {
				declarations: kept.declarations,
				settled: self.derive([kept.settled], ([ids]) => {
					KEEPER.settlementReads++;
					return ids;
				}),
			};
		});
	}),
};

/** The config reader's stand-in: the file's state, which the test publishes, and the reports the keeper made. */
const CONFIG = {
	state: new FollowedValue<ReadonlyJson>(null),
	reports: [] as ConfigReport[],
	/** pi.json's state (device policy), which a case publishes (`policy`). */
	policy: new FollowedValue<ReadonlyJson>(null),
};

/** The current state, typed. */
const stateNow = () => CONFIG.state.value as unknown as ConfigState<Items, Items>;

/** The base's runtime as far as the things layer and the keeper read it: the machine and the config reader. */
const RUNTIME: PluginFacet<P4Principal> = {
	name: "pi.server",
	facet: defineFacet((host) => {
		serveConfigFiles(host);
		host.serve(ServerRuntime, {
			compose: () =>
				({
					machine: { user: "ann", hostname: "test" },
					config: {
						attach: (file: { readonly name: string }) =>
							file.name === POLICY_FILE ? CONFIG.policy.attach : CONFIG.state.attach,
						[ATTACH_DECLARED]: () => CONFIG.state.attach,
						current: (name: string, generation: number) =>
							name === POLICY_FILE
								? generation === policyNow().generation
								: name === ItemsFile.name && generation === stateNow().generation,
						report: (name: string, report: ConfigReport) => {
							if (name === POLICY_FILE) return report.generation === policyNow().generation;
							if (name !== ItemsFile.name || report.generation !== stateNow().generation) return false;
							CONFIG.reports.push(report);
							return true;
						},
					},
				}) as unknown as ServerRuntime,
		});
	}),
};

/** Device policy's file (the store installs the policy from its state). */
const POLICY_FILE = "pi.json";

/** pi.json's current state. */
const policyNow = () => CONFIG.policy.value as unknown as ConfigState<JsonValue, JsonValue>;

/** Publishes pi.json's next state: the administrator's `kinds` (device policy). */
function policy(kinds: Readonly<Record<string, JsonValue>>): void {
	const next: ConfigState<JsonValue, JsonValue> = {
		name: POLICY_FILE,
		generation: (policyNow()?.generation ?? 0) + 1,
		layers: { admin: { kind: "read", value: { kinds }, sources: [] }, pi: { kind: "absent" } },
		problems: [],
	};
	CONFIG.policy.set(next as unknown as ReadonlyJson);
}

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
	KEEPER.updateGate = undefined;
	KEEPER.updating = Promise.withResolvers<void>();
	KEEPER.failMakings = 0;
	KEEPER.makeGate = undefined;
	KEEPER.makingEntered = Promise.withResolvers<void>();
	KEEPER.placed = undefined;
	KEEPER.byWait = undefined;
	KEEPER.deleteGate = undefined;
	CONFIG.state = new FollowedValue<ReadonlyJson>(null);
	CONFIG.policy = new FollowedValue<ReadonlyJson>(null);
	policy({});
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
	// A wait that never ends prints what it waited for: `{"generation":<g>,"report":null}`.
	const { report } = await eventually(
		() => ({ generation: g, report: CONFIG.reports.findLast((report) => report.generation === g) ?? null }),
		({ report }) => report !== null,
	);
	return report!;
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
		assert.equal(recordOf(report, "other")?.status, "waiting", "a kind not registered waits");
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

	it("a change of device policy's part for its kind runs a pass; another kind's runs none", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
		const passes = KEEPER.entries.length;
		const reports = CONFIG.reports.length;
		policy({ [Spare.name]: { make: "none" } });
		// A pass that is sure to run after it: the policy for the keeper's own kind (the routine is serialized).
		policy({ [Spare.name]: { make: "none" }, [Item.name]: { make: "none" } });
		await eventually(
			() => CONFIG.reports.length,
			(count) => count > reports,
		);
		assert.equal(KEEPER.entries.length, passes + 1, "one pass: none for another kind's policy");
	});

	it("a kind replaced by a hot reload while a make of it runs makes the entry once loaded", async () => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const waiting = defineFacet((host) =>
			thingServer(host, Other, {
				implement: () => ({}),
				making: async () => {
					entered.resolve();
					await resume.promise;
				},
			}),
		);
		await w.reload(OTHER_FACET.name, context, waiting);
		const key = "gauge";
		const g = publish({ pi: read({ [key]: entry("https://g.example", { other: true }) }) });
		await entered.promise;
		// Replaced with the kind still registered: the make of the old registration is refused at its commit.
		try {
			await w.reload(OTHER_FACET.name, context, OTHER_FACET.facet);
		} finally {
			resume.resolve();
		}
		await eventually(
			() => CONFIG.reports.findLast((report) => report.generation === g),
			(report) => report !== undefined && recordOf(report, key)?.status === "applied",
		);
		assert.notEqual(await keptOf(thingIdFor(pi, Other, key)), null, "made with the new registration");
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
		// The routine is serialized: the newest pass prepares only once the waiting one ended, cancelled (a pass never
		// cancelled leaves `{"newestPrepared":false}` among the case's waits).
		await eventually(
			() => ({ newestPrepared: KEEPER.entries.length > passes }),
			({ newestPrepared }) => newestPrepared,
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

/** Every value `source` takes from now until `stop`, the first one included (a watch's calls). */
async function recording<T>(source: Watchable<T>) {
	const handle = await source.watch(context);
	const values: T[] = [handle.value];
	handle.start(async (call) => {
		if (call.kind === "value") values.push(call.value);
	});
	return { values, stop: () => handle.stop() };
}

describe("failures, holds and cancellation", () => {
	it("reports a failed removal of a key gone from the file, not a clean empty pass, and logs why", async (t) => {
		await reported(publish({ pi: read({ old: entry("a") }) }));
		t.mock.method(TreeWrites.prototype, "remove", async () => {
			throw new Error("unable to remove");
		});
		const logged = t.mock.method(console, "error", () => {});
		const report = await reported(publish({}));
		assert.ok(
			logged.mock.calls.some(({ arguments: [line] }) =>
				/p4-test-keeper: keeping p4-test-keeper\.json: .*unable to remove/.test(String(line)),
			),
			"the failure is in the server's log",
		);
		assert.notEqual(await keptOf(idOf("old")), null);
		assert.deepEqual(
			report.entries.map(({ at, status }) => [at, status]),
			[["/items/old", "not-applied"]],
		);
		assert.match(report.entries[0]!.text, /couldn't be removed: it failed \(in the server's log\)/);
	});

	it("reports a changed kind as waiting without deleting the old thing", async () => {
		await reported(publish({ pi: read({ item: entry("a") }) }));
		const report = await reported(publish({ pi: read({ item: entry("b", { absent: true }) }) }));
		assert.equal(recordOf(report, "item")?.status, "waiting");
		assert.notEqual(await keptOf(idOf("item")), null, "waiting never deletes the thing");
	});

	it("does not remove the key's thing of another kind while a layer is unreadable", async () => {
		const key = "p4-test-keeper.item";
		await reported(publish({ pi: read({ [key]: entry("a", { board: true }) }) }));
		const thing = thingIdFor(pi, Board, key);
		assert.notEqual(await keptOf(thing), null);
		const report = await reported(publish({ admin: read({ [key]: entry("b") }), pi: UNREADABLE }));
		assert.equal(recordOf(report, key)?.status, "applied");
		assert.notEqual(await keptOf(thing), null, "an unreadable layer is no proof of removal");
	});

	it("removes the key's thing of another kind once its entry's kind changed, every layer read", async () => {
		const key = "p4-test-keeper.item";
		await reported(publish({ pi: read({ [key]: entry("a", { board: true }) }) }));
		const old = thingIdFor(pi, Board, key);
		const report = await reported(publish({ pi: read({ [key]: entry("b") }) }));
		assert.equal(recordOf(report, key)?.status, "applied");
		assert.equal(await keptOf(old), null);
		assert.notEqual(await keptOf(idOf(key)), null);
	});

	it("folds a failed removal of the key's thing of another kind into the key's one record", async (t) => {
		const key = "p4-test-keeper.item";
		await reported(publish({ pi: read({ [key]: entry("a", { board: true }) }) }));
		const old = thingIdFor(pi, Board, key);
		t.mock.method(TreeWrites.prototype, "remove", async () => {
			throw new Error("unable to remove");
		});
		const report = await reported(publish({ pi: read({ [key]: entry("b") }) }));
		assert.notEqual(await keptOf(old), null);
		assert.notEqual(await keptOf(idOf(key)), null);
		assert.deepEqual(
			report.entries.map(({ status }) => status),
			["not-applied"],
		);
	});

	it("a withdrawn declaration and settlement stay out until a preparation brings them back", async () => {
		const first = publish({ pi: read({ item: entry("a") }) });
		await reported(first);
		await until(keeper.settled, (ids) => ids.includes(idOf("item")), within("settled", context));
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		publish({ pi: read({ item: entry("b") }) });
		await KEEPER.entered.promise;
		await until(keeper.settled, (ids) => ids.length === 0, within("unsettled", context));
		const blocked = Promise.withResolvers<void>();
		KEEPER.entered = Promise.withResolvers<void>();
		KEEPER.gate = blocked.promise;
		const newest = publish({ pi: read({ item: entry("a") }) });
		gate.resolve();
		await KEEPER.entered.promise;
		const whilePreparing = {
			declarations: (await until(keeper.declarations, () => true, context)).map((d) => d.generation),
			settled: await until(keeper.settled, () => true, context),
		};
		blocked.resolve();
		await reported(newest);
		assert.deepEqual(whilePreparing, { declarations: [], settled: [] });
		await until(keeper.settled, (ids) => ids.includes(idOf("item")), within("settled again", context));
	});

	it("a failed update on a dependency wake leaves the id unsettled", async () => {
		await reported(publish({ pi: read({ item: entry("a") }) }));
		await until(keeper.settled, (ids) => ids.includes(idOf("item")), within("settled", context));
		const before = CONFIG.reports.length;
		KEEPER.placed = "b";
		KEEPER.failUpdate = true;
		KEEPER.dependency?.(1);
		await eventually(
			() => CONFIG.reports.length,
			(count) => count > before,
		);
		assert.equal(recordOf(CONFIG.reports.at(-1)!, "item")?.status, "not-applied");
		const declared = await until(keeper.declarations, () => true, context);
		assert.deepEqual(declared[0]?.prepared, { url: "b" });
		assert.equal(KEEPER.urls.get(idOf("item")), "a");
		assert.deepEqual(await until(keeper.settled, () => true, context), [], "a failed update is not settled");
	});

	it("keeps the overridden layer in a failure record", async () => {
		await reported(publish({ pi: read({ item: entry("a") }) }));
		KEEPER.failUpdate = true;
		const report = await reported(publish({ admin: read({ item: entry("b") }), pi: read({ item: entry("a") }) }));
		assert.equal(recordOf(report, "item")?.status, "not-applied");
		assert.match(recordOf(report, "item")!.text, /this Pi's file overridden/);
	});

	it("reports a held row no readable layer still names", async () => {
		await reported(publish({ admin: read({ item: entry("a") }) }));
		const report = await reported(publish({ pi: UNREADABLE }));
		assert.notEqual(await keptOf(idOf("item")), null);
		assert.deepEqual(
			report.entries.map(({ at, status }) => [at, status]),
			[["/items/item", "held"]],
		);
	});

	it("a restore's held records keep the winning layer and the layers it overrides", async () => {
		await reported(publish({ admin: read({ item: entry("a") }), pi: read({ item: entry("b") }) }));
		const { restore } = await things.beginRestore({ kind: Item.name }, context);
		try {
			const report = await reported(publish({ admin: read({ item: entry("c") }), pi: read({ item: entry("b") }) }));
			assert.deepEqual(recordOf(report, "item"), {
				at: "/items/item",
				layer: "admin",
				rule: "strongest",
				status: "held",
				text: "a restore is under way: kept as it was; this Pi's file overridden",
			});
		} finally {
			await things.endRestore({ restore }, context);
		}
	});

	it("a write a restore refuses mid-pass holds that key and every one after it", async (t) => {
		// A restore refusing the keeper's make without the restore's wake (its own gate): the pass holds what is left.
		const busy = new RestoreGate();
		busy.begin(Item.name);
		const real = RestoreGate.prototype.refuseWrite;
		let refusals = 1;
		t.mock.method(RestoreGate.prototype, "refuseWrite", function (this: RestoreGate) {
			if (refusals > 0) {
				refusals--;
				real.call(busy);
			}
			real.call(this);
		});
		const report = await reported(
			publish({ pi: read({ a: entry("https://a.example"), b: entry("https://b.example") }) }),
		);
		assert.deepEqual(
			report.entries.map(({ at, status, text }) => [at, status, text]),
			[
				["/items/a", "held", "a restore is under way: kept as it was"],
				["/items/b", "held", "a restore is under way: kept as it was"],
			],
			"held from the refused write on",
		);
	});

	it("reports a failed removal of a kept thing whose key it doesn't know at `/`, naming the thing", async (t) => {
		// A kept thing of the keeper's file the loop never kept (its key unknown to it).
		const stray = await things.make(
			{
				kind: Item.name,
				workspace: pi,
				name: "Stray",
				input: { url: "https://s.example" },
				by: { kind: "plugin", plugin: keeperNames.name },
				key: "stray",
				kept: { keeper: keeperNames.name, layer: "pi", file: ItemsFile.name, generation },
			},
			context,
		);
		t.mock.method(TreeWrites.prototype, "remove", async () => {
			throw new Error("unable to remove");
		});
		const report = await reported(publish({ pi: read({}) }));
		assert.deepEqual(
			report.entries.map(({ at, status, text }) => [at, status, text]),
			[["/", "not-applied", `a kept thing (${stray.thing}): couldn't be removed: it failed (in the server's log)`]],
		);
	});

	it("a newer generation cancels a page read of the keeper's rows quietly", async (t) => {
		const query = things.kept.ofKeeper;
		const page = query.page;
		const entered = Promise.withResolvers<void>();
		let calls = 0;
		t.mock.method(
			Object.getPrototypeOf(query),
			"page",
			async function (this: typeof query, ...args: Parameters<typeof page>) {
				const answer = await page.call(this, ...args);
				if (args[0].file === ItemsFile.name && ++calls === 1) {
					entered.resolve();
					await cancellation(args[2]);
				}
				return answer;
			},
		);
		const old = publish({ pi: read({ old: entry("a") }) });
		await entered.promise;
		const current = publish({ pi: read({ item: entry("b") }) });
		await reported(current);
		assert.deepEqual(
			CONFIG.reports.filter((r) => r.generation >= old).map((r) => r.generation),
			[current],
		);
		assert.equal(calls, 2);
		assert.equal(await keptOf(idOf("old")), null);
		assert.notEqual(await keptOf(idOf("item")), null);
		assert.deepEqual(w.errors, []);
	});

	it("a newer generation cancels the maker's lookup", async () => {
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<AbortSignal>();
		KEEPER.byWait = async (signal) => {
			KEEPER.byWait = undefined;
			entered.resolve(signal);
			await Promise.race([
				gate.promise,
				new Promise((_resolve, reject) =>
					signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
				),
			]);
		};
		const old = publish({ pi: read({ old: entry("a") }) });
		const signal = await entered.promise;
		const current = publish({ pi: read({ item: entry("b") }) });
		await reported(current);
		assert.equal(signal.aborted, true, "the lookup's wait ended with the pass");
		assert.equal(
			CONFIG.reports.some((r) => r.generation === old),
			false,
		);
		gate.resolve();
		assert.deepEqual(w.errors, []);
	});
});

describe("cancellation, stale preparations and own keys", () => {
	it("a newer edit cancels a pass waiting in its preparation: the edit applies, the old pass ends quietly", async () => {
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		const first = publish({ pi: read({ linear: entry("https://a.example") }) });
		await KEEPER.entered.promise;
		// The gate never opens: only a cancel ends the first pass's wait.
		const second = publish({ pi: read({ linear: entry("https://b.example") }) });
		assert.equal(recordOf(await reported(second), "linear")?.status, "applied");
		assert.equal(KEEPER.urls.get(idOf("linear")), "https://b.example");
		assert.equal(
			CONFIG.reports.some((report) => report.generation === first),
			false,
			"the first generation reports nothing",
		);
		assert.deepEqual(w.errors, [], "no routine failed");
	});

	it("A, B, then A again with the first preparation gated: no declaration of the first state is ever published", async () => {
		const seen = await recording(keeper.declarations);
		try {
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
			assert.equal(
				seen.values.flat().some((declaration) => declaration.generation === first),
				false,
				"the stale preparation was never published",
			);
		} finally {
			await seen.stop();
		}
	});

	it("an identical entry added again is never settled before its make succeeds", async () => {
		await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
		const thing = idOf("linear");
		await until(keeper.settled, (now) => now.includes(thing), within("settled", context));
		await reported(publish({ pi: read({}) }));
		await until(keeper.settled, (now) => now.length === 0, within("none settled", context));
		const seen = await recording(keeper.settled);
		try {
			KEEPER.failMakings = 1;
			const again = await reported(publish({ pi: read({ linear: entry("https://a.example") }) }));
			assert.equal(recordOf(again, "linear")?.status, "not-applied");
			assert.equal(
				seen.values.some((ids) => ids.includes(thing)),
				false,
				"settled before its make succeeded",
			);
		} finally {
			await seen.stop();
		}
		KEEPER.dependency?.(5);
		await until(keeper.settled, (now) => now.includes(thing), within("settled once made", context));
	});

	it("a stronger layer turning unreadable withdraws a weaker entry's declaration at once", async () => {
		await reported(publish({ admin: read({}), pi: read({ linear: entry("https://a.example") }) }));
		await until(keeper.declarations, (now) => now.length === 1, within("declared", context));
		const gate = Promise.withResolvers<void>();
		KEEPER.gate = gate.promise;
		KEEPER.entered = Promise.withResolvers<void>();
		const g = publish({ admin: UNREADABLE, pi: read({ linear: entry("https://a.example") }) });
		await until(keeper.declarations, (now) => now.length === 0, within("withdrawn while uncertain", context));
		gate.resolve();
		await reported(g);
	});

	it("an entry named `toString` stays declared under a stronger layer without that key (an own key only)", async () => {
		await reported(
			publish({
				admin: read({ other: entry("https://o.example") }),
				pi: read({ toString: entry("https://t.example") }),
			}),
		);
		await until(keeper.declarations, (now) => now.length === 2, within("both declared", context));
		const seen = await recording(keeper.declarations);
		try {
			// An edit of the admin's other entry: the Pi's `toString` is never overridden by an inherited property.
			await reported(
				publish({
					admin: read({ other: entry("https://p.example") }),
					pi: read({ toString: entry("https://t.example") }),
				}),
			);
			await until(keeper.declarations, (d) => d.some(({ key }) => key === "other"), within("redeclared", context));
			assert.ok(
				seen.values.every((declared) => declared.some(({ key }) => key === "toString")),
				"never withdrawn",
			);
		} finally {
			await seen.stop();
		}
	});
});

describe("settlement carried over from a previous pass", () => {
	it("a failed update of an unchanged entry is not settled", async () => {
		await reported(publish({ pi: read({ item: entry("a") }) }));
		await until(keeper.settled, (ids) => ids.includes(idOf("item")), context);
		const before = CONFIG.reports.length;
		KEEPER.failUpdate = true;
		KEEPER.dependency?.(1);
		await eventually(
			() => CONFIG.reports.length,
			(count) => count > before,
		);
		assert.equal(recordOf(CONFIG.reports.at(-1)!, "item")?.status, "not-applied");
		assert.deepEqual(await until(keeper.settled, () => true, context), [], "failed update remained settled");
	});

	it("an unrelated edit doesn't recompute a reader of settlement", async () => {
		await reported(publish({ pi: read({ item: entry("a") }) }));
		const id = idOf("item");
		await until(keeper.settled, (ids) => ids.includes(id), context);
		const seen = await recording(keeper.settled);
		try {
			const before = KEEPER.settlementReads;
			await reported(publish({ pi: read({ item: entry("a") }) }));
			assert.equal(KEEPER.settlementReads, before, "no new applied publication on an unrelated edit");
		} finally {
			await seen.stop();
		}
	});

	it("a folded A B A followed by a failed live update stays unsettled", async () => {
		const A = { pi: read({ item: entry("a") }) };
		await reported(publish(A));
		await until(keeper.settled, (ids) => ids.includes(idOf("item")), context);
		KEEPER.failUpdate = true;
		publish({ pi: read({ item: entry("b") }) });
		const final = publish(A);
		const report = await reported(final);
		assert.equal(recordOf(report, "item")?.status, "not-applied");
		assert.equal(keeper.declarations.value![0]!.generation, final);
		assert.deepEqual(
			await until(keeper.settled, () => true, context),
			[],
			"withdrawn id settled again despite failure",
		);
	});

	it("a keep that failed loses its record also when a newer state ends the pass early", async () => {
		await reported(publish({ pi: read({ a: entry("a") }) }));
		const a = idOf("a");
		await until(keeper.settled, (ids) => ids.includes(a), within("settled", context));
		// The next state: a unchanged (its update fails), b new (its making waits).
		KEEPER.failUpdate = true;
		const makeGate = Promise.withResolvers<void>();
		KEEPER.makeGate = makeGate.promise;
		publish({ pi: read({ a: entry("a"), b: entry("b") }) });
		await KEEPER.makingEntered.promise;
		// A newer state while b's make waits: its pass waits in its preparation, the old one ends at b's stale make.
		const prepGate = Promise.withResolvers<void>();
		KEEPER.gate = prepGate.promise;
		const newest = publish({ pi: read({ a: entry("a"), b: entry("b"), c: entry("c") }) });
		makeGate.resolve();
		await KEEPER.entered.promise;
		const whilePreparing = await until(keeper.settled, () => true, context);
		prepGate.resolve();
		await reported(newest);
		assert.equal(whilePreparing.includes(a), false, "a failed keep left settled by a pass ended early");
	});

	it("a changed entry is not settled by the earlier value's record while its update runs", async () => {
		await reported(publish({ pi: read({ item: entry("a") }) }));
		const thing = idOf("item");
		await until(keeper.settled, (ids) => ids.includes(thing), within("settled", context));
		const gate = Promise.withResolvers<void>();
		KEEPER.updateGate = gate.promise;
		const changed = publish({ pi: read({ item: entry("b") }) });
		await KEEPER.updating.promise;
		assert.deepEqual(await until(keeper.settled, () => true, context), [], "a changed entry waits for its update");
		gate.resolve();
		await reported(changed);
		await until(keeper.settled, (ids) => ids.includes(thing), within("settled once updated", context));
	});

	it("a thing removed meanwhile is not settled by its record while it is made again", async () => {
		const A = { pi: read({ item: entry("a") }) };
		await reported(publish(A));
		const thing = idOf("item");
		await until(keeper.settled, (ids) => ids.includes(thing), within("settled", context));
		await things.remove({ thing }, context);
		const gate = Promise.withResolvers<void>();
		KEEPER.makeGate = gate.promise;
		const again = publish(A);
		await KEEPER.makingEntered.promise;
		assert.deepEqual(await until(keeper.settled, () => true, context), [], "a removed thing waits for its make");
		gate.resolve();
		await reported(again);
		await until(keeper.settled, (ids) => ids.includes(thing), within("settled once made", context));
	});

	it("missing row and failed make cannot be settled by an old record", async () => {
		const A = { pi: read({ item: entry("a") }) };
		await reported(publish(A));
		const thing = idOf("item");
		await until(keeper.settled, (ids) => ids.includes(thing), context);
		await things.remove({ thing }, context);
		KEEPER.failMakings = 1;
		const report = await reported(publish(A));
		assert.equal(recordOf(report, "item")?.status, "not-applied");
		assert.equal(await keptOf(thing), null);
		assert.deepEqual(await until(keeper.settled, () => true, context), [], "gone and not made is not settled");
	});

	it("no settlement for an entry while waiting for the kind to come back", async () => {
		const g = publish({ pi: read({ gauge: entry("g", { other: true }) }) });
		await reported(g);
		const thing = thingIdFor(pi, Other, "gauge");
		await until(keeper.settled, (ids) => ids.includes(thing), context);
		await w.reload(OTHER_FACET.name, context, UNLOADED);
		await eventually(
			() => CONFIG.reports.findLast((r) => r.generation === g),
			(r) => r !== undefined && recordOf(r, "gauge")?.status === "waiting",
		);
		assert.deepEqual(await until(keeper.settled, () => true, context), [], "waiting id stayed settled");
	});

	it("an entry that changed and failed loses its record: back to its earlier value, it waits for its own update", async () => {
		await reported(publish({ pi: read({ item: entry("a") }) }));
		const thing = idOf("item");
		await until(keeper.settled, (ids) => ids.includes(thing), within("settled", context));
		KEEPER.failUpdate = true;
		assert.equal(
			recordOf(await reported(publish({ pi: read({ item: entry("b") }) })), "item")?.status,
			"not-applied",
		);
		KEEPER.failUpdate = false;
		const gate = Promise.withResolvers<void>();
		KEEPER.updateGate = gate.promise;
		KEEPER.updating = Promise.withResolvers<void>();
		const back = publish({ pi: read({ item: entry("a") }) });
		await KEEPER.updating.promise;
		assert.deepEqual(await until(keeper.settled, () => true, context), [], "not settled before its update");
		gate.resolve();
		await reported(back);
		await until(keeper.settled, (ids) => ids.includes(thing), within("settled once updated", context));
	});

	it("a new keep whose old-kind cleanup failed stays applied and settled; the key's record says not applied", async (t) => {
		const key = "p4-test-keeper.item";
		await reported(publish({ pi: read({ [key]: entry("a", { board: true }) }) }));
		t.mock.method(TreeWrites.prototype, "remove", async () => {
			throw new Error("unable to remove");
		});
		const report = await reported(publish({ pi: read({ [key]: entry("b") }) }));
		assert.equal(recordOf(report, key)?.status, "not-applied");
		await until(keeper.settled, (ids) => ids.includes(idOf(key)), within("the new thing settled", context));
	});

	it("says the key's thing of another kind is kept as it was while a layer can't be read", async () => {
		const key = "p4-test-keeper.item";
		await reported(publish({ pi: read({ [key]: entry("a", { board: true }) }) }));
		const report = await reported(publish({ admin: read({ [key]: entry("b") }), pi: UNREADABLE }));
		assert.equal(
			recordOf(report, key)?.text,
			"kept; its thing of another kind kept as it was (this Pi's file can't be read)",
		);
	});
});
