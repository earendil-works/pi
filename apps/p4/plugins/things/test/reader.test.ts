// Stored ticks read at the kind's version now (`reader.ts`, target §23, decisions 82, 91, 177): a tick row is read
// through `tickMapping(Kind.contract, row.version)`: a renamed tick under its new name, a split one as each target, a
// removed one counts for nothing (reported once), a name its version never had is kept on disk and ignored, the disk
// unchanged by the read; a row at a version the history lacks (the plugin went back) fails closed: a given one counts
// for nothing, a withheld one withholds every tick of the kind from its party there, each reported once (main's test,
// carried). A Make tick is no tick of a contract: its row reads as written at any version.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, defineThing, type Reference, until } from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { makeTick } from "../makes.ts";
import { lookupOf } from "../reader.ts";
import { type KindsLookup, ownerAnswer } from "../rules.ts";
import { BOARD, BOARD_PLUGIN, Board, boardFacetOf } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const label = (key: string) => ({ namespace: "test", key, params: [] });

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A person put into Pi, as a party. */
async function personIn(name: string): Promise<{ id: string; party: Party }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.putParty({ workspace: pi, party, source: BY }, context);
	return { id, party };
}

/** Writes `party`'s rows of `ticks` on `thing` in Pi (`gives` left out: the rows removed). */
const writeRows = (
	s: Reference<typeof ThingsStore>,
	at: string,
	thing: string,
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
async function ticksAt(gives: Reference<typeof Gives>, thing: string, version: number): Promise<string[] | undefined> {
	await until(gives.answers, (answers) => answers[thing]?.version === version, within(`version ${version}`, context));
	return gives.answers.value[thing]?.ticks;
}

describe("reading stored ticks", () => {
	it("reads a renamed tick under its new name and a split one as each target, the disk unchanged", async () => {
		const ada = await personIn("Ada");
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await writeRows(store, pi, thing, ada.party, ["draw", "write"], true);
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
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
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		const refused = refusals(t);
		const removed = Board.evolve((e) => e.removeMethod("doLook").removeTick("look"));
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(removed));
		assert.deepEqual(await ticksAt(gives, thing, 2), ["read", "write"]);
		assert.equal(refused(), 1);
		// Read again (a write touches Pi): the row is reported no more.
		await store.putParty({ workspace: pi, party: { kind: "agent", session: "s1" }, source: BY }, context);
		assert.equal(refused(), 1);
		assert.ok(w.rows("ticks").some((row) => row.tick === "look"));
		gives.release();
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
		old.prepare(`UPDATE "things.store:things.ticks" SET version = 7 WHERE thing = ? AND party = ?`).run(
			pi,
			JSON.stringify(ada.party),
		);
		old.close();
		const refused = refusals(t);
		const later = await world(context, [], { at: copy });
		t.after(() => later.stop(context));
		const gives = await later.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		const own = gives.answers.value[pi]!;
		assert.deepEqual(own.makes, [{ kind: Board.name, familyMembers: "all" }]);
		assert.ok(!own.ticks.includes("link"));
		assert.equal(refused(), 1);
		gives.release();
	});

	it("a row at a version the history lacks (the plugin went back): a given one gives nothing, a withheld one withholds every tick (decision 177)", async (t) => {
		const ada = await personIn("Ada");
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await writeRows(store, pi, thing, { kind: "everyone" }, ["draw"], true);
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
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
		const bens = await w.host.get(Gives, { workspace: pi, caller: `person:${ben.id}` }, context);
		assert.deepEqual(bens.answers.value[thing]?.ticks, ["draw", "read"]);
		bens.release();
		gives.release();
	});
});

describe("the kinds as the rules read them (`lookupOf`, Astra's should)", () => {
	it("lists a kind's ticks once per generation: an owner's answer of a wide kind reads no tick's audience again", () => {
		const names = Array.from({ length: 24 }, (_, i) => `tick${String(i).padStart(2, "0")}`);
		const Wide = defineThing("test.wide", {
			version: 1,
			ticks: {
				...Object.fromEntries(names.map((name) => [name, { label: label(name) }])),
				bash: { label: label("bash"), for: "agents" },
			},
		});
		const kinds = lookupOf(new Map([[Wide.name, { plugin: "test", value: Wide.info }]]));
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
		assert.deepEqual(
			ownerAnswer(Wide.name, counting, 0, {
				name: "Wide",
				familyMember: Wide.name,
				memberVersion: 1,
				memberFingerprint: "f",
			})?.ticks,
			names,
		);
		assert.equal(asked, 0, "an owner's answer asks no tick's audience");
		assert.equal(kinds.tickFor(Wide.name, "bash"), "agents");
		// A name no tick has, a prototype's key among them, is no tick.
		assert.equal(kinds.tickFor(Wide.name, "toString"), undefined);
	});
});
