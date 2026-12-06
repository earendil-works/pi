// Each kind as the store last registered it (`kind-forms.ts`): a thing kind's ticks recorded with whom each is for and
// the ticks it gives, written by one commit only where the row differs; a kind no plugin registers now read from them
// (`lookup.ts`), its readings made once per record and let go with it; a kind never recorded counts for nobody.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, method, plugin, type TableItem } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected, eventually } from "../../../test/until.ts";
import type { KindInfo } from "../kind.ts";
import { FormRecorder, type KindFormRow, recordedTicksOf } from "../kind-forms.ts";
import { lookupOf } from "../lookup.ts";
import { ADMIN_REACH } from "../rungs.ts";
import type { RecordedTicks } from "../tables.ts";
import { BOARD_PATH, Board, Chained, Defaults } from "./kinds.ts";
import { probe } from "./world-probe.ts";

const testNames = plugin("test");

/** The registry's value with kinds `infos` (by name). */
const registered = (...kinds: readonly { readonly name: KindName; readonly info: KindInfo }[]) =>
	new Map<KindName, TableItem<KindInfo>>(kinds.map(({ name, info }) => [name, { plugin: BOARD_PATH, value: info }]));

/** The board's ticks as recorded, by name: whom each is for, the ticks each gives directly (none: it gives members). */
const BOARD_TICKS: RecordedTicks = {
	version: 1,
	ticks: [
		{ name: "bash", for: "agents", atLeast: ADMIN_REACH, gives: [] },
		{ name: "draw", for: "all", atLeast: ADMIN_REACH, gives: [] },
		{ name: "look", for: "people", atLeast: ADMIN_REACH, gives: [] },
		{ name: "moderate", for: "all", atLeast: ADMIN_REACH, gives: [] },
		{ name: "read", for: "all", atLeast: ADMIN_REACH, gives: [] },
		{ name: "write", for: "all", atLeast: ADMIN_REACH, gives: ["read"] },
	],
	guests: ["read"],
	override: false,
	history: [],
};

describe("a kind's ticks recorded at registration", () => {
	it("records each thing kind's ticks, guests and stacking in one commit; registered again unchanged, none", async (t) => {
		const p = await probe(t);
		const commits: (readonly KindFormRow[])[] = [];
		const forms = new FormRecorder(
			p.caches.forms,
			() => undefined,
			(rows, ctx) => {
				commits.push(rows);
				return p.self.tx(async (tx) => {
					for (const row of rows) tx.put(p.tables.kindForms, row);
				}, ctx);
			},
		);
		const kinds = registered(Board, Chained, Defaults);
		forms.record(kinds, kinds.keys(), context);
		assert.equal(commits.length, 1);
		assert.deepEqual(
			commits[0]!.map(({ kind }) => kind),
			[Board.name, Chained.name, Defaults.name],
		);
		await eventually(
			() => Promise.resolve(p.caches.forms.get({ kind: Defaults.name })?.ticks),
			(ticks) => ticks !== undefined,
		);
		assert.deepEqual(p.caches.forms.get({ kind: Board.name })?.ticks, BOARD_TICKS);
		// A tick giving a tick names it; whether the kind overrides kept.
		assert.deepEqual(p.caches.forms.get({ kind: Chained.name })?.ticks?.ticks, [
			{ name: "moderate", for: "all", atLeast: ADMIN_REACH, gives: ["publish"] },
			{ name: "publish", for: "all", atLeast: ADMIN_REACH, gives: [] },
		]);
		assert.equal(p.caches.forms.get({ kind: Defaults.name })?.ticks?.override, true);
		// No summary form followed: version 0.
		assert.equal(p.caches.forms.get({ kind: Board.name })?.summary, undefined);
		// Registered again, the same declarations (built anew): nothing differs, no commit.
		forms.record(registered({ name: Board.name, info: { ...Board.info } }), [Board.name], context);
		assert.equal(commits.length, 1);
		// A kind gone keeps its row: nothing to record.
		forms.record(new Map(), [Board.name], context);
		assert.equal(commits.length, 1);
	});
});

describe("a kind's tick history recorded", () => {
	const label = (key: string) => ({ namespace: "test", key, params: [] });

	it("records a kind again whose history changed at the same version (a new base): its older rows no longer mapped", async (t) => {
		const p = await probe(t);
		const commits: (readonly KindFormRow[])[] = [];
		const forms = new FormRecorder(
			p.caches.forms,
			() => undefined,
			(rows, ctx) => {
				commits.push(rows);
				return p.self.tx(async (tx) => {
					for (const row of rows) tx.put(p.tables.kindForms, row);
				}, ctx);
			},
		);
		const methods = { doIt: method() };
		const evolved = testNames
			.thing("based", {
				version: 1,
				makers: "anyone",
				methods,
				ticks: { draw: { label: label("draw"), gives: ["doIt"] } },
			})
			.evolve((e) => e.renameTick("draw", "paint"));
		const based = testNames.thing("based", {
			version: 2,
			makers: "anyone",
			methods,
			ticks: { paint: { label: label("paint"), gives: ["doIt"] } },
		});
		forms.record(registered({ name: evolved.name, info: evolved.info }), [evolved.name], context);
		await eventually(
			() => Promise.resolve(p.caches.forms.get({ kind: evolved.name })?.ticks),
			(ticks) => ticks !== undefined,
		);
		forms.record(registered({ name: based.name, info: based.info }), [based.name], context);
		assert.deepEqual(
			commits.map((rows) => rows[0]!.ticks?.history.map(({ version }) => version)),
			[[1], []],
		);
	});
});

describe("a kind no plugin registers, read from its recorded ticks", () => {
	const GONE = "test.gone";
	const KEPT: RecordedTicks = {
		version: 3,
		ticks: [
			{ name: "use", for: "all", atLeast: ADMIN_REACH, gives: [] },
			{ name: "run", for: "agents", atLeast: ADMIN_REACH, gives: [] },
			{ name: "moderate", for: "people", atLeast: ADMIN_REACH, gives: ["publish"] },
			{ name: "publish", for: "all", atLeast: ADMIN_REACH, gives: ["use"] },
		],
		guests: ["use"],
		override: true,
		// Version 1's `work` became `use` and `run`; version 2's names were today's but for `broadcast`, now `publish`.
		history: [
			{ version: 1, ticks: [{ name: "work", now: ["use", "run"] }] },
			{
				version: 2,
				ticks: [
					{ name: "use", now: ["use"] },
					{ name: "broadcast", now: ["publish"] },
				],
			},
		],
	};

	it("answers whom each tick is for, the people's ticks sorted, the ticks each gives through another, its guests and stacking, at version 0 implementing nothing", () => {
		const kinds = lookupOf(new Map(), new Map())((kind) => (kind === GONE ? KEPT : undefined));
		assert.equal(kinds.tickFor(ids.kind(GONE), "run"), "agents");
		assert.equal(kinds.tickFor(ids.kind(GONE), "moderate"), "people");
		assert.equal(kinds.tickFor(ids.kind(GONE), "other"), undefined);
		assert.deepEqual(kinds.ticksOf(ids.kind(GONE)), ["use", "run", "moderate", "publish"]);
		assert.deepEqual(kinds.peopleTicksOf(ids.kind(GONE)), ["moderate", "publish", "use"]);
		assert.deepEqual([...kinds.givenBy(ids.kind(GONE), "moderate")].sort(), ["publish", "use"]);
		assert.deepEqual([...kinds.givenBy(ids.kind(GONE), "run")], []);
		assert.deepEqual(kinds.guestsOf(ids.kind(GONE)), ["use"]);
		assert.equal(kinds.overrides(ids.kind(GONE)), true);
		assert.equal(kinds.versionOf(ids.kind(GONE)), 0);
		assert.equal(kinds.info(ids.kind(GONE)), undefined);
		assert.equal(kinds.interfaceOf(ids.kind(GONE)), "");
	});

	it("reads a row of any recorded version in today's names, one of a version not recorded not at all", () => {
		const kinds = lookupOf(new Map(), new Map())((kind) => (kind === GONE ? KEPT : undefined));
		assert.equal(kinds.readingOf(ids.kind(GONE), 3), "current");
		const at = (version: number) => {
			const reading = kinds.readingOf(ids.kind(GONE), version);
			return reading === "current" || reading === undefined ? reading : Object.fromEntries(reading);
		};
		assert.deepEqual(at(1), { work: ["use", "run"] });
		assert.deepEqual(at(2), { use: ["use"], broadcast: ["publish"] });
		assert.equal(kinds.readingOf(ids.kind(GONE), 4), undefined);
		// A kind never recorded: its rows read as written, counting for nobody (it declares no tick).
		assert.equal(kinds.readingOf(ids.kind("test.never"), 5), "current");
	});

	it("records a registered kind's tick history: each older version's ticks with what they became", () => {
		const v3 = Board.evolve((e) => e.renameTick("draw", "paint")).evolve((e) => e.renameTick("look", "peek"));
		const history = recordedTicksOf(v3.info).history;
		assert.deepEqual(
			history.map(({ version, ticks }) => [version, ticks.find(({ name }) => name === "draw" || name === "look")]),
			[
				[1, { name: "draw", now: ["paint"] }],
				[2, { name: "look", now: ["peek"] }],
			],
		);
	});

	it("counts a kind never recorded for nobody: no ticks, no guests", () => {
		const kinds = lookupOf(new Map(), new Map())(() => undefined);
		assert.equal(kinds.tickFor(ids.kind(GONE), "use"), undefined);
		assert.deepEqual(kinds.ticksOf(ids.kind(GONE)), []);
		assert.deepEqual(kinds.peopleTicksOf(ids.kind(GONE)), []);
		assert.deepEqual(kinds.guestsOf(ids.kind(GONE)), []);
		assert.equal(kinds.overrides(ids.kind(GONE)), false);
	});

	it("reads a record once (the same lists every time) and lets the reading go with the record", async () => {
		let record: RecordedTicks | undefined = { ...KEPT, ticks: [...KEPT.ticks] };
		const kinds = lookupOf(new Map(), new Map())((kind) => (kind === GONE ? record : undefined));
		const reading = new WeakRef(kinds.ticksOf(ids.kind(GONE)));
		assert.equal(kinds.ticksOf(ids.kind(GONE)), reading.deref());
		const history = new WeakRef(kinds.readingOf(ids.kind(GONE), 1) as object);
		assert.equal(kinds.readingOf(ids.kind(GONE), 1), history.deref());
		record = undefined;
		assert.ok(await collected([reading, history]));
	});

	it("records a kind's ticks once per registration's data and lets them go with it", async () => {
		let info: KindInfo | undefined = { ...Board.info };
		const ticks = new WeakRef(recordedTicksOf(info));
		assert.equal(recordedTicksOf(info), ticks.deref());
		assert.deepEqual(ticks.deref(), BOARD_TICKS);
		info = undefined;
		assert.ok(await collected([ticks]));
	});
});
