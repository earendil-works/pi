// Search respects current transcript access, filters before the ranked limit, and never starts a worker.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochOf,
	type Party,
	type PiRoamPrincipal,
	type Role,
	type SessionId,
	sessionOf,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	person,
	refused,
	type TestServer,
	type TestThings,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { SessionSearch } from "../contract.ts";
import { SearchIndex } from "../own.server.ts";

let t: TestServer;
let store: TestThings;
const CONVERSATION = ids.conversation("2");
const WORD = "lapwing";

beforeEach(async () => {
	t = await testServer({}, context);
	store = await thingsStore(t.host, context);
});

afterEach(async () => {
	try {
		const runtime = await t.host.registry(ServerRuntime, context);
		const runner = await runtime.value.runner(context);
		assert.ok(runner);
		assert.deepEqual(Object.keys(runner.state()), [], "search didn't start a worker");
	} finally {
		await t.close(context);
	}
});

it("does not count inaccessible hits ranked ahead of the visible limit, or search titles", async () => {
	const reader = await person(t, { name: "Reader", in: [store.pi], role: "viewer" }, context);
	const visible = await session("Visible session", store.pi);
	const hidden = await session("Private session", store.pi, false);
	await index(visible, 2, `a ${WORD}`, 100);
	await index(hidden, 110, `a ${WORD}`, 1_000);
	await t.host.root(async (ctx) => {
		const index = await ctx.get(SearchIndex, {});
		const ahead = await index.matches({ query: WORD, limit: 100, offset: 0 }, ctx);
		assert.equal(ahead.length, 100);
		assert.ok(
			ahead.every(({ session }) => session === hidden),
			"the raw result ranks hidden entries first",
		);
	}, context);

	const client = await t.client(reader, context);
	try {
		const search = await client.get(SessionSearch, {}, context);
		const [hit, ...extra] = await search.search({ query: WORD, limit: 1 }, context);
		assert.deepEqual(extra, []);
		assert.deepEqual(hit && { session: hit.session, conversation: hit.conversation, entry: hit.entry }, {
			session: visible,
			conversation: CONVERSATION,
			entry: ids.entry(2),
		});
		assert.equal(hit?.snippet, `a ${WORD}`);
		assert.equal(hit?.place.title, "Visible session");
		assert.deepEqual(await search.search({ query: "Visible session", limit: 10 }, context), []);
	} finally {
		await client.close(context);
	}
});

it("reads current metadata and revokes transcript access on the same search hold", async () => {
	const reader = await person(t, { name: "Reader" }, context);
	const workspace = await session("Original", store.pi, false);
	const agent = await agentOf(workspace);
	await role(workspace, reader, "viewer", agent);
	await index(workspace, 1, WORD);
	const client = await t.client(reader, context);
	try {
		const search = await client.get(SessionSearch, {}, context);
		const ask = () => search.search({ query: WORD, limit: 10 }, context);
		assert.deepEqual(
			(await ask()).map(({ place }) => place.title),
			["Original"],
			"Read on the agent thing suffices",
		);
		await store.renameWorkspace({ workspace, name: "Current title" }, context);
		assert.deepEqual(
			(await ask()).map(({ place }) => place.title),
			["Current title"],
		);
		await role(workspace, reader, "none", agent);
		assert.deepEqual(await ask(), [], "old transcript grants and metadata are not cached across calls");
	} finally {
		await client.close(context);
	}
});

it("refuses a session worker's search hold", async () => {
	const workspace = await session("Worker's session", store.pi);
	await t.host.root(
		async (ctx) => {
			await refused(ctx.get(SessionSearch, {}), "forbidden");
		},
		context,
		{ principal: { kind: "worker", session: workspace } },
	);
});

type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

async function session(name: string, parent: WorkspaceId, shared = true): Promise<SessionId> {
	const workspace = sessionOf(
		await store.makeWorkspace(
			{
				workspace: parent,
				kind: SessionWorkspace.name,
				name,
				input: { shared, model: null, location: null },
				by: BY,
			},
			context,
		),
	);
	const agent = await agentOf(workspace);
	await until(
		store.madePending,
		(rows) => rows.every(({ thing }) => thing !== agent),
		within("session made", context),
	);
	return workspace;
}

async function agentOf(workspace: SessionId): Promise<ThingId> {
	const agent = (await store.placesIn(workspace, context)).find(({ kind }) => kind === AgentKind.name);
	assert.ok(agent);
	return agent.thing;
}

async function role(workspace: WorkspaceId, { person }: Person, role: Role, thing?: ThingId) {
	const party: Party = { kind: "person", person };
	await store.setRole({ workspace, thing, party, role, source: BY, by: BY }, context);
}

async function index(session: SessionId, count: number, text: string, start = 1): Promise<void> {
	await t.host.root(async (ctx) => {
		const index = await ctx.get(SearchIndex, {});
		const of = { session, conversation: CONVERSATION };
		const bookmark = await index.bookmark(of, ctx);
		assert.ok(bookmark);
		const messages = Array.from({ length: count }, (_value, at) => ({
			entry: ids.entry(at + 1),
			role: "user" as const,
			text,
			messageAt: epochOf(start + at),
		}));
		await index.index({ ...of, ...bookmark, after: bookmark.through, through: ids.entry(count), messages }, ctx);
	}, context);
}
