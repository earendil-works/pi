// A workspace kind's requirements (`requires.ts`, target §8): checked in the make's commit for every caller; an `answer`
// requirement lost while `making` awaited refuses the make (`forbidden`, `requirementLost`) and runs the parts'
// `deleted` (the fixed thing's too), with and without `tick`; with `tick`, an answer without it refuses too;
// `"agents"` asks for the Agents party's answer: given, withheld where the thing is linked, and vetoed below on the
// Agents row.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type Reference, until } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { ThingsStore, WorkspaceKinds } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import type { Requirement } from "../requires.ts";
import { Board, FIXED, FIXED_FACET, Fixture, resetFixed, Seeded, TestRoom } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;
let team: string;
let ada: { readonly source: Source; readonly party: Party; readonly person: string };

beforeEach(async () => {
	w = await world(context, [FIXED_FACET]);
	store = await w.host.get(ThingsStore, {}, context);
	await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestRoom.name), context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	team = await store.makeWorkspace({ kind: "things.plain", workspace: pi, name: "Team", input: {}, by: BY }, context);
	const person = await store.createPerson({ name: "Ada", madeBy: BY }, context);
	ada = { source: { kind: "person", person }, party: { kind: "person", person }, person };
	await store.putParty({ workspace: team, party: ada.party, source: BY }, context);
	resetFixed();
});

afterEach(() => w.close(context));

/** A seeded thing (Use for everyone and the agents) linked in `workspace`. */
const seeded = (workspace: string) =>
	store.make({ kind: Seeded.name, name: "Machine", workspace, input: {}, by: BY }, context);

/** A room made in Team by Ada. */
const room = () =>
	store.makeWorkspace({ kind: TestRoom.name, name: "Room", workspace: team, input: {}, by: ada.source }, context);

/** Withholds `tick` on `thing` in `workspace` from `party`. */
const withhold = (workspace: string, thing: string, party: Party, tick = "use") =>
	store.setTicks({ source: BY, ticks: [{ workspace, thing, party, tick, gives: false }] }, context);

/** The rejection `promise` ends in: its code and message key, or `made` when it stands. */
async function outcome(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
		return "made";
	} catch (error) {
		if (!isChordError(error)) throw error;
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return `${error.code} ${details?.message?.key ?? ""}`.trim();
	}
}

describe("an `answer` requirement", () => {
	it("lost while `making` awaited refuses the make in its commit and runs every part's `deleted`", async () => {
		const caller = { kind: "person", person: ada.person } as const;
		for (const tick of ["use", undefined]) {
			resetFixed();
			const machine = await seeded(team);
			const requirement: Requirement = {
				kind: "answer",
				workspace: team,
				thing: machine,
				caller,
				...(tick === undefined ? {} : { tick }),
			};
			FIXED.requires = [requirement];
			assert.equal(await outcome(room()), "made", `${tick}: held`);
			const gate = Promise.withResolvers<void>();
			FIXED.gate = gate.promise;
			const made = outcome(room());
			await eventually(
				() => FIXED.making.length,
				(n) => n === 3,
			);
			// With `tick`: Use withheld from Ada; without: the thing gone from Team, so no answer at all.
			if (tick === undefined) await store.unlink({ workspace: team, thing: machine }, context);
			else await withhold(team, machine, ada.party);
			gate.resolve();
			assert.equal(await made, "forbidden requirementLost", String(tick));
			const [refusedRoom, refusedFixture] = FIXED.making.slice(2);
			await eventually(
				() => [...FIXED.deleted].sort(),
				(deleted) => deleted.join() === [refusedRoom, refusedFixture].sort().join(),
			);
		}
		const rooms = w.rows("workspaces").filter((line) => line.kind === TestRoom.name);
		const fixtures = w.rows("things").filter((row) => row.kind === Fixture.name);
		assert.deepEqual([rooms.length, fixtures.length], [2, 2]);
	});

	it("with `tick` holds only when the answer has it: an answer without it refuses", async () => {
		const board = await store.make({ kind: Board.name, name: "Board", workspace: team, input: {}, by: BY }, context);
		const caller = { kind: "person", person: ada.person } as const;
		// Ada's answer on the board is Read (its default for everyone): an answer, without Moderate.
		FIXED.requires = [{ kind: "answer", workspace: team, thing: board, caller, tick: "read" }];
		assert.equal(await outcome(room()), "made");
		FIXED.requires = [{ kind: "answer", workspace: team, thing: board, caller }];
		assert.equal(await outcome(room()), "made");
		FIXED.requires = [{ kind: "answer", workspace: team, thing: board, caller, tick: "moderate" }];
		assert.equal(await outcome(room()), "forbidden requirementLost");
	});

	it("of the Agents party: given passes; withheld where the thing is linked, or vetoed below on its row, refuses", async () => {
		const requiring = (thing: string) => {
			FIXED.requires = [{ kind: "answer", workspace: team, thing, caller: "agents", tick: "use" }];
		};
		// Linked in Pi, coming down to Team: the agents' default Use.
		const given = await seeded(pi);
		requiring(given);
		assert.equal(await outcome(room()), "made");
		const withheld = await seeded(pi);
		await withhold(pi, withheld, { kind: "agents" });
		requiring(withheld);
		assert.equal(await outcome(room()), "forbidden requirementLost");
		const vetoed = await seeded(pi);
		await withhold(team, vetoed, { kind: "agents" });
		requiring(vetoed);
		assert.equal(await outcome(room()), "forbidden requirementLost");
		// Ada's own answer there stands: the requirement asked the Agents party's.
		FIXED.requires = [
			{
				kind: "answer",
				workspace: team,
				thing: vetoed,
				caller: { kind: "person", person: ada.person },
				tick: "use",
			},
		];
		assert.equal(await outcome(room()), "made");
	});
});
