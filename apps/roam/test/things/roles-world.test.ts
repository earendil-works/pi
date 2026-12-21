// Roles in the World (ERNDL-1503 step 2; target §11, §14): a caller's role at a place is memoized where kept, and a
// role row at P walks again only the holders of its party at and below P, each told only when its rung changed (the
// cost counted: `WORLD_ROLE_WALKS`); Private stops rows from above but an Admin's (an owner's at Pi too, live as the
// owner flag and its row come and go); a row for a session's agents outside their session makes the session Private in
// the same commit (the setup agent's case); a session's agents hold a workspace's things list by their own rung, as a
// person does; a None row on a thing takes its party out from every side, through a place below too (an Admin row from
// above still passes it); a quiet place (nothing from above shown) hides every thing from above, override kinds' too,
// and a hidden override thing may be shown again, the nearest shown one in effect (things-decisions 228). Who wins' own
// table: `role-at.test.ts`; rule (c): `thing-rung.test.ts`; the share list and the management listing:
// `list-objects.test.ts`; inert paths: `presence-paths.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	NO_KIND,
	type Party,
	type PiRoamPrincipal,
	type Reference,
	type Source,
	sessionOf,
	type ThingId,
	type ThingListRow,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { WORLD_ROLE_WALKS } from "../../src/things/access-rules.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { managedByKey, sourceKey } from "../../src/things/contract.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { Board, Defaults, TestArea, Tools } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";
import { probe } from "./world-probe.ts";

const ADA = { kind: "person", person: ids.person("ada") } as const;
const BOB = { kind: "person", person: ids.person("bob") } as const;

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

describe("a role row's reach", () => {
	it("walks only its party's holders at and below its place, telling only those whose rung changed", async (t) => {
		const { world, write, put, count } = await probe(t);
		const place = (id: string) => ids.workspace(id);
		const below = { p: ["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7"], q: ["t0", "t1", "t2", "t3"] };
		await write((tx) => {
			put.line(tx, place("pi"));
			for (const container of ["p", "q"] as const) {
				put.line(tx, place(container), place("pi"));
				for (const leaf of below[container]) put.line(tx, place(leaf), place(container));
			}
			put.role(tx, place("pi"), ADA, "editor");
			put.role(tx, place("pi"), BOB, "editor");
		});
		const holds = new Map<string, ReturnType<typeof counting>>();
		for (const leaf of [...below.p, ...below.q]) {
			const held = counting();
			holds.set(leaf, held);
			await world.attach(place(leaf), ADA, held.observer);
		}
		const told = () => [...holds.entries()].filter(([, held]) => held.told > 0).map(([leaf]) => leaf);
		const walks = () => count(WORLD_ROLE_WALKS);
		// Ada a Participant at P: her rung changed at each place below P, nowhere else.
		let before = walks();
		await write((tx) => put.role(tx, place("p"), ADA, "participant"));
		assert.deepEqual(told(), below.p);
		assert.ok(walks() - before <= below.p.length + 1, `${walks() - before} walks for P's ${below.p.length} holders`);
		// A row for Bob, who holds nothing: nobody walked, nobody told.
		for (const held of holds.values()) held.told = 0;
		before = walks();
		await write((tx) => put.role(tx, place("p"), BOB, "viewer"));
		assert.deepEqual([told(), walks() - before], [[], 0]);
		// A row that leaves Ada's rung as it was (Editor at Q, as from Pi): walked there, nobody told.
		before = walks();
		await write((tx) => put.role(tx, place("q"), ADA, "editor"));
		assert.deepEqual(told(), []);
		assert.ok(walks() - before <= below.q.length + 1, `${walks() - before} walks for Q's ${below.q.length} holders`);
		// One leaf's own None row: that holder alone, told it is not present.
		await write((tx) => put.role(tx, place("s0"), ADA, "none"));
		assert.deepEqual(told(), ["s0"]);
	});

	it("memoizes a held caller's role: a commit reaching nothing of theirs walks nothing", async (t) => {
		const { world, write, put, count, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("p"), ids.workspace("pi"));
			put.role(tx, ids.workspace("pi"), ADA, "editor");
		});
		await world.attach(ids.workspace("p"), ADA, counting().observer);
		const before = count(WORLD_ROLE_WALKS);
		// Facts and a board: no role, no line deciding access.
		await write((tx) => {
			tx.update(tables.workspaces, { workspace: ids.workspace("p") }, { touchedAt: ids.epochMs(5) });
			put.board(tx, ids.thing("b"), ids.workspace("p"));
		});
		world.rules.roleAt(world.rules.who(ADA), ids.workspace("p"));
		assert.equal(count(WORLD_ROLE_WALKS) - before, 0);
	});

	// Astra 10, step 2 round 1: a row for Bob asked every list under its place, walking Ada's roles for each.
	it("asks only its party's lists of things below its place: another's walks nothing", async (t) => {
		const { world, write, put, count } = await probe(t);
		const p = ids.workspace("p");
		const leaves = Array.from({ length: 8 }, (_, i) => ids.workspace(`s${i}`));
		await write((tx) => {
			put.line(tx, p);
			put.role(tx, p, ADA, "editor");
			for (const leaf of leaves) {
				put.line(tx, leaf, p);
				const board = ids.thing(`b${leaf}`);
				put.board(tx, board, leaf);
				put.role(tx, board, ADA, "admin");
			}
		});
		const lists = leaves.map(() => counting());
		for (const [i, leaf] of leaves.entries())
			await world.attachList(
				{ list: "things", workspace: leaf, asker: ADA, kind: NO_KIND, from: "" },
				lists[i]!.observer,
			);
		let before = count(WORLD_ROLE_WALKS);
		await write((tx) => put.role(tx, p, BOB, "viewer"));
		assert.equal(count(WORLD_ROLE_WALKS) - before, 0, "Bob's row");
		// Ada's own row there asks hers: each told she is no longer present.
		before = count(WORLD_ROLE_WALKS);
		await write((tx) => put.role(tx, p, ADA, "none"));
		assert.ok(count(WORLD_ROLE_WALKS) - before > 0);
		assert.ok(lists.every((list) => list.told > 0));
	});

	// Astra 11, step 2 round 1: the role memos outlived the holds that kept them.
	it("keeps a role memo only while its workspace is kept: the last hold of a leaf takes it, a caller with none goes", async (t) => {
		const { world, write, put, count } = await probe(t);
		const [pi, s] = [ids.workspace("pi"), ids.workspace("s")];
		await write((tx) => {
			put.line(tx, pi);
			put.line(tx, s, pi);
			put.role(tx, s, ADA, "editor");
		});
		const view = (await world.attach(s, ADA, counting().observer))!;
		assert.ok(world.held().roles > 0);
		view.detach();
		// Pi holds workspaces: its memo may stay; the leaf's went with its hold.
		const before = count(WORLD_ROLE_WALKS);
		world.rules.roleAt(world.rules.who(ADA), s);
		assert.equal(count(WORLD_ROLE_WALKS) - before, 1, "a leaf held by nobody is walked again");
		await write((tx) => put.role(tx, pi, ADA, "viewer"));
		assert.equal(world.held().roles, 0, "every memo gone once nothing keeps it");
	});

	it("keeps a holder's role memo at a workspace only while it is kept; memoizes no role of a caller holding nothing", async (t) => {
		const { world, write, put } = await probe(t);
		const [pi, p, s, u] = [ids.workspace("pi"), ids.workspace("p"), ids.workspace("s"), ids.workspace("u")];
		await write((tx) => {
			put.line(tx, pi);
			put.line(tx, p, pi);
			put.line(tx, s, p);
			put.line(tx, u, p);
			put.role(tx, pi, ADA, "editor");
			put.role(tx, pi, BOB, "editor");
		});
		const atS = (await world.attach(s, ADA, counting().observer))!;
		const atU = (await world.attach(u, ADA, counting().observer))!;
		const held = world.held().roles;
		atS.detach();
		assert.equal(world.held().roles, held - 1, "S's memo went with its hold; Ada still holds U");
		// Bob holds nothing: asked, his roles are walked and kept nowhere.
		world.rules.roleAt(world.rules.who(BOB), u);
		assert.equal(world.held().roles, held - 1);
		atU.detach();
	});

	it("asks a group's members' lists of things when the group's row changes", async (t) => {
		const { world, write, put, tables } = await probe(t);
		const [pi, s] = [ids.workspace("pi"), ids.workspace("s")];
		const crew = ids.group("crew");
		await write((tx) => {
			put.line(tx, pi);
			put.line(tx, s, pi);
			put.board(tx, ids.thing("b"), s);
			tx.put(tables.groups, {
				group: crew,
				name: "Crew",
				managedBy: { kind: "people" },
				managedByKey: managedByKey({ kind: "people" }),
			});
			const source: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
			tx.put(tables.groupMembers, {
				group: crew,
				person: ADA.person,
				source,
				sourceKey: sourceKey(source),
				byKey: sourceKey(source),
			});
		});
		const list = counting();
		const held = (await world.attachList(
			{ list: "things", workspace: s, asker: ADA, kind: NO_KIND, from: "" },
			list.observer,
		))!;
		assert.deepEqual(held.value, []);
		await write((tx) => put.role(tx, pi, { kind: "group", group: crew }, "viewer"));
		assert.ok(list.told > 0, "Ada's list told through her group's row");
		held.detach();
	});
});

describe("Private", () => {
	it("stops rows from above but an Admin's; a row at the place itself counts", async (t) => {
		const { world, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("s"), ids.workspace("pi"), { private: true });
			put.role(tx, ids.workspace("pi"), ADA, "editor");
			put.role(tx, ids.workspace("pi"), BOB, "admin");
		});
		const at = (who: typeof ADA) => world.rules.roleAt(world.rules.who(who), ids.workspace("s")).role;
		assert.deepEqual([at(ADA), at(BOB)], ["none", "admin"]);
		await write((tx) => put.role(tx, ids.workspace("s"), ADA, "viewer"));
		assert.equal(at(ADA), "viewer");
	});
});

describe("through the store", () => {
	const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
	let w: World;
	let store: Reference<typeof ThingsStore>;
	let pi: WorkspaceId;
	afterEach(() => w.close(context));

	async function open() {
		({ w } = await worldWithEngine(context));
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	}

	const plain = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
	const make = (workspace: WorkspaceId, name: string, kind = Board.name) =>
		store.make({ kind, workspace, name, input: {}, by: BY }, context);
	const role = (
		workspace: WorkspaceId,
		party: Party,
		given: "none" | "viewer" | "editor" | "admin",
		thing?: ThingId,
	) =>
		store.setRole(
			{ workspace, ...(thing === undefined ? {} : { thing }), party, role: given, source: BY, by: BY },
			context,
		);
	const isPrivate = async (workspace: WorkspaceId) =>
		(await store.workspaces.one.page({ workspace }, 1, context)).items[0]!.private;

	/** `principal`'s things list at `workspace` (kept order: nearest last). */
	function listed(principal: PiRoamPrincipal, workspace: WorkspaceId): Promise<readonly ThingListRow[]> {
		return w.host.root(
			async (ctx: Ctx<PiRoamPrincipal>) => {
				const ref = await ctx.get(ThingsList, { workspace, kind: NO_KIND, from: "" }, { readyTimeout: 500 });
				(await ref.list.watch(ctx)).start(async () => {});
				await until(ref.list, (list) => list !== undefined, within("the list", ctx));
				return ref.list.value.rows as readonly ThingListRow[];
			},
			context,
			{ principal },
		);
	}

	it("lets a person made an owner through every Private place, live, and not once the flag is taken", async () => {
		await open();
		const secret = await plain(pi, "Secret");
		await store.setPrivate({ workspace: secret, private: true }, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		await store.setOwner({ person: kim, owner: true }, context);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: secret }, { readyTimeout: 500 });
				assert.equal(ref.info.value.present, true, "an owner's Admin row at Pi passes Private");
				await store.setOwner({ person: kim, owner: false }, context);
				await until(
					ref.state,
					(state) => state.kind === "failed" && state.cause.kind === "denied",
					within("the Private place denied", ctx),
				);
			},
			context,
			{ principal: { kind: "person", person: kim, name: "Kim" } },
		);
	});

	it("makes a session Private in the commit that gives its agents a row outside it (the setup agent)", async () => {
		await open();
		const team = await plain(pi, "Team");
		const setup = await plain(pi, "Setup");
		const agents: Party = { kind: "agent", session: sessionOf(setup) };
		assert.equal(await isPrivate(setup), false);
		// A row in its own session leaves it as it is.
		await role(setup, agents, "editor");
		assert.equal(await isPrivate(setup), false);
		// Admin at Pi (the setup agent's): Private, so nobody but Admins from above drives it.
		await role(pi, agents, "admin");
		assert.equal(await isPrivate(setup), true);
		assert.equal(await isPrivate(team), false);
	});

	it("lets a session's agents hold a things list by their own rung, as a person", async () => {
		await open();
		const session = await plain(pi, "Session");
		const agents: Party = { kind: "agent", session: sessionOf(session) };
		await role(session, agents, "editor");
		const above = await make(pi, "From above");
		const here = await make(session, "Here");
		const closed = await make(session, "Closed");
		await role(session, agents, "none", closed);
		const worker: PiRoamPrincipal = { kind: "worker", session: sessionOf(session) };
		assert.deepEqual(
			(await listed(worker, session)).map(({ thing }) => thing),
			[above, here],
		);
	});

	it("takes a party out of a thing by a None row on it, at its place and through a place below; an Admin passes", async () => {
		await open();
		const p = await plain(pi, "P");
		const s = await plain(p, "S");
		const person = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const kim: Party = { kind: "person", person };
		const asKim: PiRoamPrincipal = { kind: "person", person, name: "Kim" };
		const group = await store.makeGroup({ name: "G", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group, person, source: BY }, context);
		const notebook = await make(p, "N");
		const other = await make(p, "Other");
		const things = async (at: WorkspaceId) => (await listed(asKim, at)).map(({ thing }) => thing).sort();
		await role(p, kim, "editor");
		assert.deepEqual([await things(p), await things(s)], [[notebook, other].sort(), [notebook, other].sort()]);
		// Her None row on N: out at P, and through S too (where her Editor gives Participant on things from above).
		await role(p, kim, "none", notebook);
		assert.deepEqual([await things(p), await things(s)], [[other], [other]]);
		// An Admin row from above passes it.
		await role(pi, kim, "admin");
		assert.ok((await things(s)).includes(notebook));
		// A group's None on N, Kim present only through that group: out from every side too.
		for (const at of [pi, p]) await store.unsetRole({ workspace: at, party: kim }, context);
		await store.unsetRole({ workspace: p, party: kim, thing: notebook }, context);
		await role(p, { kind: "group", group }, "editor");
		await role(p, { kind: "group", group }, "none", notebook);
		assert.deepEqual([await things(p), await things(s)], [[other], [other]]);
	});

	it("hides every thing from above in a quiet place, override kinds' too; a shown one applies, the nearest shown", async () => {
		await open();
		const p = await plain(pi, "P");
		const s = await plain(p, "S");
		const owner = await store.machineOwner({}, context);
		const asOwner: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
		const notes = await make(p, "Notes");
		const pisDefaults = await make(pi, "Pi's Defaults", Defaults.name);
		const tools = await make(pi, "Coding tools", Tools.name);
		await store.setDefaults({ workspace: s, showsThings: false }, context);
		// The owner holds Hide there: the hidden ones are rows of theirs too, marked hidden (Coding tools give people no
		// tick: no row).
		const shown = async () => (await listed(asOwner, s)).filter(({ hidden }) => !hidden).map(({ thing }) => thing);
		const hidden = async () =>
			(await listed(asOwner, s))
				.filter(({ hidden }) => hidden)
				.map(({ thing }) => thing)
				.sort();
		assert.deepEqual(await shown(), [], "nothing from above shows");
		assert.deepEqual(await hidden(), [notes, pisDefaults].sort());
		assert.ok(tools !== undefined);
		// Showing Pi's Defaults again (hiding one would bring back the one above; showing is choosing): allowed.
		await store.setSwitch({ workspace: s, item: { kind: "thing", thing: pisDefaults }, shown: true }, context);
		assert.deepEqual(await shown(), [pisDefaults]);
		// S's own (Override here): the nearest shown, last.
		const own = await make(s, "S's Defaults", Defaults.name);
		const defaults = (await listed(asOwner, s))
			.filter(({ kind, hidden }) => kind === Defaults.name && !hidden)
			.map(({ thing }) => thing);
		assert.deepEqual(defaults, [pisDefaults, own], "in effect: the last, the nearest");
	});
});
