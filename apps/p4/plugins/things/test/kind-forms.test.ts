// Each kind as the store last registered it (`kind-forms.ts`): a thing kind's ticks recorded with whom each is for and
// the ticks it gives, written by one commit only where the row differs; a kind no plugin registers now read from them
// (`lookup.ts`), its readings made once per record and let go with it; a kind never recorded counts for nobody.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type TableItem } from "@earendil-works/p4/v1";
import { collected, eventually } from "../../../test/until.ts";
import type { KindInfo } from "../kind.ts";
import { FormRecorder, type KindFormRow, recordedTicksOf } from "../kind-forms.ts";
import { lookupOf } from "../lookup.ts";
import type { RecordedTicks } from "../tables.ts";
import { BOARD_PLUGIN, Board, Chained, Defaults } from "./kinds.ts";
import { probe } from "./world-probe.ts";

/** The registry's value with kinds `infos` (by name). */
const registered = (...kinds: readonly { readonly name: string; readonly info: KindInfo }[]) =>
	new Map<string, TableItem<KindInfo>>(kinds.map(({ name, info }) => [name, { plugin: BOARD_PLUGIN, value: info }]));

/** The board's ticks as recorded, by name: whom each is for, the ticks each gives directly (none: it gives members). */
const BOARD_TICKS: RecordedTicks = {
	ticks: [
		{ name: "bash", for: "agents", gives: [] },
		{ name: "draw", for: "all", gives: [] },
		{ name: "look", for: "people", gives: [] },
		{ name: "moderate", for: "all", gives: [] },
		{ name: "read", for: "all", gives: [] },
		{ name: "write", for: "all", gives: [] },
	],
	guests: ["read"],
	stacking: "all",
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
		// A tick giving a tick names it; the kind's stacking kept.
		assert.deepEqual(p.caches.forms.get({ kind: Chained.name })?.ticks?.ticks, [
			{ name: "moderate", for: "all", gives: ["publish"] },
			{ name: "publish", for: "all", gives: [] },
		]);
		assert.equal(p.caches.forms.get({ kind: Defaults.name })?.ticks?.stacking, "nearest");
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

describe("a kind no plugin registers, read from its recorded ticks", () => {
	const GONE = "test.gone";
	const KEPT: RecordedTicks = {
		ticks: [
			{ name: "use", for: "all", gives: [] },
			{ name: "run", for: "agents", gives: [] },
			{ name: "moderate", for: "people", gives: ["publish"] },
			{ name: "publish", for: "all", gives: ["use"] },
		],
		guests: ["use"],
		stacking: "nearest",
	};

	it("answers whom each tick is for, the people's ticks sorted, the ticks each gives through another, its guests and stacking, at version 0 implementing nothing", () => {
		const kinds = lookupOf(new Map(), new Map())((kind) => (kind === GONE ? KEPT : undefined));
		assert.equal(kinds.tickFor(GONE, "run"), "agents");
		assert.equal(kinds.tickFor(GONE, "moderate"), "people");
		assert.equal(kinds.tickFor(GONE, "other"), undefined);
		assert.deepEqual(kinds.ticksOf(GONE), ["use", "run", "moderate", "publish"]);
		assert.deepEqual(kinds.peopleTicksOf(GONE), ["moderate", "publish", "use"]);
		assert.deepEqual([...kinds.givenBy(GONE, "moderate")].sort(), ["publish", "use"]);
		assert.deepEqual([...kinds.givenBy(GONE, "run")], []);
		assert.deepEqual(kinds.guestsOf(GONE), ["use"]);
		assert.equal(kinds.stackingOf(GONE), "nearest");
		assert.equal(kinds.versionOf(GONE), 0);
		assert.equal(kinds.info(GONE), undefined);
		assert.equal(kinds.interfaceOf(GONE), "");
	});

	it("counts a kind never recorded for nobody: no ticks, no guests", () => {
		const kinds = lookupOf(new Map(), new Map())(() => undefined);
		assert.equal(kinds.tickFor(GONE, "use"), undefined);
		assert.deepEqual(kinds.ticksOf(GONE), []);
		assert.deepEqual(kinds.peopleTicksOf(GONE), []);
		assert.deepEqual(kinds.guestsOf(GONE), []);
		assert.equal(kinds.stackingOf(GONE), "all");
	});

	it("reads a record once (the same lists every time) and lets the reading go with the record", async () => {
		let record: RecordedTicks | undefined = { ...KEPT, ticks: [...KEPT.ticks] };
		const kinds = lookupOf(new Map(), new Map())((kind) => (kind === GONE ? record : undefined));
		const reading = new WeakRef(kinds.ticksOf(GONE));
		assert.equal(kinds.ticksOf(GONE), reading.deref());
		record = undefined;
		assert.ok(await collected([reading]));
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
