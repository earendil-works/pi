// A row's facts (`row-facts.ts`, target §14): a kind's plugin sets when a thing or a workspace of its kind was last
// active, what it asks of its viewers and its summary, in one commit, a field left out kept; refused for a row of
// another kind, a kind declaring no summary, a summary its schema refuses or longer than 512 bytes, an attention that
// is none of the four; a new summary version migrates every stored summary below it once its plugin registers it,
// in batches, and one `migrate` turns into what its schema refuses becomes none, reported.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineSummary,
	defineThing,
	defineWorkspace,
	int,
	isChordError,
	obj,
	opt,
	type Reference,
	str,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things, thingServer, workspaceServer } from "@earendil-works/p4/v1/server";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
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

const Noted = defineThing("test.noted", {
	version: 1,
	makers: "anyone",
	ticks: { read: { label: label("read") } },
	defaultTicks: { everyone: ["read"] },
	summary: NotedV1,
});

/** A session's shape with a summary of its own. */
const Chat = defineWorkspace("test.chat", {
	leaf: true,
	makers: "anyone",
	input: obj({}),
	summary: defineSummary({ version: 1, schema: obj({ turns: int() }), fields: ["turns"] }),
});

const PLUGIN = "p4-test-noted";

/** The noted plugin serving `kind` (the first version or the next). */
const notedFacet = (kind: typeof Noted | ReturnType<typeof Noted.evolve>) =>
	defineFacet((host) => {
		thingServer(host, kind as typeof Noted, { implement: () => ({}) });
		workspaceServer(host, Chat, {});
	});

let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: string;

beforeEach(async () => {
	w = await world(context, [{ name: PLUGIN, facet: notedFacet(Noted) }]);
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const noted = (name = "n") => store.make({ kind: Noted.name, name, workspace: pi, input: {}, by: BY }, context);

/** Row `row`'s facts on disk (`table`: things or workspaces). */
function factsOf(table: "things" | "workspaces", row: string) {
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
			{ ...made, touchedAt: 0 },
			{ touchedAt: 0, attention: "none", summary: null, summaryVersion: 0 },
		);
		assert.ok(made.touchedAt > 0);
		await setRowFacts(things, Noted, { row: thing, touchedAt: 5, attention: "working" }, context);
		await setRowFacts(things, Noted, { row: thing, summary: { title: "Plan" } }, context);
		assert.deepEqual(factsOf("things", thing), {
			touchedAt: 5,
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
			{ row: chat, touchedAt: 9, attention: "needs-you", summary: { turns: 3 } },
			context,
		);
		assert.deepEqual(factsOf("workspaces", chat), {
			touchedAt: 9,
			attention: "needs-you",
			summary: { turns: 3 },
			summaryVersion: 1,
		});
	});

	it("refuses another kind's row, a kind with no summary, a summary its schema refuses or too long, an attention of none", async () => {
		const thing = await noted();
		const board = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await refused(setRowFacts(things, Noted, { row: board, touchedAt: 1 }, context));
		await refused(setRowFacts(things, Board, { row: board, summary: {} }, context));
		await refused(setRowFacts(things, Noted, { row: thing, summary: { title: 7 } }, context));
		await refused(setRowFacts(things, Noted, { row: thing, summary: { title: "x".repeat(600) } }, context));
		await refused(things.setFacts({ row: thing, kind: Noted.name, attention: "bored" as "none" }, context));
		await refused(setRowFacts(things, { name: "test.nobody" }, { row: thing, touchedAt: 1 }, context));
		// Nothing of it was written.
		assert.deepEqual(factsOf("things", thing).summary, null);
	});
});

describe("a kind's next summary", () => {
	async function three(t: TestContext) {
		const rows = [await noted("a"), await noted("b"), await noted("c"), await noted("d")];
		await setRowFacts(things, Noted, { row: rows[0]!, summary: { title: "Plan" } }, context);
		await setRowFacts(things, Noted, { row: rows[1]!, summary: { answeredAt: 4 } }, context);
		await setRowFacts(things, Noted, { row: rows[2]!, summary: { title: "bad" } }, context);
		const reported = t.mock.method(console, "error", () => {});
		await w.reload(PLUGIN, context, notedFacet(Noted.evolve((e) => e, { summary: NotedV2 })));
		await eventually(
			() => Promise.resolve(factsOf("things", rows[0]!).summaryVersion),
			(version) => version === 2,
		);
		await eventually(
			() => Promise.resolve(factsOf("things", rows[2]!).summaryVersion),
			(version) => version === 0,
		);
		return { rows, reported };
	}

	it("migrates every stored summary below it once its plugin registers it; a row with none stays without", async (t) => {
		const { rows } = await three(t);
		assert.deepEqual(factsOf("things", rows[0]!).summary, { title: "Plan" });
		assert.deepEqual(factsOf("things", rows[1]!), {
			...factsOf("things", rows[1]!),
			summary: { title: "untitled" },
			summaryVersion: 2,
		});
		assert.deepEqual(factsOf("things", rows[3]!).summaryVersion, 0);
	});

	it("a summary its migrate turns into what its schema refuses becomes none, reported", async (t) => {
		const { rows, reported } = await three(t);
		assert.deepEqual(factsOf("things", rows[2]!).summary, null);
		assert.ok(reported.mock.calls.some((call) => String(call.arguments[0]).includes("test.noted summary migrated")));
	});
});
