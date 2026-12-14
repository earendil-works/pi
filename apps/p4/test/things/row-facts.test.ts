// A row's facts (`row-facts.ts`, target §14): a kind's plugin publishes, after its own commit, when a thing or a
// workspace of its kind was last active, what it asks of its viewers and its summary, a field left out kept; a kind's
// start publishes them again (a crash between heals); a fact asks no view; refused for a row of
// another kind, a kind declaring no summary, a summary its schema refuses, an attention that is none of the four; a new
// summary version reads every stored summary below it in its shape once its plugin registers it, and a `migrate` result
// its declaration refuses, or a `migrate` that throws, or one that is no strict JSON, reads as none, reported; a held
// workspace's `activity` is told its summary migrated, whichever registry handler or early write judged the change.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineSummary,
	int,
	isChordError,
	type KindName,
	method,
	obj,
	opt,
	plugin,
	type Reference,
	type Source,
	type SummaryDeclaration,
	str,
	type ThingId,
	type ThingOrWorkspaceId,
	unknown,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { setRowFacts, ThingKinds, Things, thingServer, workspaceServer } from "@earendil-works/p4/v1/server";
import { ids, within } from "@earendil-works/p4/v1/testing";
import { ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { RowFacts } from "../../src/things/row-facts.ts";
import type { ViewSpec } from "../../src/things/selection-spec.ts";
import { Summaries } from "../../src/things/summaries.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as TheWorld } from "../../src/things/world.ts";
import { eventually } from "../until.ts";
import { Board, TestArea } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A note's summary at first: when it was last answered, its title. */
const NotedV1 = defineSummary({
	version: 1,
	schema: obj({ answeredAt: opt(int()), title: opt(str()) }),
	fields: ["answeredAt", "title"],
});

/** Its next version: a title always (the old one's, else "untitled"); a title "bad" migrates to no summary. */
const NotedV2 = defineSummary({
	version: 2,
	schema: obj({ title: str({ min: 1 }) }),
	fields: ["title"],
	migrate: (old) => {
		const title = (old as { title?: string }).title;
		return { title: title === "bad" ? "" : (title ?? "untitled") };
	},
});

const Noted = testNames.thing("noted", {
	version: 1,
	make: { atLeast: "editor" },
	ticks: { read: { label: label("read") } },
	summary: NotedV1,
});

/** A session's shape with a summary of its own. */
const Chat = testNames.workspace("chat", {
	leaf: true,
	make: { atLeast: "editor" },
	input: obj({}),
	summary: defineSummary({ version: 1, schema: obj({ turns: int() }), fields: ["turns"] }),
});

const PLUGIN = ids.plugin("p4-test-noted");

/** The noted plugin serving `kind` (the first version or the next). */
const notedFacet = (kind: typeof Noted | ReturnType<typeof Noted.evolve>) =>
	defineFacet((host) => {
		thingServer(host, kind as typeof Noted, { implement: () => ({}) });
		workspaceServer(host, Chat, {});
	});

let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

let engine: TheWorld;

beforeEach(async () => {
	// The store's World: what lists read summaries through.
	({ w, engine } = await worldWithEngine(context, [{ name: PLUGIN, facet: notedFacet(Noted) }]));
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const noted = (name = "n") => store.make({ kind: Noted.name, name, workspace: pi, input: {}, by: BY }, context);

/** Row `row`'s facts on disk (`table`: things or workspaces). */
function factsOf(table: "things" | "workspaces", row: ThingOrWorkspaceId) {
	const key = table === "things" ? "thing" : "workspace";
	const found = w.rows(table).find((r) => r[key] === row)!;
	return {
		touchedAt: Number(found.touchedAt),
		attention: String(found.attention),
		summary: JSON.parse(String(found.summary)) as unknown,
		summaryVersion: Number(found.summaryVersion),
	};
}

/** Rejects with `invalid`. */
const refused = (call: Promise<unknown>) => assert.rejects(call, (error) => isChordError(error, "invalid"));

describe("setting a row's facts", () => {
	it("a new row is touched when made, asks nothing and has no summary; set, a field left out stays", async () => {
		const thing = await noted();
		const made = factsOf("things", thing);
		assert.deepEqual(
			{ ...made, touchedAt: ids.epochMs(0) },
			{ touchedAt: ids.epochMs(0), attention: "none", summary: null, summaryVersion: 0 },
		);
		assert.ok(made.touchedAt > 0);
		await setRowFacts(things, Noted, { row: thing, touchedAt: ids.epochMs(5), attention: "working" }, context);
		await setRowFacts(things, Noted, { row: thing, summary: { title: "Plan" } }, context);
		assert.deepEqual(factsOf("things", thing), {
			touchedAt: ids.epochMs(5),
			attention: "working",
			summary: { title: "Plan" },
			summaryVersion: 1,
		});
	});

	it("sets a workspace's facts the same way", async () => {
		const chat = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		await setRowFacts(
			things,
			Chat,
			{ row: chat, touchedAt: ids.epochMs(9), attention: "needs-you", summary: { turns: 3 } },
			context,
		);
		assert.deepEqual(factsOf("workspaces", chat), {
			touchedAt: ids.epochMs(9),
			attention: "needs-you",
			summary: { turns: 3 },
			summaryVersion: 1,
		});
	});

	it("refuses another kind's row, a kind with no summary, a summary its schema refuses, an attention of none", async () => {
		const thing = await noted();
		const board = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await refused(setRowFacts(things, Noted, { row: board, touchedAt: ids.epochMs(1) }, context));
		await refused(setRowFacts(things, Board, { row: board, summary: {} }, context));
		await refused(setRowFacts(things, Noted, { row: thing, summary: { title: 7 } }, context));
		await refused(things.setFacts({ row: thing, kind: Noted.name, attention: "bored" as "none" }, context));
		await refused(
			setRowFacts(things, { name: ids.kind("test.nobody") }, { row: thing, touchedAt: ids.epochMs(1) }, context),
		);
		// Nothing of it was written.
		assert.deepEqual(factsOf("things", thing).summary, null);
	});
});

/** Thing `thing`'s summary as lists read it now (the World's views: in its kind's summary in use). */
const listed = (thing: ThingId) => engine.views.summaryOf(engine.c.things.get({ thing })!);
/** Workspace `workspace`'s, the same. */
const listedLine = (workspace: WorkspaceId) => engine.views.summaryOf(engine.c.workspaces.get({ workspace })!);

/** Once kind `kind`'s summary in use is at `version` (the store's registry handler judged the reload). */
const inUseAt = (kind: KindName, version: number) =>
	eventually(
		() => Promise.resolve(engine.views.summaryIn(kind)?.version),
		(at) => at === version,
	);

/** Reloads the noted plugin with Noted's next summary `summary`, console errors captured. */
async function nextSummary(t: TestContext, summary: SummaryDeclaration) {
	const reported = t.mock.method(console, "error", () => {});
	await w.reload(PLUGIN, context, notedFacet(Noted.evolve((e) => e, { summary })));
	await inUseAt(Noted.name, summary.version);
	return reported;
}

/** Whether a console error names `text`. */
const reports = (reported: { mock: { calls: { arguments: unknown[] }[] } }, text: string) =>
	reported.mock.calls.filter((call) => String(call.arguments[0]).includes(text)).length;

describe("the World's facts of rows (`Things.factsOf`)", () => {
	it("answers a thing's and a workspace's facts from memory, none of an archived, removed or unknown row", async () => {
		const thing = await noted();
		const chat = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		const archived = await store.makeWorkspace(
			{ kind: Chat.name, workspace: pi, name: "a", input: {}, by: BY },
			context,
		);
		const removed = await store.makeWorkspace(
			{ kind: Chat.name, workspace: pi, name: "r", input: {}, by: BY },
			context,
		);
		await setRowFacts(
			things,
			Noted,
			{ row: thing, touchedAt: ids.epochMs(5), attention: "working", summary: { title: "P" } },
			context,
		);
		await setRowFacts(
			things,
			Chat,
			{ row: chat, touchedAt: ids.epochMs(9), attention: "needs-you", summary: { turns: 3 } },
			context,
		);
		await store.setArchived({ parent: pi, workspace: archived, archived: true }, context);
		await store.removeWorkspace({ workspace: removed }, context);
		const runs = w.count("chord.query.runs");
		const found = await things.factsOf({ rows: [thing, chat, archived, removed, ids.thing("nobody")] }, context);
		assert.equal(w.count("chord.query.runs"), runs, "no SQL read");
		assert.deepEqual(found, [
			{ row: thing, touchedAt: ids.epochMs(5), attention: "working", summary: { title: "P" } },
			{ row: chat, touchedAt: ids.epochMs(9), attention: "needs-you", summary: { turns: 3 } },
		]);
	});

	it("answers a summary in its kind's shape in use", async (t) => {
		const thing = await noted();
		await setRowFacts(things, Noted, { row: thing, summary: { answeredAt: ids.epochMs(4) } }, context);
		await nextSummary(t, NotedV2);
		assert.deepEqual((await things.factsOf({ rows: [thing] }, context))[0]?.summary, { title: "untitled" });
	});
});

describe("Pi's id (`Things.pi`)", () => {
	it("is the root workspace's", async () => {
		assert.equal(await things.pi({}, context), pi);
	});
});

describe("a kind's next summary", () => {
	async function four(t: TestContext) {
		const rows = [await noted("a"), await noted("b"), await noted("c"), await noted("d")];
		await setRowFacts(things, Noted, { row: rows[0]!, summary: { title: "Plan" } }, context);
		await setRowFacts(things, Noted, { row: rows[1]!, summary: { answeredAt: ids.epochMs(4) } }, context);
		await setRowFacts(things, Noted, { row: rows[2]!, summary: { title: "bad" } }, context);
		const reported = await nextSummary(t, NotedV2);
		return { rows, reported };
	}

	it("reads every stored summary below it in its shape once its plugin registers it; no row is rewritten", async (t) => {
		const { rows } = await four(t);
		assert.deepEqual(listed(rows[0]!), { title: "Plan" });
		assert.deepEqual(listed(rows[1]!), { title: "untitled" });
		assert.equal(listed(rows[3]!), null);
		for (const row of rows.slice(0, 3)) assert.equal(factsOf("things", row).summaryVersion, 1);
		// Written again, a row is stored in the shape in use.
		await setRowFacts(things, Noted, { row: rows[1]!, summary: { title: "now" } }, context);
		assert.deepEqual(
			[factsOf("things", rows[1]!).summary, factsOf("things", rows[1]!).summaryVersion],
			[{ title: "now" }, 2],
		);
		assert.deepEqual(listed(rows[1]!), { title: "now" });
	});

	it("a summary its migrate turns into what its schema refuses reads as none, reported once", async (t) => {
		const { rows, reported } = await four(t);
		assert.equal(listed(rows[2]!), null);
		assert.equal(listed(rows[2]!), null);
		assert.equal(reports(reported, "could not be read"), 1);
	});
});

describe("a summary's strict JSON", () => {
	it("is checked first: an accessor is refused without running, set or read migrated", async (t) => {
		let reads = 0;
		const accessor = () =>
			Object.defineProperty({}, "title", {
				enumerable: true,
				get() {
					reads++;
					return "read";
				},
			});
		const thing = await noted("set");
		await refused(setRowFacts(things, Noted, { row: thing, summary: accessor() as never }, context));
		const migrated = await noted("migrated");
		await setRowFacts(things, Noted, { row: migrated, summary: { title: "t" } }, context);
		const Accessors = defineSummary({
			version: 2,
			schema: obj({ title: str() }),
			fields: [],
			migrate: accessor as never,
		});
		const reported = await nextSummary(t, Accessors);
		assert.equal(listed(migrated), null);
		assert.equal(reads, 0);
		assert.equal(reports(reported, "could not be read"), 1);
	});
});

describe("reading in the shape in use", () => {
	it("a migrate that throws for one row reads that row as none, reported; the others, the other kinds read on", async (t) => {
		const rows = [await noted("a"), await noted("boom"), await noted("c")];
		for (const row of rows)
			await setRowFacts(things, Noted, { row, summary: { title: row === rows[1] ? "boom" : "ok" } }, context);
		const chats: WorkspaceId[] = [];
		for (let i = 0; i < 3; i++) {
			const chat = await store.makeWorkspace(
				{ kind: Chat.name, workspace: pi, name: `c${i}`, input: {}, by: BY },
				context,
			);
			await setRowFacts(things, Chat, { row: chat, summary: { turns: i === 1 ? 13 : i } }, context);
			chats.push(chat);
		}
		const throwing = (bad: (old: unknown) => boolean) => (old: unknown) => {
			if (bad(old)) throw new Error("this row's shape");
			return old as never;
		};
		const NotedNext = defineSummary({
			version: 2,
			schema: NotedV1.schema,
			fields: [],
			migrate: throwing((old) => (old as { title?: string }).title === "boom"),
		});
		const ChatNext = defineSummary({
			version: 2,
			schema: Chat.info.summary!.schema,
			fields: [],
			migrate: throwing((old) => (old as { turns: number }).turns === 13),
		});
		const reported = t.mock.method(console, "error", () => {});
		const ChatV2 = testNames.workspace("chat", { ...Chat.info, summary: ChatNext });
		await w.reload(
			PLUGIN,
			context,
			defineFacet((host) => {
				thingServer(host, Noted.evolve((e) => e, { summary: NotedNext }) as unknown as typeof Noted, {
					implement: () => ({}),
				});
				workspaceServer(host, ChatV2, {});
			}),
		);
		await inUseAt(Noted.name, 2);
		await inUseAt(Chat.name, 2);
		assert.deepEqual(
			[...rows.map(listed), ...chats.map(listedLine)],
			[{ title: "ok" }, null, { title: "ok" }, { turns: 0 }, null, { turns: 2 }],
		);
		assert.equal(reports(reported, "could not be read"), 2);
	});

	it("a migrate result that is no strict JSON (a bigint in a field the schema leaves open) reads as none, its row only", async (t) => {
		const names = ["a", "big", "c"];
		const rows = [await noted("a"), await noted("big"), await noted("c")];
		for (const [i, row] of rows.entries())
			await setRowFacts(things, Noted, { row, summary: { title: names[i]! } }, context);
		const Open = defineSummary({
			version: 2,
			schema: obj({ title: str(), extra: opt(unknown()) }),
			fields: ["title"],
			migrate: (old) => {
				const { title } = old as { title: string };
				return title === "big" ? { title, extra: 10n ** 20n } : { title };
			},
		});
		const reported = await nextSummary(t, Open);
		assert.deepEqual(rows.map(listed), [{ title: "a" }, null, { title: "c" }]);
		assert.equal(reports(reported, "could not be read"), 1);
		await refused(
			setRowFacts(things, Noted, { row: rows[0]!, summary: { title: "a", extra: 1n } as never }, context),
		);
	});
});

describe("a fact write and the summary in use", () => {
	it("one ahead of the store's registry handler judges its kind's new summary itself, and is written at it", async () => {
		const thing = await noted();
		// The handler holds back the registry's news: the reloaded plugin's first publication comes first.
		const notify = mock.method(Summaries.prototype, "notify", () => []);
		try {
			await w.reload(PLUGIN, context, notedFacet(Noted.evolve((e) => e, { summary: NotedV2 })));
			// The registry has the reload's kind (its value told after the reload answered).
			const kinds = await w.host.registry(ThingKinds, context);
			await until(kinds, (table) => table.get(Noted.name)?.value.summary === NotedV2, context);
			assert.equal(engine.views.summaryIn(Noted.name), NotedV1);
			await setRowFacts(things, Noted, { row: thing, summary: { title: "next" } }, context);
		} finally {
			notify.mock.restore();
		}
		assert.deepEqual(
			[factsOf("things", thing).summary, factsOf("things", thing).summaryVersion],
			[{ title: "next" }, 2],
		);
		assert.equal(engine.views.summaryIn(Noted.name), NotedV2);
	});

	it("one ahead of the store's registry handler after its kind dropped its summary is refused, nothing written", async (t) => {
		const thing = await noted();
		t.mock.method(Summaries.prototype, "notify", () => []);
		const Bare = testNames.thing("noted", {
			version: 1,
			make: { atLeast: "editor" },
			ticks: { read: { label: label("read") } },
		});
		await w.reload(
			PLUGIN,
			context,
			defineFacet((host) => thingServer(host, Bare, { implement: () => ({}) })),
		);
		const kinds = await w.host.registry(ThingKinds, context);
		await until(
			kinds,
			(table) => table.has(Noted.name) && table.get(Noted.name)?.value.summary === undefined,
			context,
		);
		await refused(setRowFacts(things, Noted, { row: thing, summary: { title: "retired shape" } }, context));
		assert.equal(factsOf("things", thing).summaryVersion, 0);
		assert.equal(engine.views.summaryIn(Noted.name), undefined);
	});

	it("one staged for a summary no longer in use at its turn is refused, nothing written", async (t) => {
		const thing = await noted();
		await setRowFacts(things, Noted, { row: thing, summary: { title: "first" } }, context);
		// Between the write's body and its commit step, the kind's next summary comes in use.
		const set = RowFacts.prototype.set;
		t.mock.method(RowFacts.prototype, "set", async function (this: RowFacts, ...args: Parameters<typeof set>) {
			const staged = await set.apply(this, args);
			await w.reload(PLUGIN, context, notedFacet(Noted.evolve((e) => e, { summary: NotedV2 })));
			await inUseAt(Noted.name, 2);
			return staged;
		});
		await refused(setRowFacts(things, Noted, { row: thing, summary: { title: "stale" } }, context));
		assert.deepEqual(
			[factsOf("things", thing).summary, factsOf("things", thing).summaryVersion],
			[{ title: "first" }, 1],
		);
	});

	it("one staged for a summary whose kind came back to it, another in use meanwhile, is refused at its turn", async (t) => {
		const thing = await noted();
		await setRowFacts(things, Noted, { row: thing, summary: { title: "first" } }, context);
		t.mock.method(console, "error", () => {});
		const set = RowFacts.prototype.set;
		t.mock.method(RowFacts.prototype, "set", async function (this: RowFacts, ...args: Parameters<typeof set>) {
			const staged = await set.apply(this, args);
			// Between the body and its commit step: v2 comes in use, then the kind declares v1 again (the very
			// declaration the write was staged from, refused as lower: v2 stays in use).
			await w.reload(PLUGIN, context, notedFacet(Noted.evolve((e) => e, { summary: NotedV2 })));
			await inUseAt(Noted.name, 2);
			await w.reload(PLUGIN, context, notedFacet(Noted));
			const kinds = await w.host.registry(ThingKinds, context);
			await until(kinds, (table) => table.get(Noted.name)?.value.summary === NotedV1, context);
			return staged;
		});
		await refused(setRowFacts(things, Noted, { row: thing, summary: { title: "stale" } }, context));
		assert.equal(engine.views.summaryIn(Noted.name), NotedV2);
		assert.deepEqual(
			[factsOf("things", thing).summary, factsOf("things", thing).summaryVersion],
			[{ title: "first" }, 1],
		);
	});
});

describe("a fact write while the store's registry handler is busy", () => {
	it("one staged before its kind's summary was registered anew is refused at its turn, nothing written", async (t) => {
		const busy = await busyRegistryHandler(t);
		const set = RowFacts.prototype.set;
		t.mock.method(RowFacts.prototype, "set", async function (this: RowFacts, ...args: Parameters<typeof set>) {
			const staged = await set.apply(this, args);
			// Between the body and its commit step: v2 registered, but not judged (the handler is busy), so the
			// summary in use and the recorded form still say v1.
			await busy.register(Noted.evolve((e) => e, { summary: NotedV2 }));
			return staged;
		});
		await refused(setRowFacts(busy.things, Noted, { row: busy.row, summary: { title: "stale" } }, context));
		assert.equal(busy.engine.views.summaryIn(Noted.name), NotedV1);
		assert.equal(busy.versionOf(busy.row), 0);
	});

	it("the first publication after a summary lost a field and got it back rebuilds the view sorting by it", async (t) => {
		const busy = await busyRegistryHandler(t);
		const owner = (await busy.store.machineOwner({}, context)).person;
		const spec: ViewSpec = {
			viewer: { kind: "person", person: owner },
			under: busy.pi,
			depth: "here",
			rows: { kind: "kinds", kinds: [Noted.name] },
			sort: [{ by: "summary", field: "answeredAt", dir: "desc" }],
		};
		const view = busy.engine.views.open("held", spec);
		const before = view.rows.length;
		t.mock.method(console, "error", () => {});
		// v2 has no `answeredAt`: the view no longer resolves and holds nothing.
		await busy.register(Noted.evolve((e) => e, { summary: NotedV2 }));
		await setRowFacts(busy.things, Noted, { row: busy.row, summary: { title: "v2" } }, context);
		const during = view.rows.length;
		// v3 has it again: its first publication judges it and must reach the view.
		const NotedV3 = defineSummary({ ...NotedV1, version: 3, migrate: () => ({ answeredAt: ids.epochMs(1) }) });
		await busy.register(Noted.evolve((e) => e, { summary: NotedV3 }));
		await setRowFacts(busy.things, Noted, { row: busy.row, summary: { answeredAt: ids.epochMs(3) } }, context);
		const built = busy.engine.views.open("oracle", spec).rows.length;
		assert.deepEqual([before, during, view.rows.length, built], [1, 0, 1, 1]);
	});
});

/** The kind of a plugin whose one thing's `making` waits: its registration keeps the store's handler busy. */
const Waiting = testNames.thing("one-waiting", {
	version: 1,
	ticks: { read: { label: label("read") } },
	input: obj({}),
	seed: { name: "one", input: {} },
});

/**
 * A things host whose store's registry handler is busy: a plugin's kind waits in its one thing's `making`, which the
 * handler awaits (`seeding.all`), so it folds the registries' later changes until the test ends (Chord §14). A noted
 * thing is made first (the test's own World stopped); `register` reloads the noted plugin with `kind` and waits until
 * the registry declares it.
 */
async function busyRegistryHandler(t: TestContext) {
	// The test's own World stops first: no commit of its reaches the engine captured below.
	await w.stop(context);
	const WAITER = "p4-test-waiter";
	const notedOf = (kind: typeof Noted | ReturnType<typeof Noted.evolve>) =>
		defineFacet((host) => thingServer(host, kind as typeof Noted, { implement: () => ({}) }));
	const { w: at, engine } = await worldWithEngine(context, [
		{ name: PLUGIN, facet: notedOf(Noted) },
		{ name: WAITER, facet: defineFacet(() => {}) },
	]);
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	t.after(async () => {
		release.resolve();
		await at.close(context);
	});
	const busyStore = await at.host.get(ThingsStore, {}, context);
	const busyThings = await at.host.get(Things, {}, context);
	const pi = (await busyStore.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const row = await busyStore.make({ workspace: pi, kind: Noted.name, name: "one", input: {}, by: BY }, context);
	const kinds = await at.host.registry(ThingKinds, context);
	const waiting = defineFacet((host) =>
		thingServer(host, Waiting, {
			implement: () => ({}),
			making: async () => {
				entered.resolve();
				await release.promise;
			},
		}),
	);
	await at.reload(WAITER, context, waiting);
	await entered.promise;
	return {
		engine,
		store: busyStore,
		things: busyThings,
		pi,
		row,
		/** The version thing `thing`'s summary is stored at (0: none). */
		versionOf: (thing: ThingId) => Number(at.rows("things").find((r) => r.thing === thing)!.summaryVersion),
		register: async (kind: ReturnType<typeof Noted.evolve>) => {
			await at.reload(PLUGIN, context, notedOf(kind));
			await until(kinds, (table) => table.get(Noted.name)?.value.summary === kind.info.summary, context);
		},
	};
}

/** `Chat`'s next summary: its turns as a count. */
const ChatNext = testNames.workspace("chat", {
	leaf: true,
	make: { atLeast: "editor" },
	input: obj({}),
	summary: defineSummary({
		version: 2,
		schema: obj({ count: int() }),
		fields: ["count"],
		migrate: (old) => ({ count: (old as { turns: number }).turns }),
	}),
});

/** The noted plugin serving its thing kind and `chat` (a plugin registering both kinds, as the sessions plugin does). */
const bothKinds = (chat: typeof Chat) =>
	defineFacet((host) => {
		thingServer(host, Noted, { implement: () => ({}) });
		workspaceServer(host, chat, {});
	});

describe("a held workspace's row facts and its kind's next summary", () => {
	/**
	 * Holds a chat's `activity` (its summary `{ turns: 3 }`) as the machine's owner while `change` brings `ChatNext` in,
	 * then waits for the held summary in its new shape (`other`: a second chat, for a write after the change).
	 */
	async function heldAcross(change: (other: WorkspaceId) => Promise<void>): Promise<void> {
		const make = () => store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		const chat = await make();
		const other = await make();
		await setRowFacts(things, Chat, { row: chat, summary: { turns: 3 } }, context);
		const owner = (await store.machineOwner({}, context)).person;
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: chat });
				const activity = ref.activity!;
				(await activity.watch(ctx)).start(async () => {});
				await until(activity, (facts) => facts?.summary?.turns === 3, within("the first facts", ctx));
				const info = ref.info.value;
				await change(other);
				await until(activity, (facts) => facts?.summary?.count === 3, within("the migrated summary", ctx));
				// The summary is none of `info`'s.
				assert.ok(ref.info.value === info);
			},
			context,
			{ principal: { kind: "person", person: owner, name: "Ann" } },
		);
	}

	it("a reload of a plugin registering a thing kind and the workspace kind tells it migrated", async () => {
		await heldAcross(async () => {
			await w.reload(PLUGIN, context, bothKinds(ChatNext));
		});
	});

	it("the first publication on another row, judged ahead of the store's registry handler, tells it migrated", async () => {
		await heldAcross(async (other) => {
			// The handler holds back the registry's news: the reloaded plugin's first publication comes first.
			const notify = mock.method(Summaries.prototype, "notify", () => []);
			try {
				await w.reload(PLUGIN, context, bothKinds(ChatNext));
				const kinds = await w.host.registry(WorkspaceKinds, context);
				await until(kinds, (table) => table.get(Chat.name)?.value.summary === ChatNext.info.summary, context);
				await setRowFacts(things, ChatNext, { row: other, summary: { count: 7 } }, context);
			} finally {
				notify.mock.restore();
			}
		});
	});
});

describe("facts and the World", () => {
	it("a fact published asks no view and computes nothing, a group view and watched workspaces below too", async (t) => {
		const { w: fresh, engine } = await worldWithEngine(context, [{ name: PLUGIN, facet: notedFacet(Noted) }]);
		t.after(() => fresh.close(context));
		const s = await fresh.host.get(ThingsStore, {}, context);
		const t2 = await fresh.host.get(Things, {}, context);
		const root = (await s.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const team = await s.makeWorkspace(
			{ kind: TestArea.name, workspace: root, name: "Team", input: {}, by: BY },
			context,
		);
		const chat = await s.makeWorkspace({ kind: Chat.name, workspace: team, name: "c", input: {}, by: BY }, context);
		const owner = (await s.machineOwner({}, context)).person;
		const quiet = { advance() {}, end() {} };
		const held = [
			await engine.attach(chat, { kind: "person", person: owner }, quiet),
			await engine.attach(team, { kind: "person", person: owner }, quiet),
		];
		const group = await s.makeWorkspaceGroup({ workspace: team, name: "g" }, context);
		const groupView = await engine.attachGroup(group, { kind: "person", person: owner }, quiet);
		const [asks, computes, groupAsks] = [
			thingsPlugin.id("world-asks"),
			thingsPlugin.id("world-computes"),
			thingsPlugin.id("world-group-asks"),
		].map((n) => fresh.count(n));
		const iterate = Map.prototype[Symbol.iterator];
		let visited = 0;
		Map.prototype[Symbol.iterator] = function (this: Map<unknown, unknown>) {
			visited += this.size;
			return iterate.call(this);
		};
		try {
			await setRowFacts(
				t2,
				Chat,
				{ row: chat, touchedAt: ids.epochMs(99), attention: "working", summary: { turns: 4 } },
				context,
			);
		} finally {
			Map.prototype[Symbol.iterator] = iterate;
		}
		assert.deepEqual(
			[thingsPlugin.id("world-asks"), thingsPlugin.id("world-computes"), thingsPlugin.id("world-group-asks")].map(
				(n) => fresh.count(n),
			),
			[asks, computes, groupAsks],
		);
		assert.ok(visited < 16, `${visited} Map entries visited`);
		for (const attached of [...held, groupView]) attached?.detach();
	});

	it("a kind publishes its rows' facts again at its start: a crash between its commit and the facts heals", async () => {
		// The kind's own state (its plugin's store, here a map): what its facts should be.
		const own = new Map<string, number>();
		const republishing = () =>
			defineFacet((host) => {
				thingServer(host, Noted, { implement: () => ({}) });
				workspaceServer(host, Chat, {});
				host.serve(Reconcile, (_params, self) => {
					const t2 = self.get(Things, {});
					self.onLive(async (ctx) => {
						for (const [row, turns] of own)
							await setRowFacts(t2, Chat, { row: ids.thing(row), summary: { turns } }, ctx);
					});
					return { ready: async () => null };
				});
			});
		const workspaceKinds = await w.host.registry(WorkspaceKinds, context);
		const registered = workspaceKinds.value.get(Chat.name);
		await w.reload(PLUGIN, context, republishing());
		// The reload's registration in the registry (told after the reload answered): a make reads that one.
		await until(workspaceKinds, (table) => table.get(Chat.name) !== registered, context);
		const chat = await store.makeWorkspace({ kind: Chat.name, workspace: pi, name: "c", input: {}, by: BY }, context);
		await setRowFacts(things, Chat, { row: chat, summary: { turns: 1 } }, context);
		// The kind commits turn 2 and crashes before publishing it.
		own.set(chat, 2);
		await w.reload(PLUGIN, context, republishing());
		await (await w.host.get(Reconcile, {}, context)).ready(context);
		await eventually(
			() => Promise.resolve(factsOf("workspaces", chat).summary),
			(summary) => (summary as { turns: number } | null)?.turns === 2,
		);
	});
});

/** The reconciling kind's object (`a kind publishes its rows' facts again at its start`). */
const Reconcile = testNames.local("noted-reconcile", { version: 1, params: {}, members: { ready: method() } });
