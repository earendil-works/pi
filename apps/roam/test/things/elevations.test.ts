// Elevations (`elevations.ts`, target §11 "Elevations"): a party's Admin at a workspace on top of its role row there,
// until an optional end. Through the store: a grant gives the agents Admin at and below its place, live for a holder;
// one per party and place, a second replacing the first; Take back removes only it (the Editor row underneath stays),
// by a Share holder there or the agents themselves, refused to anyone else; its end deletes it by the store's timer (a
// short `until`, waited on as its effect) and a holder loses Admin live; one past its end while the store was closed is
// gone as it opens; a grant outside the agents' session makes it Private and keeps it so while it stands, and its end
// leaves it Private, a restore bringing one back closes it again; a removed workspace takes its elevations, a removed
// session its agents', a removed person or group theirs, a move out of a group's manager's subtree its group's there
// (counted); a move's report names who loses an elevation from above; a restore deletes one past its end, which then
// closes no session; refused for an archived or removed session's agents, a party that doesn't exist, and an end not
// ahead. Through the World alone (the probe): an elevation's change asks only its party's holders at and below its
// place, telling those whose rung changed (counted: `WORLD_ROLE_WALKS`); an archive holds it out, as the agents'
// session's archive does, and a restore brings it back (held out still while the session stays archived); it makes its
// party present (the pickers' offer). Who wins with an elevation: `role-at.test.ts`.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Caller,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	epochPlus,
	type FollowObserver,
	isChordError,
	mayMake,
	NO_TIME,
	type Party,
	type PiRoamPrincipal,
	partyKey,
	type Reference,
	type Source,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, type TestThings, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { WORLD_ROLE_WALKS } from "../../src/things/access-rules.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { ElevationWrites } from "../../src/things/elevations.ts";
import { eventually } from "../until.ts";
import { Defaults, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";
import { probe } from "./world-probe.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const MARIO: Source = { kind: "person", person: ids.person("mario") };

/** An `invalid` refusal. */
const invalidError = (error: unknown) => isChordError(error, "invalid");

/** A session's agents. */
const agentsOf = (session: WorkspaceId): Party => ({ kind: "agent", session: sessionOf(session) });

/** An observer counting what it is told. */
function counting(): { readonly observer: FollowObserver<unknown>; told: number } {
	const counter = {
		told: 0,
		observer: {
			advance: (call: { readonly kind: string }) => void (call.kind === "value" && counter.told++),
			end: () => {},
		} as FollowObserver<unknown>,
	};
	return counter;
}

describe("an elevation in the World", () => {
	const ADA = { kind: "person", person: ids.person("ada") } as const;
	const place = (id: string) => ids.workspace(id);

	it("asks only its party's holders at and below its place, telling those whose rung changed", async (t) => {
		const { world, write, put, count, tables } = await probe(t);
		const below = { p: ["s0", "s1", "s2", "s3"], q: ["t0", "t1"] };
		await write((tx) => {
			put.line(tx, place("pi"));
			for (const container of ["p", "q"] as const) {
				put.line(tx, place(container), place("pi"));
				for (const leaf of below[container]) put.line(tx, place(leaf), place(container));
			}
			put.role(tx, place("pi"), ADA, "editor");
		});
		const holds = new Map<string, ReturnType<typeof counting>>();
		for (const leaf of [...below.p, ...below.q]) {
			const held = counting();
			holds.set(leaf, held);
			await world.attach(place(leaf), ADA, held.observer);
		}
		const told = () => [...holds.entries()].filter(([, held]) => held.told > 0).map(([leaf]) => leaf);
		const walks = () => count(WORLD_ROLE_WALKS);
		const before = walks();
		await write((tx) => put.elevation(tx, place("p"), ADA));
		assert.deepEqual(told(), below.p, "P's holders told: Admin there");
		assert.ok(walks() - before <= below.p.length + 1, `${walks() - before} walks for P's ${below.p.length} holders`);
		for (const held of holds.values()) held.told = 0;
		await write((tx) => tx.delete(tables.elevations, { at: place("p"), partyKey: partyKey(ADA) }));
		assert.deepEqual(told(), below.p, "P's holders told: Editor again");
	});

	it("is held out by an archive of its place or of its agents' session, and brought back by the restore", async (t) => {
		const { world, write, put, archive } = await probe(t);
		const agents = agentsOf(place("s"));
		await write((tx) => {
			put.line(tx, place("pi"));
			put.line(tx, place("p"), place("pi"));
			put.line(tx, place("s"), place("pi"));
			put.elevation(tx, place("p"), agents);
		});
		const roleAt = () =>
			world.rules.roleAt(world.rules.who({ kind: "agent", session: sessionOf(place("s")) }), place("p")).role;
		assert.equal(roleAt(), "admin");
		await archive(place("pi"), place("s"), true);
		assert.equal(world.rules.elevated(place("p"), partyKey(agents)), false, "held out with the agents' session");
		await archive(place("pi"), place("s"), false);
		assert.equal(roleAt(), "admin", "back with the session");
		await archive(place("pi"), place("p"), true);
		assert.equal(world.rules.elevated(place("p"), partyKey(agents)), false, "held out with its place");
		await archive(place("pi"), place("p"), false);
		assert.equal(roleAt(), "admin", "back with its place");
	});

	it("stays held out after its place's restore while its agents' session stays archived; back with the session", async (t) => {
		const { world, write, put, archive } = await probe(t);
		const agents = agentsOf(place("s"));
		await write((tx) => {
			put.line(tx, place("pi"));
			put.line(tx, place("p"), place("pi"));
			put.line(tx, place("q"), place("pi"));
			put.line(tx, place("s"), place("q"));
			put.elevation(tx, place("p"), agents);
		});
		await archive(place("pi"), place("p"), true);
		await archive(place("pi"), place("q"), true);
		await archive(place("pi"), place("p"), false);
		assert.equal(world.rules.elevated(place("p"), partyKey(agents)), false, "held out with the archived session");
		await archive(place("pi"), place("q"), false);
		assert.equal(world.rules.elevated(place("p"), partyKey(agents)), true, "back with its session");
	});

	it("makes its party present where it holds, offered by the pickers there", async (t) => {
		const { world, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, place("pi"));
			put.line(tx, place("p"), place("pi"));
			put.elevation(tx, place("p"), ADA);
		});
		const offering = world.rules.offering(world.rules.who(ADA));
		assert.deepEqual(
			offering.places.map(({ workspace }) => workspace),
			[place("p")],
			"present at P only by the elevation",
		);
	});
});

describe("an elevation through the store", () => {
	let w: World;
	let store: TestThings;
	let project: WorkspaceId;
	let s1: WorkspaceId;

	beforeEach(async () => {
		w = await world(context);
		store = await thingsStore(w.host, context);
		project = await space(store.pi, "Project");
		s1 = await space(project, "S1");
		await give(s1, agentsOf(s1), "editor");
	});

	afterEach(() => w.close(context));

	const space = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
	const give = (workspace: WorkspaceId, party: Party, role: "editor" | "admin") =>
		store.setRole({ workspace, party, role, source: BY, by: BY }, context);
	const elevate = (workspace: WorkspaceId, until: number = NO_TIME) =>
		store.elevate({ workspace, party: agentsOf(s1), until: ids.epochMs(until), by: MARIO }, context);
	const isPrivate = async (workspace: WorkspaceId) => (await store.workspace(workspace, context))!.private;
	const elevations = async () => (await store.elevationsOf(agentsOf(s1), context)).map(({ at, until }) => [at, until]);

	/** The agents' role at `workspace` as the World answers it, read as the worker. */
	const roleOf = (workspace: WorkspaceId) =>
		w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace });
				return mayMake(ref.makes!.value, Defaults) ? "admin" : "below";
			},
			context,
			{ principal: { kind: "worker", session: sessionOf(s1) } },
		);

	/** Runs `fn` with `project`'s `Workspace` held as S1's agents. */
	const holding = <T>(fn: (ref: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		w.host.root(async (ctx) => fn(await ctx.get(Workspace, { workspace: project }), ctx), context, {
			principal: { kind: "worker", session: sessionOf(s1) },
		});

	it("gives Admin at its place and below, live for a holder; Take back leaves the Editor row underneath", async () => {
		await give(project, agentsOf(s1), "editor");
		await holding(async (ref, ctx) => {
			assert.equal(mayMake(ref.makes!.value, Defaults), false, "an Editor's makes: no Defaults for agents");
			await elevate(project);
			await until(ref.makes!, (makes) => mayMake(makes, Defaults), within("Admin by the elevation", ctx));
			await store.takeBack({ workspace: project, party: agentsOf(s1) }, context);
			await until(ref.makes!, (makes) => !mayMake(makes, Defaults), within("Admin taken back", ctx));
		});
		const below = await space(project, "Below");
		assert.equal(await roleOf(below), "below");
		assert.deepEqual(
			(await store.rolesAt(project, context)).map(({ role }) => role),
			["editor"],
			"the Editor row underneath, as it was",
		);
		assert.deepEqual(await elevations(), []);
	});

	it("makes its party present at its place, the places above it inert on their path", async () => {
		const other = await space(store.pi, "Other");
		const deep = await space(other, "Deep");
		await store.elevate({ workspace: deep, party: agentsOf(s1), until: NO_TIME, by: MARIO }, context);
		const present = await w.host.root(
			async (ctx) => [
				(await ctx.get(Workspace, { workspace: deep })).info.value.present,
				// Off their paths it would be denied.
				await ctx.get(Workspace, { workspace: other }).then(
					(ref) => ref.info.value.present,
					() => "denied",
				),
			],
			context,
			{ principal: { kind: "worker", session: sessionOf(s1) } },
		);
		assert.deepEqual(present, [true, false], "present there; the place above inert, on their path");
	});

	it("keeps one per party and place: a second grant replaces the first's end and approver", async () => {
		await elevate(project, epochPlus(epochNow(), 3_600_000));
		await elevate(project);
		const rows = await store.elevationsOf(agentsOf(s1), context);
		assert.deepEqual(
			rows.map(({ at, until, by }) => [at, until, by]),
			[[project, NO_TIME, MARIO]],
		);
	});

	it("is taken back by a Share holder there or the agents themselves, refused to anyone else", async () => {
		const ann = await store.createPerson({ name: "Ann", madeBy: BY }, context);
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		await give(project, { kind: "person", person: ann }, "admin");
		await give(project, { kind: "person", person: leo }, "editor");
		// A caller's Take back goes to the store itself (`TestThings` writes as server code).
		const direct = await w.host.get(ThingsStore, {}, context);
		const takeBack = (caller: Caller) =>
			direct.takeBack({ workspace: project, party: agentsOf(s1), caller }, context);
		await elevate(project);
		await assert.rejects(takeBack({ kind: "person", person: leo }), /no Share/);
		assert.equal((await elevations()).length, 1, "an Editor takes back nothing");
		await takeBack({ kind: "person", person: ann });
		assert.deepEqual(await elevations(), [], "a Share holder's Take back");
		await elevate(project);
		// Their own: they hold Share there by the elevation itself.
		await takeBack({ kind: "agent", session: sessionOf(s1) });
		assert.deepEqual(await elevations(), [], "the agents' own Take back");
	});

	it("ends by itself at its end: deleted by the store's timer, the holder losing Admin live", async () => {
		await give(project, agentsOf(s1), "editor");
		await holding(async (ref, ctx) => {
			// Every value the holder is told, from before the grant: Admin, then not.
			let admin = false;
			const ended = until(
				ref.makes!,
				(makes) => {
					if (mayMake(makes, Defaults)) admin = true;
					return admin && !mayMake(makes, Defaults);
				},
				within("Admin, then its end", ctx),
			);
			await elevate(project, epochPlus(epochNow(), 300));
			await ended;
		});
		assert.deepEqual(await elevations(), [], "deleted at its end");
	});

	it("re-arms for a nearer end: one granted later but ending first ends first, the other stands", async () => {
		const other = await space(store.pi, "Other");
		await give(other, agentsOf(s1), "editor");
		await elevate(project, epochPlus(epochNow(), 3_600_000));
		await store.elevate(
			{ workspace: other, party: agentsOf(s1), until: epochPlus(epochNow(), 300), by: MARIO },
			context,
		);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: other });
				await until(ref.makes!, (makes) => !mayMake(makes, Defaults), within("the other's ended", ctx));
			},
			context,
			{ principal: { kind: "worker", session: sessionOf(s1) } },
		);
		assert.deepEqual(
			(await elevations()).map(([at]) => at),
			[project],
			"the later end stands",
		);
	});

	it("is gone as the store opens when its end passed while it was closed", async () => {
		await elevate(project, epochPlus(epochNow(), 3_600_000));
		await w.stop(context);
		const db = new DatabaseSync(w.path);
		try {
			db.exec(`UPDATE "pi.things.store:pi.things.elevations" SET "until" = 1`);
		} finally {
			db.close();
		}
		const again = await world(context, [], { at: w.path });
		try {
			assert.deepEqual(again.errors, []);
			assert.deepEqual(again.rows("elevations"), [], "deleted before anything is served");
		} finally {
			await again.close(context);
		}
	});

	it("makes the agents' session Private while it stands outside it; its end leaves it so", async () => {
		assert.equal(await isPrivate(s1), false);
		await elevate(s1);
		assert.equal(await isPrivate(s1), false, "in their own session: as it was");
		await elevate(project);
		assert.equal(await isPrivate(s1), true, "outside it: Private in the grant's commit");
		await assert.rejects(
			store.setPrivate({ workspace: s1, private: false }, context),
			/stays Private/,
			"stays Private while it stands",
		);
		await store.takeBack({ workspace: project, party: agentsOf(s1) }, context);
		assert.equal(await isPrivate(s1), true, "taken back: still Private");
		await store.setPrivate({ workspace: s1, private: false }, context);
		assert.equal(await isPrivate(s1), false, "opened by its Share holders' choice");
	});

	it("is refused for an archived or removed session's agents, a party that doesn't exist, and an end not ahead", async () => {
		const elevateAt = (party: Party, until: EpochMs = NO_TIME) =>
			store.elevate({ workspace: project, party, until, by: MARIO }, context);
		await assert.rejects(elevateAt(agentsOf(s1), ids.epochMs(-5)), /ends in the future/, "a negative end");
		await assert.rejects(elevateAt(agentsOf(s1), epochPlus(epochNow(), -1)), /ends in the future/, "an end past");
		await assert.rejects(
			elevateAt({ kind: "person", person: ids.person("nobody") }),
			/no person/,
			"a person that doesn't exist",
		);
		await assert.rejects(
			elevateAt({ kind: "group", group: ids.group("none") }),
			/no group/,
			"a group that doesn't exist",
		);
		const archived = await space(project, "Archived");
		await store.setArchived({ parent: project, workspace: archived, archived: true }, context);
		await assert.rejects(elevateAt(agentsOf(archived)), invalidError, "an archived session's agents");
		const removed = await space(project, "Removed");
		await store.removeWorkspace({ workspace: removed }, context);
		await assert.rejects(elevateAt(agentsOf(removed)), invalidError, "a removed session's agents");
		assert.deepEqual(await store.elevationsAt(project, context), [], "nothing written");
	});

	it("deletes one past its end at a restore of its place, never bringing it back", async (t) => {
		// The timer never arms: the restore's own sweep.
		t.mock.method(ElevationWrites.prototype, "nextEnd", async () => undefined);
		const until = epochPlus(epochNow(), 3_600_000);
		await elevate(project, until);
		await store.setArchived({ parent: store.pi, workspace: project, archived: true }, context);
		t.mock.method(Date, "now", () => until + 1);
		await store.setArchived({ parent: store.pi, workspace: project, archived: false }, context);
		assert.deepEqual(await elevations(), [], "deleted by the restore");
	});

	// Astra, ERNDL-1551 step 2 round 2: the restore's plan read the rows its expire had just deleted.
	it("past its end at a restore leaves its agents' session as its holders set it", async (t) => {
		// The timer never arms: the restore's own sweep.
		t.mock.method(ElevationWrites.prototype, "nextEnd", async () => undefined);
		const until = epochPlus(epochNow(), 3_600_000);
		await elevate(project, until);
		const other = await space(store.pi, "Other");
		await store.moveWorkspace({ parent: project, workspace: s1, to: other }, context);
		await store.setArchived({ parent: store.pi, workspace: project, archived: true }, context);
		await store.setPrivate({ workspace: s1, private: false }, context);
		t.mock.method(Date, "now", () => until + 1);
		await store.setArchived({ parent: store.pi, workspace: project, archived: false }, context);
		assert.equal(await isPrivate(s1), false, "shared still: the ended elevation closes nothing");
	});

	it("brought back by a restore makes its agents' session Private again", async () => {
		await elevate(project);
		assert.equal(await isPrivate(s1), true);
		const other = await space(store.pi, "Other");
		await store.moveWorkspace({ parent: project, workspace: s1, to: other }, context);
		await store.setArchived({ parent: store.pi, workspace: project, archived: true }, context);
		await store.setPrivate({ workspace: s1, private: false }, context);
		await store.setArchived({ parent: store.pi, workspace: project, archived: false }, context);
		assert.equal(await isPrivate(s1), true, "closed by the restore");
	});

	it("goes with its person's removal and its group's", async () => {
		const ann = await store.createPerson({ name: "Ann", madeBy: BY }, context);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		for (const party of [
			{ kind: "person", person: ann },
			{ kind: "group", group: crew },
		] as const)
			await store.elevate({ workspace: project, party, until: NO_TIME, by: MARIO }, context);
		const direct = await w.host.get(ThingsStore, {}, context);
		const parties = async () => (await store.elevationsAt(project, context)).map(({ party }) => party.kind);
		await direct.removePerson({ person: ann }, context);
		assert.deepEqual(await parties(), ["group"], "the person's gone with them");
		await direct.removeGroup({ workspace: store.pi, group: crew }, context);
		assert.deepEqual(await parties(), [], "the group's gone with it");
	});

	it("goes with a move taking its place out of its group's manager's subtree, counted with the role rows", async () => {
		const crew = await store.makeWorkspaceGroup({ name: "Crew", workspace: project }, context);
		const child = await space(project, "Child");
		await store.elevate(
			{ workspace: child, party: { kind: "group", group: crew }, until: NO_TIME, by: MARIO },
			context,
		);
		const other = await space(store.pi, "Other");
		const moved = await store.moveWorkspace({ parent: project, workspace: child, to: other }, context);
		assert.equal(moved.roles, 1, "counted with the move's role rows");
		assert.deepEqual(await store.elevationsAt(child, context), [], "gone with the move");
	});

	it("is named by a move's report when a move takes its place's subtree out from under it", async () => {
		const child = await space(project, "Child");
		const other = await space(store.pi, "Other");
		await elevate(project);
		const report = await store.moveReport({ parent: project, workspace: child, to: other }, context);
		assert.deepEqual(
			report.parties.map(({ partyKey: key, role }) => ({ key, role })),
			[{ key: partyKey(agentsOf(s1)), role: "admin" }],
			"the agents lose their Admin there",
		);
	});

	it("goes with its place's removal, and with its agents' session's", async () => {
		const other = await space(store.pi, "Other");
		await elevate(project);
		await store.elevate({ workspace: other, party: agentsOf(s1), until: NO_TIME, by: MARIO }, context);
		await store.removeWorkspace({ workspace: other }, context);
		// The removal's clear runs after its cut, in the background.
		await eventually(
			() => store.elevationsAt(other, context),
			(rows) => rows.length === 0,
		);
		await store.removeWorkspace({ workspace: s1 }, context);
		await eventually(
			() => store.elevationsAt(project, context),
			(rows) => rows.length === 0,
		);
	});
});
