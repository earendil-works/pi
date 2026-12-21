// The places a caller has a role in (`RolePlaces`, `role-places.ts`, kept by the World): a session's own agents have
// one row; an inherited role at `under` makes it the one root (its live subtree where the caller has a rung); a
// thing-only role gives no root; a Private place drops its part of a subtree and an explicit role beneath brings its
// place back; the roots below an `under` without a role come from the caller's places below it first, then the topmost
// (P › Q Private › R); a change of the caller's groups, of role rows, a rename or a move in, out of or above a root's
// subtree keeps the held rows as a fresh read has them (every path patched); `kind` filters, `containers` keeps the
// places of a kind holding workspaces (live as a kind is uninstalled and comes back), and `makes` keeps the
// places the caller may make a kind in (an inherited role's too); rows by key. Cost in
// three parts, counted apart: 201 grants read and only R's subtree under Q; a role change at P builds P's rows again,
// never an unchanged root Q's. With `activity` each row carries its made, touched and attention, patched as a listed
// row's facts change; a view without it is told nothing by them. Through the object: admitted while the caller is present or inert at `under`, denied
// when their last presence there goes, admitted again with it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	editor,
	type FollowObserver,
	obj,
	type Party,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Role,
	type RolePlaceRow,
	RolePlaces,
	type Source,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { managedByKey, partyKey, sourceKey } from "../../src/things/contract.ts";
import type { PathAsker } from "../../src/things/presence-paths.ts";
import { ROLE_PLACES_GRANTS, ROLE_PLACES_LINES, ROLE_PLACES_PATHS } from "../../src/things/role-places.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { Board, TestArea, TestLeaf } from "./kinds.ts";
import { type World, world } from "./world.ts";
import { type ProbeKinds, probe, probeKinds } from "./world-probe.ts";

const ADA = { kind: "person", person: ids.person("ada") } as const;

/** A second workspace kind holding workspaces, of a plugin that can go (its uninstall's case). */
const Room = plugin("test").workspace("room", { leaf: false, make: { atLeast: editor }, input: obj({}) });
const id = (text: string) => ids.workspace(text);

/** A row as compared: where, its rung, its path's ids and names. */
const shown = ({ workspace, role, path }: RolePlaceRow) =>
	`${workspace}:${role} ${path.map((step) => `${step.workspace}=${step.name}`).join("/")}`;

/**
 * A probe with lines put by `tree` (`[child, parent]`, parents first; `private` marked with a `!`) and helpers:
 * `held` attaches a `RolePlaces` for `asker` at or below `under` and answers its rows now (as told last) and its
 * detach; `fresh` reads them from a new view.
 */
async function places(t: TestContext, tree: readonly [string, string][], more: ProbeKinds = probeKinds([TestLeaf])) {
	const p = await probe(t, more);
	await p.write((tx) => {
		p.put.line(tx, id("pi"));
		for (const [child, parent] of tree) {
			const own = child.replace("!", "");
			p.put.line(tx, id(own), id(parent), { private: child.endsWith("!") });
		}
	});
	const role = (at: string, party: Party, given: Role) => p.write((tx) => p.put.role(tx, id(at), party, given));
	const unset = (at: string, party: Party) =>
		p.write((tx) => tx.delete(p.tables.roles, { at: id(at), partyKey: partyKey(party) }));
	async function held(
		under: string,
		asker: PathAsker = ADA,
		filter: {
			readonly kind?: string;
			readonly containers?: true;
			readonly makes?: string;
			readonly activity?: true;
		} = {},
	) {
		let rows: readonly RolePlaceRow[] = [];
		const observer = {
			advance: (call: { readonly kind: string; readonly value?: unknown }) => {
				if (call.kind === "value") rows = call.value as readonly RolePlaceRow[];
			},
			end: () => {},
		} as FollowObserver<unknown>;
		const attached = (await p.world.attachRolePlaces(
			{
				under: id(under),
				asker,
				kind: filter.kind === undefined ? undefined : ids.kind(filter.kind),
				containers: filter.containers === true,
				makes: filter.makes === undefined ? undefined : ids.kind(filter.makes),
				activity: filter.activity === true,
			},
			observer,
		))!;
		rows = attached.value;
		return { rows: () => rows.map(shown), raw: () => rows, detach: attached.detach };
	}
	async function fresh(under: string, asker: PathAsker = ADA) {
		const view = await held(under, asker);
		const rows = view.rows();
		view.detach();
		return rows;
	}
	return { ...p, role, unset, held, fresh };
}

describe("RolePlaces' rows", () => {
	it("are a session's own agents' one row, their session, with its path", async (t) => {
		const { role, fresh } = await places(t, [
			["w", "pi"],
			["s", "w"],
		]);
		const agents = { kind: "agent", session: sessionOf(id("s")) } as const;
		await role("s", agents, "editor");
		assert.deepEqual(await fresh("pi", agents), ["s:editor pi=pi/w=w/s=s"]);
	});

	it("are `under` and its live subtree for an inherited role there, never what is above it", async (t) => {
		const { role, fresh } = await places(t, [
			["p", "pi"],
			["q", "p"],
			["q1", "q"],
			["q2", "q1"],
		]);
		await role("p", ADA, "admin");
		assert.deepEqual(await fresh("q"), [
			"q:admin pi=pi/p=p/q=q",
			"q1:admin pi=pi/p=p/q=q/q1=q1",
			"q2:admin pi=pi/p=p/q=q/q1=q1/q2=q2",
		]);
	});

	it("have no root from a role on a thing alone", async (t) => {
		const { write, put, fresh } = await places(t, [["w", "pi"]]);
		await write((tx) => {
			put.board(tx, ids.thing("b"), id("w"));
			put.role(tx, ids.thing("b"), ADA, "editor");
		});
		assert.deepEqual(await fresh("pi"), []);
	});

	it("leave out a Private place without a role there, and bring back an explicit role beneath it", async (t) => {
		const { role, fresh } = await places(t, [
			["p", "pi"],
			["x!", "p"],
			["y", "x"],
			["z", "y"],
			["x2", "p"],
		]);
		await role("p", ADA, "editor");
		await role("y", ADA, "viewer");
		assert.deepEqual(await fresh("pi"), [
			"p:editor pi=pi/p=p",
			"x2:editor pi=pi/p=p/x2=x2",
			"y:viewer pi=pi/p=p/x=x/y=y",
			"z:viewer pi=pi/p=p/x=x/y=y/z=z",
		]);
	});

	it("take their roots below an `under` without a role from the places first: P › Q Private › R", async (t) => {
		const { role, unset, held } = await places(t, [
			["p", "pi"],
			["q!", "p"],
			["r", "q"],
			["r1", "r"],
		]);
		await role("p", ADA, "editor");
		await role("r", ADA, "editor");
		const view = await held("q");
		assert.deepEqual(view.rows(), ["r:editor pi=pi/p=p/q=q/r=r", "r1:editor pi=pi/p=p/q=q/r=r/r1=r1"]);
		// R's row unset: nothing of Ada's left at or below Q; set again: R back.
		await unset("r", ADA);
		assert.deepEqual(view.rows(), []);
		await role("r", ADA, "editor");
		assert.deepEqual(view.rows(), ["r:editor pi=pi/p=p/q=q/r=r", "r1:editor pi=pi/p=p/q=q/r=r/r1=r1"]);
		view.detach();
	});

	it("filter by kind, ordered by key", async (t) => {
		const { role, write, put, held } = await places(t, [["b", "pi"]]);
		await write((tx) => {
			put.line(tx, id("a"), id("pi"), { kind: TestLeaf.name });
			put.line(tx, id("c"), id("b"), { kind: TestLeaf.name });
		});
		await role("pi", ADA, "viewer");
		const all = await held("pi");
		assert.deepEqual(
			all.rows().map((row) => row.split(":")[0]),
			["a", "b", "c", "pi"],
		);
		const leaves = await held("pi", ADA, { kind: TestLeaf.name });
		assert.deepEqual(leaves.rows(), ["a:viewer pi=pi/a=a", "c:viewer pi=pi/b=b/c=c"]);
		all.detach();
		leaves.detach();
	});

	it("with `makes`, keep only the places the caller may make that kind in, an inherited role's too", async (t) => {
		const { role, held } = await places(t, [
			["p", "pi"],
			["q", "p"],
			["r", "pi"],
		]);
		// Editor at p (and so at q, inherited) may make a board (at least Editor); a Viewer at r may not.
		await role("p", ADA, "editor");
		await role("r", ADA, "viewer");
		const makers = await held("pi", ADA, { makes: Board.name });
		assert.deepEqual(makers.rows(), ["p:editor pi=pi/p=p", "q:editor pi=pi/p=p/q=q"]);
		const all = await held("pi");
		assert.deepEqual(
			all.rows().map((row) => row.split(":")[0]),
			["p", "q", "r"],
		);
		makers.detach();
		all.detach();
	});
});

describe("RolePlaces, held", () => {
	it("follows a group's removal, renames and moves in, out of and above a root's subtree, every path patched", async (t) => {
		const { role, write, put, tables, held, fresh } = await places(t, [
			["g", "pi"],
			["h", "pi"],
			["top", "g"],
			["p", "top"],
			["a", "p"],
			["a1", "a"],
			["other", "top"],
		]);
		const crew = ids.group("crew");
		const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
		await write((tx) => {
			tx.put(tables.groups, {
				group: crew,
				name: "Crew",
				managedBy: { kind: "people" },
				managedByKey: managedByKey({ kind: "people" }),
			});
			tx.put(tables.groupMembers, {
				group: crew,
				person: ADA.person,
				source: by,
				sourceKey: sourceKey(by),
				byKey: sourceKey(by),
			});
		});
		await role("p", ADA, "editor");
		await role("other", { kind: "group", group: crew }, "viewer");
		const view = await held("top");
		const same = async (what: string) => assert.deepEqual(view.rows(), await fresh("top"), what);
		assert.deepEqual(view.rows().length, 4);
		const steps: [string, () => Promise<unknown>][] = [
			["a renamed", () => write((tx) => tx.update(tables.workspaces, { workspace: id("a") }, { name: "A" }))],
			[
				"under renamed",
				() => write((tx) => tx.update(tables.workspaces, { workspace: id("top") }, { name: "Top" })),
			],
			["Pi renamed", () => write((tx) => tx.update(tables.workspaces, { workspace: id("pi") }, { name: "Pi" }))],
			["a1 moved out of the root", () => write((tx) => put.move(tx, id("a1"), id("h")))],
			["a1 moved back in", () => write((tx) => put.move(tx, id("a1"), id("a")))],
			["an ancestor above under moved", () => write((tx) => put.move(tx, id("g"), id("h")))],
			[
				"out of the group",
				() =>
					write((tx) =>
						tx.delete(tables.groupMembers, { group: crew, person: ADA.person, sourceKey: sourceKey(by) }),
					),
			],
		];
		for (const [what, step] of steps) {
			await step();
			await same(what);
		}
		assert.ok(view.rows().every((row) => !row.startsWith("other:")));
		assert.ok(view.rows().every((row) => row.includes("pi=Pi/h=h/g=g/top=Top")));
		view.detach();
	});

	it("reads 201 grants and only R's subtree under Q; a role change at P builds P's rows again, never Q's", async (t) => {
		const unrelated = Array.from({ length: 200 }, (_, i) => `u${i}`);
		const { role, held, count } = await places(t, [
			["p", "pi"],
			["p1", "p"],
			["q", "pi"],
			["q1", "q"],
			["q2", "q1"],
			["r", "q"],
			["r1", "r"],
			...unrelated.flatMap((u): [string, string][] => [
				[u, "pi"],
				[`${u}x`, u],
			]),
		]);
		await role("r", ADA, "viewer");
		for (const u of unrelated) await role(u, ADA, "viewer");
		const counted = () => [ROLE_PLACES_GRANTS, ROLE_PLACES_LINES, ROLE_PLACES_PATHS].map((name) => count(name));
		let before = counted();
		const underQ = await held("q");
		const [grants, lines] = counted().map((n, i) => n - before[i]!);
		assert.deepEqual([grants, lines], [201, 2], "201 grants read, R's two lines");
		assert.deepEqual(underQ.rows(), ["r:viewer pi=pi/q=q/r=r", "r1:viewer pi=pi/q=q/r=r/r1=r1"]);
		underQ.detach();
		// Two roots under Pi, P and Q: a role change at P builds P's two lines again, none of Q's four.
		await role("p", ADA, "editor");
		await role("q", ADA, "viewer");
		const underPi = await held("pi");
		before = counted();
		await role("p", ADA, "viewer");
		const [, rebuilt] = counted().map((n, i) => n - before[i]!);
		assert.equal(rebuilt, 2, "P's lines only");
		assert.ok(underPi.rows().includes("p:viewer pi=pi/p=p"));
		underPi.detach();
	});

	it("keeps a workspace moved out of one root to become a root of its own, whichever root is built first", async (t) => {
		const { role, write, put, held } = await places(t, [
			["p", "pi"],
			["a", "p"],
			["a1", "a"],
		]);
		await role("p", ADA, "editor");
		await role("a", ADA, "viewer");
		const view = await held("pi");
		assert.deepEqual(view.rows(), ["a:viewer pi=pi/p=p/a=a", "a1:viewer pi=pi/p=p/a=a/a1=a1", "p:editor pi=pi/p=p"]);
		// A sorts before P: built first, then P built again (it lost A).
		await write((tx) => put.move(tx, id("a"), id("pi")));
		assert.deepEqual(view.rows(), ["a:viewer pi=pi/a=a", "a1:viewer pi=pi/a=a/a1=a1", "p:editor pi=pi/p=p"]);
		view.detach();
	});

	it("counts every role row of the caller's read as a grant, a thing's too: one place and 200 things, 201", async (t) => {
		const { role, write, put, held, count } = await places(t, [["a", "pi"]]);
		await role("a", ADA, "viewer");
		await write((tx) => {
			for (let i = 0; i < 200; i++) {
				const thing = ids.thing(`b${i}`);
				put.board(tx, thing, id("a"));
				put.role(tx, thing, ADA, "editor");
			}
		});
		const before = count(ROLE_PLACES_GRANTS);
		const view = await held("pi");
		assert.equal(count(ROLE_PLACES_GRANTS) - before, 201);
		assert.deepEqual(view.rows(), ["a:viewer pi=pi/a=a"]);
		view.detach();
	});

	it("patches a rename inside a root on the rows below it only: 200 siblings' paths untouched", async (t) => {
		const siblings = Array.from({ length: 200 }, (_, i): [string, string] => [`o${i}`, "pi"]);
		const { role, write, tables, held, count } = await places(t, [["x", "pi"], ["x1", "x"], ...siblings]);
		await role("pi", ADA, "viewer");
		const view = await held("pi");
		const before = count(ROLE_PLACES_PATHS);
		// Counting rebuilt paths alone misses scanning all the other rows to choose which paths to patch.
		const sibling = view.raw().find((row) => row.workspace === id("o0"))!;
		const original = sibling.path;
		let reads = 0;
		Object.defineProperty(sibling, "path", {
			get: () => {
				reads++;
				return original;
			},
		});
		await write((tx) => tx.update(tables.workspaces, { workspace: id("x") }, { name: "X" }));
		assert.equal(reads, 0, "an unrelated sibling's path was inspected");
		// X's own row and X1's: two paths of two and three steps.
		assert.equal(count(ROLE_PLACES_PATHS) - before, 5);
		assert.ok(view.rows().includes("x1:viewer pi=pi/x=X/x1=x1"));
		view.detach();
	});

	it("with `makes`, follows a workspace kind's uninstall and its return without a line or role change (page audit)", async (t) => {
		const kinds: { -readonly [K in keyof ProbeKinds]: ProbeKinds[K] } = probeKinds([TestLeaf, Room]);
		const { role, write, put, held, world: engine } = await places(t, [["p", "pi"]], kinds);
		await write((tx) => put.line(tx, id("r"), id("pi"), { kind: Room.name }));
		await role("p", ADA, "editor");
		await role("r", ADA, "editor");
		// Where a session-shaped leaf may be made: a place of a kind holding workspaces.
		const makers = await held("pi", ADA, { makes: TestLeaf.name });
		const rows = () => makers.rows().map((row) => row.split(":")[0]);
		assert.deepEqual(rows(), ["p", "r"]);
		// The room kind's plugin gone: a room is no kind holding workspaces any more, as a fresh read says.
		const installed = kinds.catalog;
		kinds.catalog = probeKinds([TestLeaf]).catalog;
		engine.catalogChanged([]);
		assert.deepEqual(rows(), ["p"], "a room holds no workspaces once its kind is gone");
		const fresh = await held("pi", ADA, { makes: TestLeaf.name });
		assert.deepEqual(fresh.rows(), makers.rows());
		fresh.detach();
		kinds.catalog = installed;
		engine.catalogChanged([]);
		assert.deepEqual(rows(), ["p", "r"]);
		makers.detach();
	});

	// Page audit round 2 (base-things M2, auth-small-2 M2): the page made a kinds set from its catalog; the server
	// decides.
	it("with `containers`, keeps the places of a kind holding workspaces, live as a kind is uninstalled and comes back", async (t) => {
		const kinds: { -readonly [K in keyof ProbeKinds]: ProbeKinds[K] } = probeKinds([TestLeaf, Room]);
		const { role, write, put, held, world: engine } = await places(t, [["p", "pi"]], kinds);
		await write((tx) => {
			put.line(tx, id("r"), id("pi"), { kind: Room.name });
			put.line(tx, id("s"), id("p"), { kind: TestLeaf.name });
		});
		await role("pi", ADA, "viewer");
		const containers = await held("pi", ADA, { containers: true });
		const rows = () => containers.rows().map((row) => row.split(":")[0]);
		assert.deepEqual(rows(), ["p", "pi", "r"], "the leaf left out");
		const installed = kinds.catalog;
		kinds.catalog = probeKinds([TestLeaf]).catalog;
		engine.catalogChanged([]);
		assert.deepEqual(rows(), ["p", "pi"], "a room is no container once its kind is gone");
		kinds.catalog = installed;
		engine.catalogChanged([]);
		assert.deepEqual(rows(), ["p", "pi", "r"], "the room back with its kind");
		containers.detach();
	});

	// Astra, base59 M1 recheck: the catalog's rebuild built each root from the line its roots were found with, so a root
	// renamed since went back to its old name in every row.
	it("with `makes`, keeps a root's rename across a workspace kind's uninstall and return", async (t) => {
		const kinds: { -readonly [K in keyof ProbeKinds]: ProbeKinds[K] } = probeKinds([TestLeaf, Room]);
		const {
			world: engine,
			held,
			write,
			tables,
			role,
		} = await places(
			t,
			[
				["p", "pi"],
				["child", "p"],
			],
			kinds,
		);
		await role("p", ADA, "editor");
		const makers = await held("pi", ADA, { makes: TestLeaf.name });
		await write((tx) => tx.update(tables.workspaces, { workspace: id("p") }, { name: "Renamed", sort: "renamed" }));
		const renamed = makers.rows();
		assert.ok(renamed.length === 2 && renamed.every((row) => row.includes("p=Renamed")));
		const installed = kinds.catalog;
		kinds.catalog = probeKinds([TestLeaf]).catalog;
		engine.catalogChanged([]);
		const uninstalled = makers.rows();
		kinds.catalog = installed;
		engine.catalogChanged([]);
		const fresh = await held("pi", ADA, { makes: TestLeaf.name });
		try {
			assert.deepEqual(fresh.rows(), renamed);
			assert.deepEqual(
				[uninstalled, makers.rows()],
				[renamed, renamed],
				"a root's rename kept across the catalog's change",
			);
		} finally {
			fresh.detach();
			makers.detach();
		}
	});

	// Astra, base59 M1 review: the catalog's rebuild went through a role change at every root, which read every grant of
	// the caller and compared each root with every other (16,510 comparisons for 128 roots).
	it("builds each root's rows once at a catalog change, reading no grant: 128 roots, 128 lines", async (t) => {
		const roots = Array.from({ length: 128 }, (_, i) => `r${i}`);
		const {
			write,
			put,
			held,
			count,
			world: engine,
		} = await places(
			t,
			roots.map((root): [string, string] => [root, "pi"]),
		);
		await write((tx) => {
			for (const root of roots) put.role(tx, id(root), ADA, "editor");
		});
		const makers = await held("pi", ADA, { makes: TestLeaf.name });
		assert.equal(makers.rows().length, 128);
		const counted = () => [ROLE_PLACES_GRANTS, ROLE_PLACES_LINES].map((name) => count(name));
		const before = counted();
		engine.kindsChanged();
		assert.deepEqual(
			counted().map((n, i) => n - before[i]!),
			[0, 128],
			"no grant read, each root's line once",
		);
		assert.equal(makers.rows().length, 128);
		makers.detach();
	});

	it("is let go of whole: nothing filed or held after its detach", async (t) => {
		const { role, held, world: engine } = await places(t, [["p", "pi"]]);
		await role("p", ADA, "editor");
		const view = await held("pi");
		view.detach();
		const { views, watched } = engine.held();
		assert.deepEqual([views, watched], [0, 0]);
	});
});

describe("RolePlaces with activity", () => {
	it("carry each row's made, touched and attention; patch a listed row as its facts change, live", async (t) => {
		const { role, write, tables, held } = await places(t, [
			["w", "pi"],
			["s", "w"],
		]);
		await role("w", ADA, "editor");
		const view = await held("w", ADA, { activity: true });
		const activity = () =>
			view.raw().map((row) => `${row.workspace}:${row.activity?.touchedAt}:${row.activity?.attention}`);
		assert.deepEqual(activity(), ["s:0:none", "w:0:none"], "rows with activity");
		const working = { touchedAt: ids.epochMs(5), attention: "working" };
		await write((tx) => tx.update(tables.workspaces, { workspace: id("s") }, working));
		assert.deepEqual(activity(), ["s:5:working", "w:0:none"], "a row's facts patched");
		assert.deepEqual(
			view.raw().map((row) => row.activity?.madeAt),
			[0, 0],
		);
		view.detach();
	});

	it("leave a view without activity untold by a turn's facts: no activity on its rows", async (t) => {
		const { role, write, tables, held } = await places(t, [
			["w", "pi"],
			["s", "w"],
		]);
		await role("w", ADA, "editor");
		const view = await held("w");
		const before = view.raw();
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: id("s") }, { touchedAt: ids.epochMs(5), attention: "working" }),
		);
		assert.ok(view.raw() === before, "nothing told");
		assert.ok(
			before.every((row) => row.activity === undefined),
			"rows carry no activity unasked",
		);
		view.detach();
	});
});

describe("RolePlaces, the object", () => {
	const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
	let w: World;
	let store: Reference<typeof ThingsStore>;
	let pi: WorkspaceId;

	beforeEach(async () => {
		w = await world(context);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	});

	afterEach(() => w.close(context));

	const plain = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

	it("is admitted while the caller is present or inert at `under`, denied when the last presence goes, back with it", async () => {
		const p = await plain(pi, "P");
		const q = await plain(p, "Q");
		await store.setPrivate({ workspace: q, private: true }, context);
		const r = await plain(q, "R");
		const person = await store.createPerson({ name: "Ann", madeBy: BY }, context);
		const ann: Party = { kind: "person", person };
		const principal: PiRoamPrincipal = { kind: "person", person, name: "Ann" };
		const give = (at: WorkspaceId) =>
			store.setRole({ workspace: at, party: ann, role: "editor", source: BY, by: BY }, context);
		await give(p);
		await give(r);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(
					RolePlaces,
					{ under: q, kind: "", containers: false, makes: "", activity: false },
					{ readyTimeout: 500 },
				);
				(await ref.list.watch(ctx)).start(async () => {});
				const names = () => (ref.list.value?.rows ?? []).map(({ name, role }) => `${name}:${role}`);
				await until(ref.list, (list) => list !== undefined, within("the list", ctx));
				assert.deepEqual(names(), ["R:editor"]);
				await store.unsetRole({ workspace: r, party: ann }, context);
				await until(ref.state, (state) => state.kind === "failed", within("denied", ctx));
				await give(r);
				await until(ref.state, (state) => state.kind === "live", within("admitted again", ctx));
				await until(ref.list, () => names().length === 1, within("R back", ctx));
				// R archived: no presence at or below Q; restored: back.
				await store.setArchived({ parent: q, workspace: r, archived: true }, context);
				await until(ref.state, (state) => state.kind === "failed", within("denied by the archive", ctx));
				await store.setArchived({ parent: q, workspace: r, archived: false }, context);
				await until(ref.state, (state) => state.kind === "live", within("restored", ctx));
			},
			context,
			{ principal },
		);
		// Pi itself, for a person present only below it: inert there, admitted.
		const rows = await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(
					RolePlaces,
					{ under: ids.workspace(""), kind: "", containers: false, makes: "", activity: false },
					{ readyTimeout: 500 },
				);
				(await ref.list.watch(ctx)).start(async () => {});
				await until(ref.list, (list) => list !== undefined, within("the list", ctx));
				return ref.list.value!.rows.map(({ name }) => name).sort();
			},
			context,
			{ principal },
		);
		assert.deepEqual(rows, ["P", "R"]);
	});
});
