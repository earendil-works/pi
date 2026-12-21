// Each kind as the store last registered it (`kind-forms.ts`): a thing kind's ticks recorded with whom each is for, its
// reach (the lowest rung per party kind, plugin roles) and the ticks it gives, written by one commit only where the row
// differs; a kind no plugin registers now read from them (`lookup.ts`), what it asks at a place too, its rung table
// made once per record and let go with it; a kind never recorded counts for nobody.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindInfo,
	type KindName,
	type TableItem,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { FormRecorder, type KindFormRow, recordedTicksOf } from "../../src/things/kind-forms.ts";
import { lookupOf } from "../../src/things/lookup.ts";
import { NO_LOCKS } from "../../src/things/policy-locks.ts";
import { ticksAt } from "../../src/things/rung-table.ts";
import type { PartyReach, Reach } from "../../src/things/rungs.ts";
import type { RecordedTicks } from "../../src/things/tables.ts";
import { collected, eventually } from "../until.ts";
import { BOARD_PATH, Board, Chained, Defaults } from "./kinds.ts";
import { probe } from "./world-probe.ts";

/** The registry's value with kinds `infos` (by name). */
const registered = (...kinds: readonly { readonly name: KindName; readonly info: KindInfo }[]) =>
	new Map<KindName, TableItem<KindInfo>>(kinds.map(({ name, info }) => [name, { plugin: BOARD_PATH, value: info }]));

/** A reach at `rung` for people and agents alike. */
const at = (rung: PartyReach["rung"]): Reach => ({ people: { rung, roles: [] }, agents: { rung, roles: [] } });

/** The board's ticks as recorded, by name: whom each is for, its reach, the ticks each gives (none: it gives members). */
const BOARD_TICKS: RecordedTicks = {
	version: 1,
	ticks: [
		{ name: "bash", for: "agents", atLeast: at("participant"), here: false, gives: [] },
		{ name: "draw", for: "all", atLeast: at("editor"), here: false, gives: [] },
		{ name: "look", for: "people", atLeast: at("viewer"), here: false, gives: [] },
		{ name: "moderate", for: "all", atLeast: at("admin"), here: false, gives: [] },
		{ name: "read", for: "all", atLeast: at("viewer"), here: false, gives: [] },
		{ name: "write", for: "all", atLeast: at("participant"), here: false, gives: ["read"] },
	],
	override: false,
	placeAtLeast: null,
};

describe("a kind's ticks recorded at registration", () => {
	it("records each thing kind's ticks, reach and stacking in one commit; registered again unchanged, none", async (t) => {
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
			{ name: "moderate", for: "all", atLeast: at("admin"), here: false, gives: ["publish"] },
			{ name: "publish", for: "all", atLeast: at("editor"), here: false, gives: [] },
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
		// Registered asking a rung at a place now: recorded again, with it.
		const asking = { ...Board.info, placeAtLeast: { people: "admin", agents: "admin" } } as const;
		forms.record(registered({ name: Board.name, info: asking }), [Board.name], context);
		assert.equal(commits.length, 2);
		assert.deepEqual(commits[1]![0]!.ticks?.placeAtLeast, { people: "admin", agents: "admin" });
	});
});

describe("a kind no plugin registers, read from its recorded ticks", () => {
	const GONE = "test.gone";
	const KEPT: RecordedTicks = {
		version: 3,
		ticks: [
			{ name: "use", for: "all", atLeast: at("viewer"), here: false, gives: [] },
			{ name: "run", for: "agents", atLeast: at("participant"), here: false, gives: [] },
			{ name: "moderate", for: "people", atLeast: at("admin"), here: false, gives: ["publish"] },
			{ name: "publish", for: "all", atLeast: at("editor"), here: false, gives: ["use"] },
		],
		override: true,
		placeAtLeast: null,
	};

	it("answers its rung table as last registered, its stacking, at version 0 implementing nothing", () => {
		const kinds = lookupOf(new Map(), new Map(), NO_LOCKS)((kind) => (kind === GONE ? KEPT : undefined));
		const table = kinds.tableOf(ids.kind(GONE));
		assert.deepEqual([...ticksAt(table, "viewer", "people")].sort(), ["use"]);
		assert.deepEqual([...ticksAt(table, "participant", "agents")].sort(), ["run", "use"]);
		assert.deepEqual([...ticksAt(table, "editor", "people")].sort(), ["publish", "use"]);
		assert.deepEqual([...ticksAt(table, "admin", "people")].sort(), ["moderate", "publish", "use"]);
		assert.deepEqual([...ticksAt(table, "admin", "agents")].sort(), ["publish", "run", "use"]);
		assert.equal(kinds.overrides(ids.kind(GONE)), true);
		assert.equal(kinds.versionOf(ids.kind(GONE)), 0);
		assert.equal(kinds.info(ids.kind(GONE)), undefined);
		assert.equal(kinds.interfaceOf(ids.kind(GONE)), "");
	});

	it("answers the rung it asks at a place as last registered: an Editor still refused while its plugin is off", () => {
		const guarded = { ...KEPT, placeAtLeast: { people: "admin", agents: "admin" } } as const;
		const kinds = lookupOf(new Map(), new Map(), NO_LOCKS)((kind) => (kind === GONE ? guarded : undefined));
		assert.deepEqual(
			kinds.placeAtLeast(ids.kind(GONE)),
			{ people: "admin", agents: "admin" },
			"a recorded kind's rung at a place",
		);
		assert.equal(
			lookupOf(new Map(), new Map(), NO_LOCKS)(() => undefined).placeAtLeast(ids.kind(GONE)),
			undefined,
			"never recorded: none",
		);
	});

	it("counts a kind never recorded for nobody: no tick at any rung, no stacking", () => {
		const kinds = lookupOf(new Map(), new Map(), NO_LOCKS)(() => undefined);
		assert.deepEqual([...ticksAt(kinds.tableOf(ids.kind(GONE)), "admin", "people")], []);
		assert.equal(kinds.overrides(ids.kind(GONE)), false);
	});

	it("reads a record once (the same table every time) and lets the table go with the record", async () => {
		let record: RecordedTicks | undefined = { ...KEPT, ticks: [...KEPT.ticks] };
		const kinds = lookupOf(new Map(), new Map(), NO_LOCKS)((kind) => (kind === GONE ? record : undefined));
		const table = new WeakRef(kinds.tableOf(ids.kind(GONE)));
		assert.equal(kinds.tableOf(ids.kind(GONE)), table.deref());
		record = undefined;
		assert.ok(await collected([table]));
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
