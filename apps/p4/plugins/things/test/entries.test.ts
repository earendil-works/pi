// Stored ticks read at the kind's version now (`entries.ts`, target §23, decisions 82, 91, 177): a tick row is read
// through `tickMapping(Kind.contract, row.version)`: a renamed tick under its new name, a split one as each target, a
// removed one counts for nothing (reported once), a name its version never had is kept on disk and ignored, the disk
// unchanged by the read; a row at a version the history lacks (the plugin went back) fails closed: a given one counts
// for nothing, a withheld one withholds every tick of the kind from its party there, each reported once (main's test,
// carried). A Make tick is no tick of a contract: its row reads as written at any version. An uninstalled kind's rows
// read through the tick history its record keeps: a given and a withheld row of an older version as before the kind
// went, one of a version the record lacks failing closed. The `Workspace` contract's version 1 rows read through its
// history (version 2 added `putGuestsBack`).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PersonId,
	plugin,
	type Reference,
	type ThingOrWorkspaceId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import { callerKeyOf, type Party, type Source } from "../contract.ts";
import { lookupOf } from "../lookup.ts";
import { makeTick } from "../makes.ts";
import { type KindsLookup, ownerAnswer } from "../rules.ts";
import { NO_PARENT } from "../tables.ts";
import { BOARD, BOARD_PLUGIN, Board, boardFacetOf } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };
/** Another source: Everyone's row beside the test's own (a source's `setTicks` replaces all its rows). */
const KIND: Source = { kind: "plugin", plugin: ids.plugin("test-defaults") };
const label = (key: string) => ({ namespace: "test", key, params: [] });

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A person put into Pi, as a party. */
async function personIn(name: string): Promise<{ person: PersonId; party: Party }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.putParty({ workspace: pi, party, source: BY }, context);
	return { person: id, party };
}

/** Writes `party`'s rows of `ticks` on `thing` in Pi (`gives` left out: the rows removed). */
const writeRows = (
	s: Reference<typeof ThingsStore>,
	at: WorkspaceId,
	thing: ThingOrWorkspaceId,
	party: Party,
	ticks: string[],
	gives?: boolean,
) =>
	s.setTicks(
		{
			source: BY,
			ticks: ticks.map((tick) => ({
				workspace: at,
				thing,
				party,
				tick,
				...(gives === undefined ? {} : { gives }),
			})),
		},
		context,
	);

/** How many lines reported a grant that counts for nothing. */
function refusals(t: TestContext) {
	const reported = t.mock.method(console, "error", () => {});
	return () => reported.mock.calls.filter((call) => String(call.arguments[0]).includes("counts for nothing")).length;
}

/** Ada's answer's ticks for `thing` once the kind's version is `version`. */
async function ticksAt(
	gives: Reference<typeof Gives>,
	thing: ThingOrWorkspaceId,
	version: number,
): Promise<string[] | undefined> {
	await until(gives.answers, (answers) => answers[thing]?.version === version, within(`version ${version}`, context));
	return gives.answers.value[thing]?.ticks;
}

describe("reading stored ticks", () => {
	it("reads a renamed tick under its new name and a split one as each target, the disk unchanged", async () => {
		const ada = await personIn("Ada");
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await writeRows(store, pi, thing, ada.party, ["draw", "write"], true);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		const before = w.rows("ticks");
		const renamed = Board.evolve((e) => e.renameTick("draw", "paint"));
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(renamed));
		assert.deepEqual(await ticksAt(gives, thing, 2), ["paint", "read", "write"]);
		const split = renamed.evolve((e) =>
			e.splitTick("write", {
				edit: { label: label("edit"), gives: ["doWrite"] },
				comment: { label: label("comment") },
			}),
		);
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(split));
		assert.deepEqual(await ticksAt(gives, thing, 3), ["comment", "edit", "paint", "read"]);
		assert.deepEqual(w.rows("ticks"), before);
		gives.release();
	});

	it("a removed tick counts for nothing, reported once; a name its version never had is kept and ignored", async (t) => {
		const ada = await personIn("Ada");
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await writeRows(store, pi, thing, ada.party, ["look", "write"], true);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		const refused = refusals(t);
		const removed = Board.evolve((e) => e.removeMethod("doLook").removeTick("look"));
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(removed));
		assert.deepEqual(await ticksAt(gives, thing, 2), ["read", "write"]);
		assert.equal(refused(), 1);
		// Read again (a write touches Pi): the row is reported no more.
		await store.putParty(
			{ workspace: pi, party: { kind: "agent", session: ids.session("s1") }, source: BY },
			context,
		);
		assert.equal(refused(), 1);
		assert.ok(w.rows("ticks").some((row) => row.tick === "look"));
		gives.release();
	});

	it("reads a workspace's tick rows written at Workspace's version 1 as before, given and withheld", async (t) => {
		const ada = await personIn("Ada");
		const bo = await personIn("Bo");
		await writeRows(store, pi, pi, ada.party, ["link", "managePeople"], true);
		// Everyone here links in Pi; Bo's ✕ takes it from him.
		await store.setTicks(
			{
				source: KIND,
				ticks: [{ workspace: pi, thing: pi, party: { kind: "everyone" }, tick: "link", gives: true }],
			},
			context,
		);
		await writeRows(store, pi, pi, bo.party, ["link"], false);
		// A copy of the store whose workspace rows are at version 1, as a store written before `putGuestsBack` has them.
		const copy = join(await mkdtemp(join(tmpdir(), "p4-workspace-v1-")), "store.sqlite");
		t.after(() => rm(dirname(copy), { recursive: true, force: true }));
		const db = new DatabaseSync(w.path, { readOnly: true });
		db.exec(`VACUUM INTO '${copy}'`);
		db.close();
		const old = new DatabaseSync(copy);
		const moved = old
			.prepare(
				`UPDATE "@earendil-works/p4-things.store:@earendil-works/p4-things.ticks" SET version = 1 WHERE thing = ?`,
			)
			.run(pi);
		old.close();
		assert.ok(Number(moved.changes) >= 4, "the rows are at version 1");
		const refused = refusals(t);
		const later = await world(context, [], { at: copy });
		t.after(() => later.stop(context));
		const answer = async (id: string) =>
			(
				await later.host.get(
					Gives,
					{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ids.person(id) }) },
					context,
				)
			).answers.value[pi]!.ticks;
		assert.deepEqual(
			(await answer(ada.person)).filter((tick) => tick !== "present"),
			["link", "managePeople"],
			"version 1's rows read through the history",
		);
		assert.ok(!(await answer(bo.person)).includes("link"), "a withholding at version 1 still withholds");
		assert.equal(refused(), 0);
	});

	it("reads a Make tick's row as written at any version, where a workspace tick's at that version fails closed", async (t) => {
		const ada = await personIn("Ada");
		await writeRows(store, pi, pi, ada.party, [makeTick(Board), "link"], true);
		// A copy of the store whose rows of Ada at Pi itself are at a version the workspace family's history lacks.
		const copy = join(await mkdtemp(join(tmpdir(), "p4-make-rows-")), "store.sqlite");
		t.after(() => rm(dirname(copy), { recursive: true, force: true }));
		const db = new DatabaseSync(w.path, { readOnly: true });
		db.exec(`VACUUM INTO '${copy}'`);
		db.close();
		const old = new DatabaseSync(copy);
		old.prepare(
			`UPDATE "@earendil-works/p4-things.store:@earendil-works/p4-things.ticks" SET version = 7 WHERE thing = ? AND party = ?`,
		).run(pi, JSON.stringify(ada.party));
		old.close();
		const refused = refusals(t);
		const later = await world(context, [], { at: copy });
		t.after(() => later.stop(context));
		const gives = await later.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		const own = gives.answers.value[pi]!;
		assert.deepEqual(own.makes, [Board.name]);
		assert.ok(!own.ticks.includes("link"));
		assert.equal(refused(), 1);
		gives.release();
	});

	it("a row at a version the history lacks (the plugin went back): a given one gives nothing, a withheld one withholds every tick (decision 177)", async (t) => {
		const ada = await personIn("Ada");
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await writeRows(store, pi, thing, { kind: "everyone" }, ["draw"], true);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		// At version 2 (a changed label only): Draw withheld from Ada, Write given to her.
		const v2 = Board.evolve((e) => e.changeTick("draw", { label: label("sketch") }));
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(v2));
		await ticksAt(gives, thing, 2);
		await writeRows(store, pi, thing, ada.party, ["draw"], false);
		await writeRows(store, pi, thing, ada.party, ["write"], true);
		await until(
			gives.answers,
			(answers) => answers[thing]?.ticks.join() === "read,write",
			within("withheld", context),
		);
		// Back at version 1: her rows (version 2) cannot be read. The giving one gives nothing; the withheld one
		// withholds every tick of the kind from her (fail closed), so everyone's Read and Draw do not reach her.
		const refused = refusals(t);
		await w.reload(BOARD_PLUGIN, context, BOARD.facet);
		await until(gives.answers, (answers) => answers[thing] === undefined, within("version 1, nothing", context));
		assert.equal(refused(), 2);
		// Everyone else still gets everyone's ticks.
		const ben = await personIn("Ben");
		const bens = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ben.person }) },
			context,
		);
		assert.deepEqual(bens.answers.value[thing]?.ticks, ["draw", "read"]);
		bens.release();
		gives.release();
	});
});

describe("an uninstalled kind's rows at its older versions", () => {
	// Astra, round 7, item 5 (Opus S2): the record kept only the last version's ticks, so a row of an older version read
	// as written: a given Draw no longer gave Paint, a withheld one no longer withheld it.
	it("reads them through the tick history its record keeps: a given and a withheld row across a rename, as before it went", async () => {
		const [ann, ada] = [await personIn("Ann"), await personIn("Ada")];
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await writeRows(store, pi, thing, ann.party, ["draw"], true);
		await writeRows(store, pi, thing, { kind: "everyone" }, ["draw"], true);
		await writeRows(store, pi, thing, ada.party, ["draw"], false);
		const anns = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ann.person }) },
			context,
		);
		const adas = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(Board.evolve((e) => e.renameTick("draw", "paint"))));
		const before = [await ticksAt(anns, thing, 2), await ticksAt(adas, thing, 2)];
		assert.deepEqual(before, [["paint", "read"], ["read"]]);
		// A commit queued after the registration's record of version 2: the record is in when it answers.
		await store.createPerson({ name: "Barrier", madeBy: BY }, context);
		const recorded = JSON.parse(w.rows("kind-forms").find((row) => row.kind === Board.name)!.ticks as string);
		assert.deepEqual(
			[recorded.version, recorded.history.map(({ version }: { version: number }) => version)],
			[2, [1]],
		);
		await w.reload(
			BOARD_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		assert.deepEqual([await ticksAt(anns, thing, 0), await ticksAt(adas, thing, 0)], before);
		anns.release();
		adas.release();
	});

	it("fails closed for a row at a version its record lacks: a given one gives nothing, a withheld one withholds every tick", async (t) => {
		const [ann, ada] = [await personIn("Ann"), await personIn("Ada")];
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await writeRows(store, pi, thing, ann.party, ["write"], true);
		await writeRows(store, pi, thing, ada.party, ["draw"], false);
		// A copy of the store whose rows of Ann and Ada are at a version no registration recorded, opened without the
		// kind.
		const copy = join(await mkdtemp(join(tmpdir(), "p4-unrecorded-")), "store.sqlite");
		t.after(() => rm(dirname(copy), { recursive: true, force: true }));
		const db = new DatabaseSync(w.path, { readOnly: true });
		db.exec(`VACUUM INTO '${copy}'`);
		db.close();
		const old = new DatabaseSync(copy);
		old.prepare(
			`UPDATE "@earendil-works/p4-things.store:@earendil-works/p4-things.ticks" SET version = 7 WHERE thing = ? AND party IN (?, ?)`,
		).run(thing, JSON.stringify(ann.party), JSON.stringify(ada.party));
		old.close();
		const refused = refusals(t);
		const later = await world(context, [], { at: copy, without: [BOARD_PLUGIN] });
		t.after(() => later.stop(context));
		const answer = async (id: string) => {
			const gives = await later.host.get(
				Gives,
				{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ids.person(id) }) },
				context,
			);
			const ticks = gives.answers.value[thing]?.ticks;
			gives.release();
			return ticks;
		};
		// Ann's Write counts for nothing (Everyone's Read stands); Ada's withheld Draw withholds every tick.
		assert.deepEqual([await answer(ann.person), await answer(ada.person)], [["read"], undefined]);
		assert.equal(refused(), 2);
	});
});

describe("the kinds as the rules read them (`lookupOf`, Astra's should)", () => {
	it("lists a kind's ticks once per generation: an owner's answer of a wide kind reads no tick's audience again", () => {
		const names = Array.from({ length: 24 }, (_, i) => `tick${String(i).padStart(2, "0")}`);
		const Wide = testNames.thing("wide", {
			version: 1,
			ticks: {
				...Object.fromEntries(names.map((name) => [name, { label: label(name) }])),
				bash: { label: label("bash"), for: "agents" },
			},
		});
		const kinds = lookupOf(new Map([[Wide.name, { plugin: "test", value: Wide.info }]]), new Map())(() => undefined);
		// Listed once: the same list every time, the agents' tick not in it.
		assert.equal(kinds.peopleTicksOf(Wide.name), kinds.peopleTicksOf(Wide.name));
		assert.deepEqual(kinds.peopleTicksOf(Wide.name), names);
		let asked = 0;
		const counting: KindsLookup = {
			...kinds,
			tickFor: (kind, tick) => {
				asked++;
				return kinds.tickFor(kind, tick);
			},
		};
		assert.deepEqual(ownerAnswer(Wide.name, counting, 0, { name: "Wide" }, undefined)?.ticks, names);
		assert.equal(asked, 0, "an owner's answer asks no tick's audience");
		assert.equal(kinds.tickFor(Wide.name, "bash"), "agents");
		// A name no tick has, a prototype's key among them, is no tick.
		assert.equal(kinds.tickFor(Wide.name, "toString"), undefined);
	});
});
