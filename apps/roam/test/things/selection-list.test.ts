// A registered Selection as a page or server code lists it (`selection-list.ts`, `SelectionList`; target §14,
// "Selections"): a person present in its workspace holds a registered Selection by name, one of things too, holding what
// they may see and following what they are given and lose (an unknown name, a caller not present and an agent are
// denied; which things: `selection-people.test.ts`); the server holds any registered one anywhere
// (also under Pi), sees every row, lines and things, with no marks, and is denied an unknown name until a plugin
// registers it; a `screen` names no viewer; its rows carry the order as their own fields and every mark the viewer has
// on them, the place key naming only the workspaces its viewer is present in; a time window lists what was touched
// within it (its aging is the World's, `world-views.test.ts`); screens with equal params share one World view, another
// viewer reads its own; a registration changed rebuilds its views, one gone holds nothing; a list's kept end is
// restored exactly after its objects restart, a mark and a rename having crossed it; a viewer's place keys and mark
// copies go with its last view.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	bool,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	foldName,
	isChordError,
	marked,
	type OrderedValueCall,
	type Party,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	type Selection,
	SelectionList,
	type SelectionRow,
	type Source,
	sessionOf,
	type ThingOrWorkspaceId,
	touchedWithin,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { asWorkspace } from "../../src/things/contract.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as Engine } from "../../src/things/world.ts";
import type { Ref } from "../../src/things/world-view.ts";
import { eventually } from "../until.ts";
import { Board, TestArea, TestSession } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const VIEWS_PLUGIN = ids.plugin("roam-test-world-views");
const Pinned = testNames.mark("pinned", bool(), false);

/** The sessions right in a workspace, newest first. */
const Newest = testNames.selection("newest", {
	kinds: [TestSession],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** The sessions right in a workspace touched within the last hour, newest first. */
const Recent = testNames.selection("recent", {
	kinds: [TestSession],
	depth: "here",
	where: touchedWithin(HOUR),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The sessions anywhere below, grouped by where they are, pinned first, then by name. */
const ByPlace = testNames.selection("by-place", {
	kinds: [TestSession],
	depth: "everything",
	group: "where",
	sort: [
		{ by: "mark", mark: Pinned.name, dir: "desc" },
		{ by: "name", dir: "asc" },
	],
});

/** Everything below, workspaces and things. */
const Everything = testNames.selection("everything", { kinds: "all", depth: "below", sort: [] });

/** Everything below, inside sessions too, grouped and ordered by where it is. */
const Placed = testNames.selection("placed", {
	kinds: "all",
	depth: "everything",
	group: "where",
	sort: [{ by: "where", dir: "asc" }],
});

/** The sessions right in a workspace the viewer pinned, newest first. */
const PinnedOnes = testNames.selection("pinned-ones", {
	kinds: [TestSession],
	depth: "here",
	where: marked(Pinned, true),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The sessions right in a workspace the viewer did not pin, newest first. */
const Unpinned = testNames.selection("unpinned", {
	kinds: [TestSession],
	depth: "here",
	where: marked(Pinned, false),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** A Selection the views plugin registers only after a reload. */
const Late = testNames.selection("late", { kinds: [TestSession], depth: "here", sort: [] });

/** What the views plugin registers at the start. */
const VIEWS = [Newest, Recent, ByPlace, Everything, Placed, PinnedOnes, Unpinned];

/** The server as a principal. */
const SERVER: PiRoamPrincipal = { kind: "server" };

/** The test plugin registering `views` (and the pin mark). */
const viewsPlugin = (views: readonly Selection[]): PluginFacet<PiRoamPrincipal> => ({
	name: VIEWS_PLUGIN,
	facet: defineFacet((host) => {
		serveMarks(host, [Pinned]);
		serveSelections(host, views);
	}),
});

let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context, [viewsPlugin(VIEWS)]));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A session named `name` in `parent`, touched at `at`. */
async function session(parent: WorkspaceId, name: string, at: number) {
	const id = await store.makeWorkspace(
		{ kind: TestSession.name, workspace: parent, name, input: {}, by: BY },
		context,
	);
	await store.setFacts({ kind: TestSession.name, row: id, touchedAt: ids.epochMs(at) }, context);
	return id;
}

/** A person put into each of `workspaces`: their principal and party. */
async function person(name: string, ...workspaces: WorkspaceId[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const workspace of workspaces)
		await store.setRole({ workspace, party, role: "editor", source: BY, by: BY }, context);
	const principal: PiRoamPrincipal = { kind: "person", person: id, name };
	return { id, party, principal };
}

/** A screen's `SelectionList` as a page holds it: its rows now, every page loaded. */
type Held = {
	readonly ref: Reference<typeof SelectionList>;
	rows(): readonly SelectionRow[];
	all(): Promise<SelectionRow[]>;
};

/** Runs `fn` as `principal` holding Selection `selection` under `workspace` on screen `screen`, its list followed. */
function holding(
	principal: PiRoamPrincipal,
	{ selection, workspace, screen = "screen" }: { selection: string; workspace: WorkspaceId; screen?: string },
	fn: (held: Held, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(SelectionList, { screen, selection, workspace }, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list !== undefined, within("the first page", ctx));
			const rows = () => ref.list.value.rows;
			const all = async () => {
				while (ref.list.value.moreAfter) await ref.more(ctx);
				return [...rows()];
			};
			await fn({ ref, rows, all }, ctx);
		},
		context,
		{ principal },
	);
}

const names = (rows: readonly SelectionRow[]) => rows.map(({ name }) => name);

/** Whether `promise` was refused as denied (`forbidden`), its message's key `key`. */
async function denied(promise: Promise<unknown>, key: string): Promise<void> {
	await assert.rejects(
		promise,
		(error: unknown) => {
			const message = isChordError(error)
				? (error.details as { message?: { key?: string } } | undefined)
				: undefined;
			return isChordError(error) && error.code === "forbidden" && message?.message?.key === key;
		},
		`refused with ${key}`,
	);
}

describe("who holds a World view", () => {
	it("admits a person present in its workspace; denies one not present, an unknown name, an agent", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob");
		await session(team, "One", 1);
		await session(team, "Two", 2);
		await holding(ann.principal, { selection: Newest.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()), ["Two", "One"]);
		});
		await denied(
			holding(bob.principal, { selection: Newest.name, workspace: team }, async () => {}),
			"notGiven",
		);
		await denied(
			holding(ann.principal, { selection: "test.none", workspace: team }, async () => {}),
			"selectionUnknown",
		);
		const own = await session(team, "Own", 3);
		await denied(
			holding(
				{ kind: "worker", session: sessionOf(own) },
				{ selection: Newest.name, workspace: own },
				async () => {},
			),
			"notGiven",
		);
	});

	it("gives a person the workspaces and things they may see, live, and ends with their presence", async () => {
		const team = await plain(pi, "Team");
		const vault = await plain(team, "Vault");
		const [ann, owner] = [await person("Ann", team), await store.machineOwner({}, context)];
		const board = (workspace: WorkspaceId, name: string) =>
			store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);
		await board(team, "open");
		const hidden = await board(vault, "hidden");
		await store.setPrivate({ workspace: vault, private: true }, context);
		const machineOwner: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
		await holding(machineOwner, { selection: Everything.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()).sort(), ["Vault", "hidden", "open"]);
		});
		await holding(ann.principal, { selection: Everything.name, workspace: team }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["open"]);
			const on = { workspace: vault, thing: hidden, party: ann.party };
			await store.setRole({ ...on, role: "viewer", source: BY, by: BY }, context);
			await until(held.ref.list, ({ rows }) => rows.length === 2, within("the thing given", ctx));
			assert.deepEqual(names(held.rows()).sort(), ["hidden", "open"]);
			await store.unsetRole(on, context);
			await until(held.ref.list, ({ rows }) => rows.length === 1, within("the thing taken", ctx));
			assert.deepEqual(names(held.rows()), ["open"]);
			await store.unsetRole({ workspace: team, party: ann.party }, context);
			await until(held.ref.state, ({ kind }) => kind === "failed", within("no longer present", ctx));
		});
	});
});

describe("a time window", () => {
	it("lists the rows touched within its window, not those before (measured from now)", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const now = Date.now();
		await session(team, "Old", now - 2 * HOUR);
		await session(team, "New", now - MINUTE);
		await holding(ann.principal, { selection: Recent.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()), ["New"]);
		});
	});
});

describe("who shares a World view", () => {
	it("screens with equal params share one World view, let go with the last; another viewer reads its own", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		for (let i = 0; i < 6; i++) await session(team, `S${i}`, 10 * i);
		await holding(ann.principal, { selection: Newest.name, workspace: team, screen: "one" }, async (one) => {
			await holding(ann.principal, { selection: Newest.name, workspace: team, screen: "two" }, async (two) => {
				assert.equal(engine.views.held().views, 1);
				assert.deepEqual(names(two.rows()), names(one.rows()));
				await holding(bob.principal, { selection: Newest.name, workspace: team, screen: "one" }, async (three) => {
					assert.equal(engine.views.held().views, 2);
					assert.deepEqual(names(three.rows()), names(one.rows()));
				});
			});
		});
		await eventually(
			() => engine.views.held().views,
			(views) => views === 0,
		);
	});
});

describe("the server's Selections", () => {
	it("admits the server everywhere: every matching row, lines and things, under a workspace and under Pi", async () => {
		const team = await plain(pi, "Team");
		const sub = await plain(team, "Sub");
		const one = await session(sub, "One", 1);
		await session(team, "Two", 2);
		await holding(SERVER, { selection: Newest.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()), ["Two"]);
		});
		await holding(SERVER, { selection: ByPlace.name, workspace: PI_WORKSPACE }, async (held) => {
			assert.deepEqual(names(held.rows()).sort(), ["One", "Two"]);
		});
		await holding(SERVER, { selection: Everything.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()).sort(), ["One", "Sub", "Two"]);
		});
		assert.ok(one);
	});

	it("gives the server no marks: a person's pin reaches it not, every mark at its fallback", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const a = await session(team, "A", 1);
		await session(team, "B", 2);
		await store.setMark({ person: ann.id, workspace: a, row: a, mark: Pinned.name, value: true }, context);
		await holding(ann.principal, { selection: PinnedOnes.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()), ["A"]);
		});
		await holding(SERVER, { selection: PinnedOnes.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()), []);
		});
		await holding(SERVER, { selection: Unpinned.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()), ["B", "A"]);
			assert.deepEqual(
				held.rows().map(({ marks }) => marks),
				[{}, {}],
			);
		});
	});

	it("denies the server an unknown name, and admits it once a plugin registers the name", async () => {
		const team = await plain(pi, "Team");
		await session(team, "A", 1);
		await denied(
			holding(SERVER, { selection: Late.name, workspace: team }, async () => {}),
			"selectionUnknown",
		);
		await w.reload(VIEWS_PLUGIN, context, viewsPlugin([...VIEWS, Late]).facet);
		await holding(SERVER, { selection: Late.name, workspace: team }, async (held) => {
			assert.deepEqual(names(held.rows()), ["A"]);
		});
	});

	it("names no viewer by its screen: a person sending the screen `server` still sees as themself", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await session(team, "Mine", 1);
		await session(other, "Not mine", 2);
		await holding(ann.principal, { selection: Newest.name, workspace: team, screen: "server" }, async (held) => {
			assert.deepEqual(names(held.rows()), ["Mine"]);
		});
		await denied(
			holding(ann.principal, { selection: Newest.name, workspace: other, screen: "server" }, async () => {}),
			"notGiven",
		);
	});

	it("reads Pi for a person holding PI_WORKSPACE: present in Pi, admitted; present below only, denied", async () => {
		const team = await plain(pi, "Team");
		const cy = await person("Cy", pi);
		const ann = await person("Ann", team);
		await session(team, "One", 1);
		await holding(cy.principal, { selection: ByPlace.name, workspace: PI_WORKSPACE }, async (held) => {
			assert.deepEqual(names(held.rows()), ["One"]);
		});
		await denied(
			holding(ann.principal, { selection: ByPlace.name, workspace: PI_WORKSPACE }, async () => {}),
			"notGiven",
		);
	});
});

describe("the order a row carries", () => {
	it("names in its place key the workspaces its viewer is present in, and tells of no other", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const sub = await plain(deploy, "Sub");
		const ann = await person("Ann", deploy);
		await session(sub, "Fix", 1);
		await holding(ann.principal, { selection: ByPlace.name, workspace: deploy }, async (held) => {
			const [row] = held.rows();
			assert.equal(row?.name, "Fix");
			// Deploy and Sub by their folded names, Deploy's own id after its name: Team above it is hidden from her.
			assert.equal(row?.g, [foldName("Deploy"), deploy, foldName("Sub")].join("\u0001"));
			assert.ok(!row?.g.includes("team") && !row?.g.includes(team));
			assert.deepEqual([row?.m1, row?.n1, row?.t], [false, 0, foldName("Fix")]);
		});
	});

	it("tells of no hidden place above the one a row is in, a workspace's or a thing's, as the viewer comes and goes between them", async () => {
		// Ann is present in Team and Desk; Outside between them and Vault below are Private, and she has a role on a session
		// and a thing in Vault alone.
		const team = await plain(pi, "Team");
		const outside = await plain(team, "Outside");
		const desk = await plain(outside, "Desk");
		const vault = await plain(desk, "Vault");
		for (const workspace of [outside, vault]) await store.setPrivate({ workspace, private: true }, context);
		const run = await session(vault, "Run", 1);
		const board = await store.make({ kind: Board.name, workspace: vault, name: "Board", input: {}, by: BY }, context);
		const ann = await person("Ann", team, desk, run);
		const role = { party: ann.party, role: "viewer", source: BY, by: BY } as const;
		await store.setRole({ ...role, workspace: vault, thing: board }, context);
		await holding(ann.principal, { selection: Placed.name, workspace: team }, async (held, ctx) => {
			const hidden = [outside, vault];
			/** Each row's order, checked to tell of no hidden place, nor its parent of one but its own. */
			const orders = () =>
				Object.fromEntries(
					held.rows().map(({ name, parent, g, t }) => {
						assert.deepEqual(
							hidden.filter((id) => `${g} ${t}`.includes(id)),
							[],
							`${name}'s order tells of a hidden place`,
						);
						return [name, { parent, g: g.split("\u0001"), t: t.split("\u0001") }];
					}),
				);
			const inDesk = ["team", "desk", desk];
			const present = {
				Desk: { parent: outside, g: ["team"], t: inDesk },
				Board: { parent: vault, g: inDesk, t: [...inDesk, "board"] },
				Run: { parent: vault, g: inDesk, t: [...inDesk, "run", run] },
			};
			assert.deepEqual(orders(), present);
			await store.unsetRole({ workspace: desk, party: ann.party }, context);
			await until(held.ref.list, ({ rows }) => rows.length === 2, within("out of Desk", ctx));
			assert.deepEqual(orders(), {
				Board: { parent: vault, g: ["team"], t: ["team", "board"] },
				Run: { parent: vault, g: ["team"], t: ["team", "run", run] },
			});
			await store.setRole({ ...role, workspace: desk }, context);
			await until(held.ref.list, ({ rows }) => rows.length === 3, within("back in Desk", ctx));
			assert.deepEqual(orders(), present);
		});
	});

	it("restores a list's kept end exactly after its objects restart, a mark and a rename having crossed it: no row missed or twice", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const idList: ThingOrWorkspaceId[] = [];
		for (let i = 0; i < 80; i++) idList.push(await session(team, `S${String(i).padStart(2, "0")}`, i));
		await holding(ann.principal, { selection: ByPlace.name, workspace: team }, async (held, ctx) => {
			assert.equal(held.rows().length, 50);
			// A row behind the end pinned (to the top), one inside renamed past it.
			// A workspace's own row is marked as seen in it.
			const pinned = idList[70]!;
			await store.setMark(
				{
					person: ann.id,
					workspace: ids.workspace(pinned),
					row: ids.thing(pinned),
					mark: Pinned.name,
					value: true,
				},
				context,
			);
			await store.renameWorkspace({ workspace: asWorkspace(idList[3]!), name: "Zz" }, context);
			await until(held.ref.list, (list) => list.rows[0]?.row === idList[70], within("the pin", ctx));
			// The things plugin reloaded: the list's objects restart and open through the end they kept.
			await w.reload("pi.things", ctx);
			await until(held.ref.state, (state) => state.kind === "live", within("live again", ctx));
			const all = await held.all();
			// The pinned one first, then by name: the renamed one last.
			const expected = [idList[70]!, ...idList.filter((_, i) => i !== 70 && i !== 3), idList[3]!];
			assert.deepEqual(
				all.map(({ row }) => row),
				expected,
			);
		});
	});
});

describe("a screen across its objects' restart", () => {
	it("keeps its rows and its window's end", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const idList: ThingOrWorkspaceId[] = [];
		const now = Date.now();
		// The first 10 touched before the window, the other 60 inside it.
		for (let i = 0; i < 70; i++)
			idList.push(
				await session(team, `S${String(i).padStart(2, "0")}`, i < 10 ? now - 2 * HOUR + i : now - HOUR / 2 + i),
			);
		await holding(ann.principal, { selection: Recent.name, workspace: team }, async (held, ctx) => {
			// The 60 inside the window, by activity, every page loaded.
			assert.equal((await held.all()).length, 60);
			// The things plugin reloaded: its objects start again with their params.
			await w.reload("pi.things", ctx);
			await until(held.ref.state, (state) => state.kind === "live", within("live again", ctx));
			await until(held.ref.list, (list) => list.rows.length === 60, within("the rows inside the window", ctx));
			assert.equal(held.ref.list.value.moreAfter, false);
			assert.deepEqual(
				held.rows().map(({ row }) => row),
				idList.slice(10).reverse(),
			);
		});
	});
});

describe("a registration that changes", () => {
	it("builds its views again with the new spec; one no longer registered holds nothing", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await session(team, "A", 1);
		await session(team, "B", 2);
		const calls: OrderedValueCall<Ref>[] = [];
		const hold = (await engine.attachView(
			{ selection: Newest.name, viewer: { kind: "person", person: ann.id }, workspace: team },
			{ advance: (call) => void calls.push(call), end: () => {} },
		))!;
		assert.deepEqual(
			hold.value.map((ref) => hold.project(ref).name),
			["B", "A"],
		);
		const oldest = testNames.selection("newest", {
			kinds: [TestSession],
			depth: "here",
			sort: [{ by: "touchedAt", dir: "asc" }],
		});
		await w.reload(
			VIEWS_PLUGIN,
			context,
			viewsPlugin([oldest, Recent, ByPlace, Everything, PinnedOnes, Unpinned]).facet,
		);
		const shown = () => hold.value.map((ref) => hold.project(ref).name).join();
		await eventually(shown, (now) => now === "A,B");
		const last = calls.at(-1);
		assert.equal(last?.kind === "value" && last.ops[0]![0], "r");
		const reported = t.mock.method(console, "error", () => {});
		await w.reload(VIEWS_PLUGIN, context, viewsPlugin([Recent, ByPlace, Everything, PinnedOnes, Unpinned]).facet);
		await eventually(shown, (now) => now === "");
		assert.ok(reported.mock.calls.some((call) => String(call.arguments[0]).includes("no plugin registers")));
		hold.detach();
	});

	it("reads the marks a new spec filters by, set before it, and drops their copy with its viewer's last view (Astra, round 8)", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const a = await session(team, "A", 1);
		await session(team, "B", 2);
		await store.setMark({ person: ann.id, workspace: a, row: a, mark: Pinned.name, value: true }, context);
		const hold = (await engine.attachView(
			{ selection: Newest.name, viewer: { kind: "person", person: ann.id }, workspace: team },
			{ advance: () => {}, end: () => {} },
		))!;
		const shown = () => hold.value.map((ref) => hold.project(ref).name).join();
		assert.equal(shown(), "B,A");
		const pinnedOnly = testNames.selection("newest", {
			kinds: [TestSession],
			depth: "here",
			where: marked(Pinned, true),
			sort: [{ by: "touchedAt", dir: "desc" }],
		});
		await w.reload(
			VIEWS_PLUGIN,
			context,
			viewsPlugin([pinnedOnly, Recent, ByPlace, Everything, PinnedOnes, Unpinned]).facet,
		);
		await eventually(
			() => hold.view.spec.where?.op,
			(op) => op === "mine",
		);
		assert.equal(shown(), "A");
		await w.reload(VIEWS_PLUGIN, context, viewsPlugin(VIEWS).facet);
		await eventually(
			() => hold.view.spec.where?.op,
			(op) => op === undefined,
		);
		assert.equal(shown(), "B,A");
		// Its rows carry every mark the viewer has: the copy stays while the view is open, and goes with it.
		assert.equal(engine.views.held().marks, 1);
		hold.detach();
		assert.equal(engine.views.held().marks, 0);
	});
});
