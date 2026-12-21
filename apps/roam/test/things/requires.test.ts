// A workspace kind's requirements (`requires.ts`, target §8): checked in the make's commit for every caller; an
// `answer` requirement lost while `making` awaited refuses the make (`forbidden`, `requirementLost`) and runs the
// parts' `deleted` (the fixed thing's too), with and without `tick`; with `tick`, an answer without it refuses too;
// `"agents"` asks for a new session's own agents' answer there: a thing coming down passes, one hidden on its way
// refuses. A `check` requirement runs as the server just before the commit, its throw refusing the make: the sessions
// plugin's model check (`modelOfferedCheck`, ERNDL-1260) asks whether a new session's agents there are offered the
// model: offered makes; not offered, no models there, or lost while `making` awaited (Use withheld, the model provider
// unlinked) refuses the make (`forbidden`, `modelNotOfferedHere`) and runs the parts' `deleted`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type Party,
	type PersonId,
	type Reference,
	type Source,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import type { Requirement } from "@earendil-works/pi-roam/v1/server";
import { modelOfferedCheck } from "@earendil-works/pi-roam/v1/server/sessions";
import { builtInPlugin, ids, pluginFacet, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { sessionsServer, withModels } from "../sessions-server.ts";
import { eventually } from "../until.ts";
import { Board, FIXED, FIXED_FACET, Fixture, resetFixed, Seeded, SPACES, TestArea, TestRoom } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let team: WorkspaceId;
let ada: { readonly source: Source; readonly party: Party; readonly person: PersonId };

beforeEach(async () => {
	w = await world(context, [FIXED_FACET]);
	store = await w.host.get(ThingsStore, {}, context);
	await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestRoom.name), context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	team = await store.makeWorkspace({ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY }, context);
	const person = await store.createPerson({ name: "Ada", madeBy: BY }, context);
	ada = { source: { kind: "person", person }, party: { kind: "person", person }, person };
	await store.setRole({ workspace: team, party: ada.party, role: "editor", source: BY, by: BY }, context);
	resetFixed();
});

afterEach(() => w.close(context));

/** A seeded thing (Use for everyone and the agents) linked in `workspace`. */
const seeded = (workspace: WorkspaceId) =>
	store.make({ kind: Seeded.name, name: "Machine", workspace, input: {}, by: BY }, context);

/** A room made in Team by Ada. */
const room = () =>
	store.makeWorkspace({ kind: TestRoom.name, name: "Room", workspace: team, input: {}, by: ada.source }, context);

/** Lowers `party`'s role on `thing` in `workspace` to `none` (a row on the thing: none of its ticks). */
const takeAway = (workspace: WorkspaceId, thing: ThingId, party: Party) =>
	store.setRole({ workspace, thing, party, role: "none", source: BY, by: BY }, context);

/** Hides `thing` in `workspace`: it no longer comes down there. */
const hide = (workspace: WorkspaceId, thing: ThingId) =>
	store.setSwitch({ workspace, item: { kind: "thing", thing }, shown: false }, context);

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
			// With `tick`: Ada's role on it taken away; without: the thing gone from Team, so no answer at all.
			if (tick === undefined) await store.remove({ workspace: team, thing: machine }, context);
			else await takeAway(team, machine, ada.party);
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
		// Ada's answer on the board is an Editor's (Read, Write, Draw, Look): an answer, without Moderate (Admin's).
		FIXED.requires = [{ kind: "answer", workspace: team, thing: board, caller, tick: "read" }];
		assert.equal(await outcome(room()), "made");
		FIXED.requires = [{ kind: "answer", workspace: team, thing: board, caller }];
		assert.equal(await outcome(room()), "made");
		FIXED.requires = [{ kind: "answer", workspace: team, thing: board, caller, tick: "moderate" }];
		assert.equal(await outcome(room()), "forbidden requirementLost");
	});

	it("of a new session's own agents: a thing coming down passes; one hidden on its way refuses", async () => {
		const requiring = (thing: ThingId) => {
			FIXED.requires = [{ kind: "answer", workspace: team, thing, caller: "agents", tick: "use" }];
		};
		// Living in Pi, coming down to Team: Participant on it for the new session's own agents (its Use at Viewer).
		const given = await seeded(pi);
		requiring(given);
		assert.equal(await outcome(room()), "made");
		const vetoed = await seeded(pi);
		await hide(team, vetoed);
		requiring(vetoed);
		assert.equal(await outcome(room()), "forbidden requirementLost");
		// Ada's own answer there (hidden: none) is no matter: a requirement of hers on a thing coming down stands.
		FIXED.requires = [
			{
				kind: "answer",
				workspace: team,
				thing: given,
				caller: { kind: "person", person: ada.person },
				tick: "use",
			},
		];
		assert.equal(await outcome(room()), "made");
	});
});

describe("a `check` requirement: the sessions plugin's model check (ERNDL-1260)", () => {
	/**
	 * The sessions plugin (whose check it is), the providers plugin, the secrets plugin (the providers' credentials) and
	 * the test model provider beside the test kinds and the fixed ones; Ada in Pi; a room made below `parent`.
	 */
	async function models() {
		const s = await sessionsServer(context, [
			SPACES,
			FIXED_FACET,
			await pluginFacet(builtInPlugin("secrets"), "server", context),
			...(await withModels(context)),
		]);
		const p = { ...s.n, close: () => s.close() };
		await until(await p.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestRoom.name), context);
		const ada = await p.person("Ada");
		const space = await p.things.makeWorkspace(
			{
				kind: TestArea.name,
				workspace: ids.workspace(p.pi),
				name: "Space",
				input: {},
				by: BY,
			},
			context,
		);
		const room = () =>
			p.things.makeWorkspace(
				{
					kind: TestRoom.name,
					name: "Room",
					workspace: space,
					input: {},
					by: { kind: "person", person: ada.person },
				},
				context,
			);
		return { p, ada, space, room };
	}

	it("makes with a model offered there; refuses one not offered, and any in a workspace with no models", async () => {
		const { p, ada, space, room } = await models();
		try {
			const require = (provider: string, model: string) => {
				FIXED.requires = [
					modelOfferedCheck(space, {
						provider: ids.thing(provider, ModelProviderV2),
						model: ids.model(model),
						thinking: "off",
					}),
				];
			};
			require("no-provider", "faux-1");
			assert.equal(await outcome(room()), "forbidden modelNotOfferedHere", "no models here");
			const thing = await testModelProvider(p, { workspace: space, by: ada }, context);
			require(thing, "faux-1");
			assert.equal(await outcome(room()), "made");
			require(thing, "no-such-model");
			assert.equal(await outcome(room()), "forbidden modelNotOfferedHere");
		} finally {
			await p.close();
		}
	});

	it("lost while `making` awaited (the provider hidden on its way, or removed) refuses the make and runs its parts' `deleted`", async () => {
		const { p, ada, space, room } = await models();
		try {
			for (const lose of ["hide", "remove"] as const) {
				resetFixed();
				// Hidden: one living above Space, coming down; removed: one living there.
				const at = lose === "hide" ? ids.workspace(p.pi) : space;
				const thing = await testModelProvider(p, { workspace: at, by: ada }, context);
				FIXED.requires = [
					modelOfferedCheck(space, { provider: thing, model: ids.model("faux-1"), thinking: "off" }),
				];
				const gate = Promise.withResolvers<void>();
				FIXED.gate = gate.promise;
				const made = outcome(room());
				await eventually(
					() => FIXED.making.length,
					(n) => n > 0,
				);
				if (lose === "hide")
					await p.things.setSwitch({ workspace: space, item: { kind: "thing", thing }, shown: false }, context);
				else await p.things.remove({ workspace: space, thing }, context);
				gate.resolve();
				assert.equal(await made, "forbidden modelNotOfferedHere", lose);
				await eventually(
					() => FIXED.deleted.length,
					(n) => n >= FIXED.making.length,
				);
			}
		} finally {
			await p.close();
		}
	});
});
