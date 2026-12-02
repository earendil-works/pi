// A registered Selection as a page lists it (`selection-list.ts`, `SelectionList`; target §14, "Selections"): a person
// present in its scope holds a registered Selection by name (an unknown name, a caller not present, and a Selection of
// things for anyone but an owner are denied); its rows carry the order as their own fields and every mark the viewer
// has on them, the place key naming only the workspaces its viewer is present in; `since` re-points one screen (moved
// in place when it holds the view alone, else onto the view of the new key: a view another screen shares never moves)
// and is sent again at each hold live anew; a registration changed rebuilds its views, one gone holds nothing; a list's
// kept end is restored exactly after its objects restart, a mark and a rename having crossed it; a viewer's place keys
// and mark copies go with its last view.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	bool,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineMark,
	defineSelection,
	isChordError,
	marked,
	type OrderedValueCall,
	type P4Principal,
	type PluginFacet,
	type Reference,
	type Selection,
	SelectionList,
	type SelectionRow,
	touchedSince,
	until,
} from "@earendil-works/p4/v1";
import { serveMarks, serveSelections } from "@earendil-works/p4/v1/server";
import { eventually, within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { foldName } from "../fold.ts";
import type { World as Engine } from "../world.ts";
import type { Ref } from "../world-view.ts";
import { TestSession } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const VIEWS_PLUGIN = "p4-test-world-views";
const Pinned = defineMark("test.pinned", bool(), false);

/** The sessions right in a workspace, newest first. */
const Newest = defineSelection("test.newest", {
	kinds: [TestSession],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The sessions right in a workspace touched after the screen's `since`, newest first. */
const Recent = defineSelection("test.recent", {
	kinds: [TestSession],
	depth: "here",
	where: touchedSince(),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The sessions anywhere below, grouped by where they are, pinned first, then by name. */
const ByPlace = defineSelection("test.by-place", {
	kinds: [TestSession],
	depth: "everything",
	group: "where",
	sort: [
		{ by: "mark", mark: Pinned.name, dir: "desc" },
		{ by: "name", dir: "asc" },
	],
});

/** Everything below (things too): an owner's. */
const Everything = defineSelection("test.everything", { kinds: "all", depth: "below", sort: [] });

/** The test plugin registering `views` (and the pin mark). */
const viewsPlugin = (views: readonly Selection[]): PluginFacet<P4Principal> => ({
	name: VIEWS_PLUGIN,
	facet: defineFacet((host) => {
		serveMarks(host, [Pinned]);
		serveSelections(host, views);
	}),
});

let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context, [viewsPlugin([Newest, Recent, ByPlace, Everything])]));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: string, name: string) =>
	store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);

/** A session named `name` in `parent`, touched at `at`. */
async function session(parent: string, name: string, at: number): Promise<string> {
	const id = await store.makeWorkspace(
		{ kind: TestSession.name, workspace: parent, name, input: {}, by: BY },
		context,
	);
	await store.setFacts({ kind: TestSession.name, row: id, touchedAt: at }, context);
	return id;
}

/** A person put into each of `workspaces`: their principal and party. */
async function person(name: string, ...workspaces: string[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const workspace of workspaces) await store.putParty({ workspace, party, source: BY }, context);
	const principal: P4Principal = { kind: "person", id, name };
	return { id, party, principal };
}

/** A screen's `SelectionList` as a page holds it: its rows now, every page loaded. */
type Held = {
	readonly ref: Reference<typeof SelectionList>;
	rows(): readonly SelectionRow[];
	all(): Promise<SelectionRow[]>;
};

/** Runs `fn` as `principal` holding Selection `selection` under `scope` on screen `view`, its list followed. */
function holding(
	principal: P4Principal,
	{ selection, scope, view = "screen" }: { selection: string; scope: string; view?: string },
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(SelectionList, { view, selection, scope }, { readyTimeout: 500 });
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
	await assert.rejects(promise, (error: unknown) => {
		const message = isChordError(error) ? (error.details as { message?: { key?: string } } | undefined) : undefined;
		return isChordError(error) && error.code === "forbidden" && message?.message?.key === key;
	});
}

describe("who holds a World view", () => {
	it("admits a person present in its scope to a registered view; denies one not present, an unknown name, and things to all but an owner", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob");
		await session(team, "One", 1);
		await session(team, "Two", 2);
		await holding(ann.principal, { selection: Newest.name, scope: team }, async (held) => {
			assert.deepEqual(names(held.rows()), ["Two", "One"]);
		});
		await denied(
			holding(bob.principal, { selection: Newest.name, scope: team }, async () => {}),
			"notGiven",
		);
		await denied(
			holding(ann.principal, { selection: "test.none", scope: team }, async () => {}),
			"selectionUnknown",
		);
		await denied(
			holding(ann.principal, { selection: Everything.name, scope: team }, async () => {}),
			"selectionOwners",
		);
		const owner = await store.machineOwner({}, context);
		const principal: P4Principal = { kind: "person", id: owner.person, name: owner.name };
		await holding(principal, { selection: Everything.name, scope: pi }, async (held) => {
			assert.ok(names(held.rows()).includes("Team"));
		});
	});
});

describe("a screen's since", () => {
	it("re-points one screen, live: a later since drops what is older, an earlier brings it back", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const old = await session(team, "Old", 10);
		await session(team, "New", 20);
		await holding(ann.principal, { selection: Recent.name, scope: team }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["New", "Old"]);
			await held.ref.since(15, ctx);
			assert.deepEqual(names(held.rows()), ["New"]);
			await held.ref.since(5, ctx);
			assert.deepEqual(names(held.rows()), ["New", "Old"]);
			assert.ok(old);
		});
	});

	it("moves a view one screen holds alone in place (splices), and moves a shared one never: the screen goes to the new key's view", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		for (let i = 0; i < 6; i++) await session(team, `S${i}`, 10 * i);
		const source = { selection: Recent.name, person: ann.id, scope: team, since: 0 };
		const told = (calls: OrderedValueCall<Ref>[]) => ({
			advance: (call: OrderedValueCall<Ref>) => void calls.push(call),
			end: () => {},
		});
		const first: OrderedValueCall<Ref>[] = [];
		const one = (await engine.attachView(source, told(first)))!;
		const alone = one.view;
		assert.equal(engine.views.held().views, 1);
		// Alone on it: the same view moved in place (its rows settled as any change), no other view opened.
		one.point(25);
		assert.deepEqual([one.view === alone, engine.views.held().views, one.value.length], [true, 1, 3]);
		assert.ok(first.length > 0);
		// Two screens on one key share it; one re-pointed goes to a view of its own, the other's rows stay.
		const second: OrderedValueCall<Ref>[] = [];
		const two = (await engine.attachView({ ...source, since: 25 }, told(second)))!;
		assert.equal(engine.views.held().views, 1);
		assert.equal(two.view, one.view);
		first.length = 0;
		two.point(45);
		assert.equal(engine.views.held().views, 2);
		assert.deepEqual([one.value.length, two.value.length, first.length], [3, 1, 0]);
		assert.deepEqual(
			second.map((call) => (call.kind === "value" ? call.ops[0]![0] : "failed")),
			["r"],
		);
		// Back to the first's key: one view again, the second's let go of.
		two.point(25);
		assert.equal(engine.views.held().views, 1);
		one.detach();
		two.detach();
		assert.deepEqual(engine.views.held(), { views: 0, viewers: 0, parties: 0, marks: 0, paths: 0 });
	});
});

describe("the order a row carries", () => {
	it("names in its place key only the workspaces its viewer is present in, by id where it isn't", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const sub = await plain(deploy, "Sub");
		const ann = await person("Ann", deploy);
		await session(sub, "Fix", 1);
		await holding(ann.principal, { selection: ByPlace.name, scope: deploy }, async (held) => {
			const [row] = held.rows();
			assert.equal(row?.name, "Fix");
			// Team (above her) by its id, Deploy and Sub by their folded names.
			assert.equal(row?.g, [team, foldName("Deploy"), foldName("Sub")].join("\u0001"));
			assert.ok(!row?.g.includes("team"));
			assert.deepEqual([row?.m1, row?.n1, row?.t], [false, 0, foldName("Fix")]);
		});
	});

	it("restores a list's kept end exactly after its objects restart, a mark and a rename having crossed it: no row missed or twice", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const ids: string[] = [];
		for (let i = 0; i < 80; i++) ids.push(await session(team, `S${String(i).padStart(2, "0")}`, i));
		await holding(ann.principal, { selection: ByPlace.name, scope: team }, async (held, ctx) => {
			assert.equal(held.rows().length, 50);
			// A row behind the end pinned (to the top), one inside renamed past it.
			// A workspace's own row is marked as seen in it.
			const pinned = ids[70]!;
			await store.setMark(
				{ person: ann.id, workspace: pinned, row: pinned, mark: Pinned.name, value: true },
				context,
			);
			await store.rename({ thing: ids[3]!, name: "Zz" }, context);
			await until(held.ref.list, (list) => list.rows[0]?.id === ids[70], within("the pin", ctx));
			// The things plugin reloaded: the list's objects restart and open through the end they kept.
			await w.reload("@earendil-works/p4-things", ctx);
			await until(held.ref.state, (state) => state.kind === "live", within("live again", ctx));
			const all = await held.all();
			// The pinned one first, then by name: the renamed one last.
			const expected = [ids[70]!, ...ids.filter((_, i) => i !== 70 && i !== 3), ids[3]!];
			assert.deepEqual(
				all.map(({ id }) => id),
				expected,
			);
		});
	});
});

describe("a screen re-pointed while its source attaches", () => {
	it("resolves at the new key: a `since` sent while the World's view was being attached is the one its rows show", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await session(team, "Old", 10);
		await session(team, "New", 20);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(
					SelectionList,
					{ view: "screen", selection: Recent.name, scope: team },
					{ readyTimeout: 500 },
				);
				// The World attaching the source's first view: the screen's `since` arrives before that attachment resolves.
				const attach = engine.attachView.bind(engine);
				t.mock.method(engine, "attachView", async (...args: Parameters<typeof engine.attachView>) => {
					const attached = await attach(...args);
					await ref.since(15, ctx);
					return attached;
				});
				(await ref.list.watch(ctx)).start(async () => {});
				await until(ref.list, (list) => list?.rows.length === 1, within("the new key's rows", ctx));
				assert.deepEqual(names(ref.list.value.rows), ["New"]);
			},
			context,
			{ principal: ann.principal },
		);
	});
});

describe("a screen across its objects' restart", () => {
	it("keeps its rows and its window's end when its `since` is sent again on the hold live anew", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const ids: string[] = [];
		for (let i = 0; i < 70; i++) ids.push(await session(team, `S${String(i).padStart(2, "0")}`, i));
		await holding(ann.principal, { selection: Recent.name, scope: team }, async (held, ctx) => {
			// Since 9: the 60 touched after it, by activity, every page loaded.
			await held.ref.since(9, ctx);
			assert.equal((await held.all()).length, 60);
			// The things plugin reloaded: its source starts with none (all 70 recent to it) until the screen sends it
			// again, as `useSelection` does at every hold that becomes live.
			await w.reload("@earendil-works/p4-things", ctx);
			await until(held.ref.state, (state) => state.kind === "live", within("live again", ctx));
			await held.ref.since(9, ctx);
			await until(held.ref.list, (list) => list.rows.length === 60, within("the rows since", ctx));
			assert.equal(held.ref.list.value.moreAfter, false);
			assert.deepEqual(
				held.rows().map(({ id }) => id),
				ids.slice(10).reverse(),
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
			{ selection: Newest.name, person: ann.id, scope: team, since: 0 },
			{ advance: (call) => void calls.push(call), end: () => {} },
		))!;
		assert.deepEqual(
			hold.value.map((ref) => hold.project(ref).name),
			["B", "A"],
		);
		const oldest = defineSelection(Newest.name, {
			kinds: [TestSession],
			depth: "here",
			sort: [{ by: "touchedAt", dir: "asc" }],
		});
		await w.reload(VIEWS_PLUGIN, context, viewsPlugin([oldest, Recent, ByPlace, Everything]).facet);
		const shown = () => hold.value.map((ref) => hold.project(ref).name).join();
		await eventually(shown, (now) => now === "A,B");
		const last = calls.at(-1);
		assert.equal(last?.kind === "value" && last.ops[0]![0], "r");
		const reported = t.mock.method(console, "error", () => {});
		await w.reload(VIEWS_PLUGIN, context, viewsPlugin([Recent, ByPlace, Everything]).facet);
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
			{ selection: Newest.name, person: ann.id, scope: team, since: 0 },
			{ advance: () => {}, end: () => {} },
		))!;
		const shown = () => hold.value.map((ref) => hold.project(ref).name).join();
		assert.equal(shown(), "B,A");
		const pinnedOnly = defineSelection(Newest.name, {
			kinds: [TestSession],
			depth: "here",
			where: marked(Pinned, true),
			sort: [{ by: "touchedAt", dir: "desc" }],
		});
		await w.reload(VIEWS_PLUGIN, context, viewsPlugin([pinnedOnly, Recent, ByPlace, Everything]).facet);
		await eventually(
			() => hold.view.spec.where?.op,
			(op) => op === "mine",
		);
		assert.equal(shown(), "A");
		await w.reload(VIEWS_PLUGIN, context, viewsPlugin([Newest, Recent, ByPlace, Everything]).facet);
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
