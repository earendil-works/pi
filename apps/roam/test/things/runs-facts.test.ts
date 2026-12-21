// What a restrictable kind's things run, as their rows record it (`runs-facts.ts`, target §4 "Policy"): a mark closes
// a thing for everyone, server code included, from its commit until a settle of its token; a settle opens it with the
// committed value; a second mark replaces a leftover one (the row never reopens), a settle of an old token is dropped
// and an unknown value leaves the row closed; a mark of a thing whose kind runs nothing, or of no live row, is
// refused. `ThingBlocks` follows it all live, and a thing with no live row of the kind asked is `gone`. Only a change
// of what judges a row routes it to be judged again (a rename routes nothing). A line's judged row goes with it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	obj,
	plugin,
	type Reference,
	type Source,
	str,
	type ThingId,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, ThingBlocks, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import type { ThingLine } from "../../src/things/caches.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { judgedOf as judgedRowOf } from "../../src/things/runs-facts.ts";
import { NO_PARENT, SET } from "../../src/things/tables.ts";
import { WORLD_REJUDGE_ROUTED } from "../../src/things/world.ts";
import { collected } from "../until.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind whose things run something (a URL): restrictable, its prepared value the URL. */
const Server = testNames.thing("runs-server", {
	version: 1,
	input: obj({ url: str() }),
	methods: { ping: method(undefined, str()) },
	ticks: { use: { label: label("use"), gives: ["ping"], atLeast: viewer } },
});

/** The server kind's plugin: `recover` does nothing (the tests mark and settle by hand). */
const SERVER = {
	name: "roam-test-runs-server",
	facet: defineFacet((host) =>
		thingServer(host, Server, {
			policy: {
				restrict: {
					runs: {
						prepared: obj({ url: str() }),
						prepare: async ({ url }) => ({ url }),
						runsOf: ({ url }) => ({ kind: "url", url }),
						recover: async () => {},
					},
				},
			},
			implement: () => ({ ping: async () => "pong" }),
		}),
	),
};

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const A = { kind: "url", url: "https://a.test/" } as const;
const B = { kind: "url", url: "https://b.test/" } as const;

let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [SERVER]);
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A server thing made in Pi. */
const server = (name = "s") =>
	store.make({ kind: Server.name, name, workspace: pi, input: { url: A.url }, by: BY }, context);

/** Thing `thing`'s judgement as a server, held. */
const judgedOf = (thing: ThingId) => w.host.get(ThingBlocks, { thing, kind: Server.name }, context);

describe("a mark and its settle", () => {
	it("closes the thing for everyone, server code included, until the settle opens it with its value", async () => {
		const thing = await server();
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: ada }, role: "viewer", source: BY, by: BY },
			context,
		);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
		const blocks = await judgedOf(thing);
		const held = await w.host.get(Server.contract, { workspace: pi, thing }, context);
		// The make wrote what it runs as its fact.
		assert.deepEqual(blocks.judged.value, { block: null, runs: A });
		assert.ok(gives.answers.value[thing] !== undefined);
		assert.equal(await held.ping!(context), "pong");

		const { token } = await things.markRuns({ thing }, context);
		await until(blocks.judged, (j) => j.block?.reason === "checking", within("the mark closes it", context));
		await until(gives.answers, (answers) => answers[thing] === undefined, within("no answer while closed", context));
		await until(held.state, (state) => state.kind !== "live", within("the server's hold denied", context));
		assert.equal((await things.judgedRow({ thing }, context))?.runsState, 2);

		await things.settleRuns({ thing, token, current: { kind: "known", runs: B } }, context);
		await until(blocks.judged, (j) => j.block === null, within("the settle opens it", context));
		assert.deepEqual(blocks.judged.value.runs, B);
		await until(gives.answers, (answers) => answers[thing] !== undefined, within("answered again", context));
		await until(held.state, (state) => state.kind === "live", within("the server's hold admitted again", context));
		assert.deepEqual(await things.judgedRow({ thing }, context), {
			thing,
			runsState: 1,
			runs: B,
			keptBy: "",
			keptFile: "",
		});
		gives.release();
		blocks.release();
		held.release();
	});

	it("replaces a leftover mark, drops an old token's settle and keeps the row closed on an unknown value", async () => {
		const thing = await server();
		const blocks = await judgedOf(thing);
		const first = await things.markRuns({ thing }, context);
		const second = await things.markRuns({ thing }, context);
		assert.notEqual(first.token, second.token);
		// The leftover's late settle: dropped, the row stays closed.
		await things.settleRuns({ thing, token: first.token, current: { kind: "known", runs: B } }, context);
		assert.equal((await things.judgedRow({ thing }, context))?.runsState, 2, "an old token's settle is dropped");
		await things.settleRuns(
			{ thing, token: second.token, current: { kind: "unknown", why: "no document" } },
			context,
		);
		assert.equal((await things.judgedRow({ thing }, context))?.runsState, 2);
		assert.equal(blocks.judged.value.block?.reason, "checking");
		await things.settleRuns({ thing, token: second.token, current: { kind: "known", runs: A } }, context);
		await until(blocks.judged, (j) => j.block === null, within("settled", context));
		assert.deepEqual(blocks.judged.value.runs, A);
		blocks.release();
	});

	it("drops a settle of a row with no mark (its token is empty too)", async () => {
		const thing = await server();
		await things.settleRuns({ thing, token: "", current: { kind: "known", runs: B } }, context);
		assert.deepEqual((await things.judgedRow({ thing }, context))?.runs, A);
	});

	it("refuses a mark of a thing whose kind runs nothing, or of no live row", async () => {
		const board = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await assert.rejects(things.markRuns({ thing: board }, context), { code: "invalid" });
		await assert.rejects(things.markRuns({ thing: ids.thing("nothing") }, context), { code: "invalid" });
		assert.equal(await things.judgedRow({ thing: ids.thing("nothing") }, context), null);
	});
});

describe("ThingBlocks", () => {
	it("answers gone for a thing with no live row of the kind asked, whatever the policy, and follows a removal", async () => {
		const missing = await judgedOf(ids.thing("nothing"));
		assert.deepEqual(missing.judged.value, { block: { reason: "gone" }, runs: null });
		const board = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		const wrongKind = await judgedOf(board);
		assert.equal(wrongKind.judged.value.block?.reason, "gone");
		const thing = await server();
		const blocks = await judgedOf(thing);
		assert.equal(blocks.judged.value.block, null);
		await store.remove({ workspace: pi, thing }, context);
		await until(blocks.judged, (j) => j.block?.reason === "gone", within("gone with its row", context));
		missing.release();
		wrongKind.release();
		blocks.release();
	});
});

describe("counted work", () => {
	it("judges a thing again only when what judges it changed: a rename of a set row routes nothing", async () => {
		const thing = await server();
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ids.person("owner") }) },
			context,
		);
		const before = w.count(WORLD_REJUDGE_ROUTED);
		await store.rename({ thing, name: "renamed" }, context);
		assert.equal(w.count(WORLD_REJUDGE_ROUTED) - before, 0, "a rename re-judges no (view, thing) pair");
		const { token } = await things.markRuns({ thing }, context);
		assert.equal(w.count(WORLD_REJUDGE_ROUTED) - before, 1, "a mark re-judges the thing in the one view");
		await things.settleRuns({ thing, token, current: { kind: "known", runs: A } }, context);
		assert.equal(w.count(WORLD_REJUDGE_ROUTED) - before, 2, "so does its settle");
		gives.release();
	});
});

describe("the judged rows' memo", () => {
	it("goes with its line", async () => {
		// A cached line as the caches hold one; only the columns a judgement reads.
		let line: ThingLine | undefined = {
			thing: ids.thing("t1"),
			runsState: SET,
			runs: A,
			keptBy: "",
			keptFile: "",
		} as Partial<ThingLine> as ThingLine;
		const judged = new WeakRef(judgedRowOf(line));
		assert.equal(judgedRowOf(line), judged.deref(), "one judged row per line");
		line = undefined;
		assert.equal(await collected([judged]), true, "the judged row collected with its line");
	});
});
