// What people see of elevations (target §11 "Elevations"), through the World's lists: the session dock's list
// (`SessionElevations`, `session-elevations.ts`): the session's agents' elevations for a reader present in the session,
// each place named where the reader is present, its giver, its end and whether the reader may take it back (Share
// there), live as one is granted, renewed or taken back, its Take back checked (Share there), denied to a reader not
// present in the session; the rail's mark (`RowAccess.elevated`: a session's row in its parent's children list counts
// its agents' elevations, live); Share's row (`ShareRow.elevation`: the agents' elevation here giving their role, one
// above, and an elevated party with no role row listed by it; a renewal's new end and giver on the rows held at its
// place and below, and on a held Locate people row); a renewal asks its own session's dock alone, a switch, a
// membership or another reader's role none (counted); a dock follows its place's and its giver's renames and its reader
// gaining Share. The dock on page stand-ins: `plugins/coding/test/session-elevated.stand-ins.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type AgentElevation,
	type ChildRow,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	epochPlus,
	isChordError,
	Locate,
	NO_TIME,
	NOT_ASKED,
	type Party,
	type PiRoamPrincipal,
	type Reference,
	SessionElevations,
	type ShareRow,
	type Source,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, type TestThings, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { ElevationWrites } from "../../src/things/elevations.ts";
import { ShareList } from "../../src/things/lists.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { Board, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.elevations-seen") };

/** The World's lists asked again (`world.ts`). */
const WORLD_LISTS = thingsPlugin.id("world-lists");

let w: World;
let store: TestThings;
/** Projects › Release › S (a session's place), and Ops beside Projects. */
let projects: WorkspaceId;
let release: WorkspaceId;
let ops: WorkspaceId;
let s: WorkspaceId;
let agents: Party;

beforeEach(async () => {
	w = await world(context);
	store = await thingsStore(w.host, context);
	projects = await space(store.pi, "Projects");
	release = await space(projects, "Release");
	ops = await space(store.pi, "Ops");
	s = await space(release, "S");
	agents = { kind: "agent", session: sessionOf(s) };
});

afterEach(() => w.close(context));

const space = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A person with `role` at `workspace`: their principal. */
async function person(name: string, workspace: WorkspaceId, role: "editor" | "admin") {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	await store.setRole({ workspace, party: { kind: "person", person: id }, role, source: BY, by: BY }, context);
	return { kind: "person", person: id, name } as const satisfies PiRoamPrincipal;
}

/** Elevates S's agents at `workspace`, given by `by`, until `until`. */
const elevate = (workspace: WorkspaceId, by: Source, until: EpochMs = NO_TIME) =>
	store.elevate({ workspace, party: agents, until, by }, context);

/** Runs `fn` as `principal` holding S's dock list, followed. */
function docking(
	principal: PiRoamPrincipal,
	fn: (
		ref: Reference<typeof SessionElevations>,
		rows: () => readonly AgentElevation[],
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(SessionElevations, { workspace: s }, { readyTimeout: 500 });
			(await ref.elevations.watch(ctx)).start(async () => {});
			await until(ref.elevations, (list) => list !== undefined, within("the dock's list", ctx));
			const rows = () => [...ref.elevations.value.rows].sort((a, b) => (a.at < b.at ? -1 : 1));
			await fn(ref, rows, ctx);
		},
		context,
		{ principal },
	);
}

describe("the session dock's elevations", () => {
	it("lists the agents' elevations to a reader present in the session, places named where they are present", async () => {
		const ann = await person("Ann", release, "admin");
		const mario = await person("Mario", store.pi, "admin");
		const until = epochPlus(epochNow(), 3_600_000);
		await elevate(release, { kind: "person", person: mario.person }, until);
		await elevate(ops, BY);
		await docking(ann, async (_ref, rows) => {
			const expected = [
				{ at: release, place: "Release", by: "Mario", until, takeBack: true },
				{ at: ops, place: "", by: "", until: NO_TIME, takeBack: false },
			].sort((a, b) => (a.at < b.at ? -1 : 1));
			assert.deepEqual(rows(), expected, "Ops unnamed and not hers to take back; Release by Mario, until its end");
		});
	});

	it("follows a grant, a renewal changing its end alone, and a Take back", async () => {
		const ann = await person("Ann", release, "admin");
		await docking(ann, async (ref, rows, ctx) => {
			const ends = () => rows().map(({ at, until }) => ({ at, until }));
			await elevate(release, BY);
			await until(ref.elevations, () => rows().length === 1, within("granted", ctx));
			const later = epochPlus(epochNow(), 3_600_000);
			await elevate(release, BY, later);
			await until(ref.elevations, () => rows()[0]?.until === later, within("its new end", ctx));
			assert.deepEqual(ends(), [{ at: release, until: later }], "renewed: its end alone");
			await ref.takeBack({ workspace: release }, ctx);
			await until(ref.elevations, () => rows().length === 0, within("taken back", ctx));
		});
		assert.deepEqual(await store.elevationsAt(release, context), [], "gone from the store");
	});

	// Astra and Opus, ERNDL-1551 step 4: every dock was asked again by any presence change and by every renewal.
	it("asks only the renewed session's dock again, with 24 others held", async () => {
		const ann = await person("Ann", release, "admin");
		const others: WorkspaceId[] = [];
		for (let i = 0; i < 24; i++) others.push(await space(release, `Other ${i}`));
		await elevate(release, BY);
		await w.host.root(
			async (ctx) => {
				const hold = async (workspace: WorkspaceId) => {
					const ref = await ctx.get(SessionElevations, { workspace }, { readyTimeout: 500 });
					(await ref.elevations.watch(ctx)).start(async () => {});
					await until(ref.elevations, (list) => list !== undefined, within("a dock", ctx));
					return ref;
				};
				const docks = [await hold(s), ...(await Promise.all(others.map(hold)))];
				const before = w.count(WORLD_LISTS);
				const end = epochPlus(epochNow(), 3_600_000);
				await elevate(release, BY, end);
				await until(docks[0]!.elevations, (list) => list.rows[0]?.until === end, within("its new end", ctx));
				assert.equal(w.count(WORLD_LISTS) - before, 1, "S's dock alone asked again");
			},
			context,
			{ principal: ann },
		);
	});

	// Astra, ERNDL-1551 step 4 delta: a switch, a membership or another reader's role asked every dock again.
	it("asks no dock again for a switch, a membership or a role of someone else, with 25 held", async () => {
		const ann = await person("Ann", release, "admin");
		const leo = await person("Leo", release, "editor");
		const others: WorkspaceId[] = [];
		for (let i = 0; i < 24; i++) others.push(await space(release, `Other ${i}`));
		const board = await store.make({ workspace: ops, kind: Board.name, name: "Board", input: {}, by: BY }, context);
		const away = await space(ops, "Away");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await elevate(away, BY);
		await w.host.root(
			async (ctx) => {
				for (const workspace of [s, ...others]) {
					const ref = await ctx.get(SessionElevations, { workspace }, { readyTimeout: 500 });
					(await ref.elevations.watch(ctx)).start(async () => {});
					await until(ref.elevations, (list) => list !== undefined, within("a dock", ctx));
				}
				let before = w.count(WORLD_LISTS);
				const asked = () => {
					const now = w.count(WORLD_LISTS);
					const delta = now - before;
					before = now;
					return delta;
				};
				await store.setSwitch({ workspace: away, item: { kind: "thing", thing: board }, shown: false }, context);
				const switched = asked();
				await store.addToGroup({ group: crew, person: leo.person, source: { kind: "manual" } }, context);
				const joined = asked();
				const party = { kind: "person", person: leo.person } as const;
				await store.setRole({ workspace: away, party, role: "editor", source: BY, by: BY }, context);
				const given = asked();
				assert.deepEqual({ switched, joined, given }, { switched: 0, joined: 0, given: 0 }, "no dock asked");
			},
			context,
			{ principal: ann },
		);
	});

	// Opus, ERNDL-1551 step 4 delta: a dock saw a place's rename only through an incidental label.
	it("follows its place's rename and its giver's", async () => {
		const ann = await person("Ann", release, "admin");
		const mario = await person("Mario", store.pi, "admin");
		// Ops beside the session's place: no list at or below it holds the dock.
		await store.setRole(
			{ workspace: ops, party: { kind: "person", person: ann.person }, role: "editor", source: BY, by: BY },
			context,
		);
		await elevate(ops, { kind: "person", person: mario.person });
		await docking(ann, async (ref, rows, ctx) => {
			await store.renameWorkspace({ workspace: ops, name: "Ship it" }, context);
			await until(ref.elevations, () => rows()[0]?.place === "Ship it", within("the new place name", ctx));
			await store.renamePerson({ person: mario.person, name: "Mario Z" }, context);
			await until(ref.elevations, () => rows()[0]?.by === "Mario Z", within("the new giver name", ctx));
		});
	});

	// Opus, ERNDL-1551 step 4 delta: a reader gaining Share at a place a dock names is its own change.
	it("offers Take back as its reader gains Share there, by a role row or by joining an Admin group", async () => {
		// Admin at Release: present in S once it is Private, with Share at neither Ops nor Projects.
		const bo = await person("Bo", release, "admin");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await store.setRole(
			{ workspace: ops, party: { kind: "group", group: crew }, role: "admin", source: BY, by: BY },
			context,
		);
		await elevate(ops, BY);
		await elevate(projects, BY);
		await docking(bo, async (ref, rows, ctx) => {
			const shares = () => rows().map(({ at, takeBack }) => [at, takeBack]);
			assert.ok(
				rows().every(({ takeBack }) => !takeBack),
				"Share at neither",
			);
			await store.setRole(
				{ workspace: projects, party: { kind: "person", person: bo.person }, role: "admin", source: BY, by: BY },
				context,
			);
			await until(
				ref.elevations,
				() => rows().find(({ at }) => at === projects)?.takeBack === true,
				within("by a row", ctx),
			);
			await store.addToGroup({ group: crew, person: bo.person, source: { kind: "manual" } }, context);
			await until(
				ref.elevations,
				() => rows().find(({ at }) => at === ops)?.takeBack === true,
				within("by Crew", ctx),
			);
			assert.ok(
				shares().every(([, takeBack]) => takeBack),
				"Share at both",
			);
		});
	});

	// Astra, ERNDL-1551 step 4 last delta: a cut of an elevation's place's ancestor left a held dock stale until the
	// sweep cleared the place.
	it("drops a place cut above from a held dock at the cut, before the sweep clears it", async (t) => {
		const other = await space(store.pi, "Other");
		const external = await space(other, "External");
		await store.moveWorkspace({ parent: release, workspace: s, to: external }, context);
		await elevate(external, BY);
		await store.moveWorkspace({ parent: external, workspace: s, to: release }, context);
		const held = await person("Held", release, "admin");
		await store.setRole(
			{ workspace: external, party: { kind: "person", person: held.person }, role: "admin", source: BY, by: BY },
			context,
		);
		// The sweep's clear of External held back: what the cut alone gives.
		const sweep = Promise.withResolvers<void>();
		const original = ElevationWrites.prototype.at;
		t.mock.method(
			ElevationWrites.prototype,
			"at",
			async function (this: ElevationWrites, ...args: Parameters<typeof original>) {
				if (args[1] === external) await sweep.promise;
				return original.apply(this, args);
			},
		);
		try {
			await docking(held, async (ref, rows, ctx) => {
				const state = () => rows().map(({ place, takeBack }) => ({ place, takeBack }));
				assert.deepEqual(state(), [{ place: "External", takeBack: true }]);
				await store.removeWorkspace({ workspace: other }, context);
				await until(ref.elevations, () => rows()[0]?.place === "", within("External unnamed", ctx));
				assert.deepEqual(state(), [{ place: "", takeBack: false }], "nothing from the cut on");
			});
		} finally {
			sweep.resolve();
		}
	});

	it("refuses a Take back without Share there, and denies a reader not present in the session", async () => {
		const ann = await person("Ann", release, "admin");
		const leo = await person("Leo", ops, "editor");
		await elevate(ops, BY);
		await docking(ann, async (ref, rows, ctx) => {
			assert.equal(rows()[0]?.takeBack, false);
			await assert.rejects(ref.takeBack({ workspace: ops }, ctx), (error) => isChordError(error, "forbidden"));
		});
		assert.equal((await store.elevationsAt(ops, context)).length, 1, "it stands");
		await assert.rejects(
			w.host.root((ctx) => ctx.get(SessionElevations, { workspace: s }, { readyTimeout: 500 }), context, {
				principal: leo,
			}),
			"Leo isn't present in S",
		);
	});
});

describe("the rail's mark", () => {
	it("counts a session's agents' elevations on its row in its parent's children list, live", async () => {
		const ann = await person("Ann", release, "admin");
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: release });
				(await ref.children.watch(ctx)).start(async () => {});
				const elevated = () => {
					const row = ref.children.value?.rows.find((each: ChildRow) => each.workspace === s);
					return row?.presence.kind === "present" ? row.presence.access.elevated : undefined;
				};
				await until(ref.children, () => elevated() === 0, within("none", ctx));
				await elevate(ops, BY);
				await elevate(projects, BY);
				await until(ref.children, () => elevated() === 2, within("two", ctx));
				await store.takeBack({ workspace: ops, party: agents }, context);
				await until(ref.children, () => elevated() === 1, within("one", ctx));
			},
			context,
			{ principal: ann },
		);
	});
});

describe("Share's row of an elevated party", () => {
	/** Share's rows at `workspace` as `principal` reads them, once ready, by party. */
	const shared = (principal: PiRoamPrincipal, workspace: WorkspaceId) =>
		w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ShareList, { workspace, thing: "" as never }, { readyTimeout: 500 });
				(await ref.list.watch(ctx)).start(async () => {});
				await until(ref.list, (list) => list !== undefined, within("Share's list", ctx));
				return ref.list.value.rows as readonly ShareRow[];
			},
			context,
			{ principal },
		);
	const agentsRow = (rows: readonly ShareRow[]) => rows.find((row) => row.party.kind === "agent");

	it("lists the agents by an elevation alone, Admin, set here by whoever gave it, until its end", async () => {
		const ann = await person("Ann", release, "admin");
		const mario = await person("Mario", store.pi, "admin");
		await elevate(release, { kind: "person", person: mario.person });
		const row = agentsRow(await shared(ann, release));
		assert.partialDeepStrictEqual(
			row,
			{
				role: "admin",
				from: null,
				set: "admin",
				by: { kind: "person", name: "Mario" },
				elevation: {
					from: null,
					by: { kind: "person", name: "Mario" },
					until: NO_TIME,
					decides: true,
					under: "none",
				},
			},
			"Admin by the elevation here",
		);
	});

	// Astra and Opus, ERNDL-1551 step 4: a renewal (a new end alone) left held Share rows showing the old one.
	it("shows a renewed elevation's new end on the rows Share holds at its place and below", async () => {
		const ann = await person("Ann", release, "admin");
		const first = epochPlus(epochNow(), 3_600_000);
		await elevate(release, BY, first);
		await w.host.root(
			async (ctx) => {
				const hold = async (workspace: WorkspaceId) => {
					const ref = await ctx.get(ShareList, { workspace, thing: "" as never }, { readyTimeout: 500 });
					(await ref.list.watch(ctx)).start(async () => {});
					await until(ref.list, (list) => list !== undefined, within("Share's list", ctx));
					return ref;
				};
				const until_ = (ref: Awaited<ReturnType<typeof hold>>) =>
					(ref.list.value.rows as readonly ShareRow[]).find((row) => row.party.kind === "agent")?.elevation?.until;
				const here = await hold(release);
				const below = await hold(s);
				assert.equal(until_(here), first);
				const second = epochPlus(epochNow(), 7_200_000);
				await elevate(release, BY, second);
				await until(here.list, () => until_(here) === second, within("the new end here", ctx));
				await until(below.list, () => until_(below) === second, within("the new end below", ctx));
			},
			context,
			{ principal: ann },
		);
	});

	// Astra, ERNDL-1551 step 4: a renewal (a new end and giver) left a held Locate people row as it was.
	it("shows a renewed elevation's new end and giver on a held Locate people row below its place", async () => {
		const ann = await person("Ann", release, "admin");
		const mario = await person("Mario", store.pi, "admin");
		const pat = await person("Pat", release, "editor");
		const party = { kind: "person", person: pat.person } as const;
		const grant = (giver: typeof ann, end: EpochMs) =>
			store.elevate(
				{ workspace: release, party, by: { kind: "person", person: giver.person }, until: end },
				context,
			);
		await grant(ann, NO_TIME);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Locate, { ...NOT_ASKED, workspace: s, person: pat.person });
				(await ref.located.watch(ctx)).start(async () => {});
				await until(ref.located, (located) => located !== undefined, within("Locate", ctx));
				const shown = () => {
					const answer = ref.located.value;
					if (answer.kind !== "ready" || answer.placement !== "people") return undefined;
					const elevation = answer.row.elevation;
					return [elevation?.by.kind === "person" ? elevation.by.name : undefined, elevation?.until];
				};
				assert.deepEqual(shown(), ["Ann", NO_TIME]);
				const end = epochPlus(epochNow(), 3_600_000);
				await grant(mario, end);
				await until(ref.located, () => shown()?.[1] === end, within("the renewed row", ctx));
				assert.deepEqual(shown(), ["Mario", end], "Mario's, until its end");
			},
			context,
			{ principal: ann },
		);
	});

	// Astra, ERNDL-1551 step 4 delta: a group's elevation renewed left its member's held Locate row as it was.
	it("shows a renewed group elevation's new end and giver on a member's held Locate row", async () => {
		const ann = await person("Ann", release, "admin");
		const mario = await person("Mario", store.pi, "admin");
		const pat = await person("Pat", release, "editor");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: crew, person: pat.person, source: { kind: "manual" } }, context);
		const party = { kind: "group", group: crew } as const;
		const grant = (giver: typeof ann, end: EpochMs) =>
			store.elevate(
				{ workspace: release, party, by: { kind: "person", person: giver.person }, until: end },
				context,
			);
		await grant(ann, NO_TIME);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Locate, { ...NOT_ASKED, workspace: s, person: pat.person });
				(await ref.located.watch(ctx)).start(async () => {});
				await until(ref.located, (located) => located !== undefined, within("Locate", ctx));
				const shown = () => {
					const answer = ref.located.value;
					if (answer.kind !== "ready" || answer.placement !== "people") return undefined;
					return [answer.row.by.kind === "person" ? answer.row.by.name : undefined, answer.row.elevation?.until];
				};
				assert.deepEqual(shown(), ["Ann", NO_TIME]);
				const end = epochPlus(epochNow(), 3_600_000);
				await grant(mario, end);
				await until(ref.located, () => shown()?.[1] === end, within("the renewed row", ctx));
				assert.deepEqual(shown(), ["Mario", end], "Crew's renewal on Pat's row");
			},
			context,
			{ principal: ann },
		);
	});

	// Astra, ERNDL-1551 step 4 last delta: a member present only through the group kept the group's renewed elevation's
	// old end on a held Locate row.
	it("shows a renewed group elevation on a held Locate row of a member present only through the group", async () => {
		const ann = await person("Ann", release, "admin");
		const mario = await person("Mario", store.pi, "admin");
		const pat = await store.createPerson({ name: "Pat", madeBy: BY }, context);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: crew, person: pat, source: { kind: "manual" } }, context);
		const party = { kind: "group", group: crew } as const;
		await store.setRole({ workspace: release, party, role: "editor", source: BY, by: BY }, context);
		const grant = (giver: typeof ann, end: EpochMs) =>
			store.elevate(
				{ workspace: release, party, by: { kind: "person", person: giver.person }, until: end },
				context,
			);
		await grant(ann, NO_TIME);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Locate, { ...NOT_ASKED, workspace: s, person: pat });
				(await ref.located.watch(ctx)).start(async () => {});
				await until(ref.located, (located) => located !== undefined, within("Locate", ctx));
				const shown = () => {
					const answer = ref.located.value;
					if (answer.kind !== "ready" || answer.placement !== "people") return undefined;
					return [answer.through, answer.row.elevation?.until];
				};
				assert.deepEqual(shown(), [crew, NO_TIME]);
				const end = epochPlus(epochNow(), 3_600_000);
				await grant(mario, end);
				await until(ref.located, () => shown()?.[1] === end, within("the renewed row", ctx));
				assert.deepEqual(shown(), [crew, end], "Crew's renewal on Pat's row through Crew");
			},
			context,
			{ principal: ann },
		);
	});

	it("names an elevation above beside the role it gives, and none where no elevation stands", async () => {
		const ann = await person("Ann", s, "admin");
		await store.setRole({ workspace: s, party: agents, role: "editor", source: BY, by: BY }, context);
		await elevate(projects, BY);
		const row = agentsRow(await shared(ann, s));
		assert.partialDeepStrictEqual(
			row,
			{ role: "admin", elevation: { from: projects, decides: true, under: "editor" } },
			"from above, the Editor row under it",
		);
		await store.takeBack({ workspace: projects, party: agents }, context);
		assert.partialDeepStrictEqual(agentsRow(await shared(ann, s)), { role: "editor", elevation: null }, "none");
	});
});
