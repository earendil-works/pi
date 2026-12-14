// The sessions plugin's tools for the agents (`tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, whose fixture gives them as the plugin's worker facet does). Session defaults: a make in the session
// refused (they shape only sessions made below their place, and a session holds none), one at a place refused below
// Admin, made by agents Admin of a place, starting from those in effect there with the given fields replacing them (a
// field left out keeps the value inherited there, not the first one); read and edit by id, an edit refused below Admin
// with its fix; two edits of one script at once both hold (each changes only its fields, in the store's commit). The session kind's own tools (where the agents work among them):
// `session-tools.test.ts`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	type Role,
	sessionOf,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { FIRST_DEFAULTS, type SessionDefaults, SessionDefaultsKind } from "../contract.ts";

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [] }, context);
	store = await thingsStore(t.host, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's agents as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** A view's id a Defaults may open sessions with: not the first value (`null`). */
const SETTINGS = "pi.things.settings" as ViewId;

/** A workspace below `parent` (Pi when left out) where the session's agents have `role` (none: no row). */
async function place(name: string, role?: Role, parent?: WorkspaceId): Promise<WorkspaceId> {
	const workspace = await t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: parent ?? pi, name, input: {}, by }, ctx))
				.workspace,
		context,
	);
	if (role !== undefined) await store.setRole({ workspace, party: agents(), role, source: by, by }, context);
	return workspace;
}

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** Session defaults `values` made at `workspace` by the machine's owner (as a person's make form does). */
const defaultsAt = (workspace: WorkspaceId, name: string, values: SessionDefaults) =>
	t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					SessionDefaultsKind,
					{ workspace, name, input: { defaults: values }, by },
					ctx,
				)
			).thing,
		context,
	);

describe("session defaults' tools", () => {
	it("refuse a make in the session and below Admin; make one for Admins of a place, from those in effect", async () => {
		assert.deepEqual(
			await script(
				`return await tools.pi__sessions__defaults__make({ workspace: "${h.workspace}", shared: false });`,
			),
			{
				error:
					`Error: you may not make pi__sessions__defaults in ${h.workspace}: ${h.workspace} is a session, which ` +
					"holds no workspaces: it shapes only workspaces made below its place",
			},
		);
		const editor = await place("Editor make", "editor");
		assert.deepEqual(
			await script(`return await tools.pi__sessions__defaults__make({ workspace: "${editor}", shared: false });`),
			{
				error:
					`Error: you may not make pi__sessions__defaults in ${editor}: making it needs Admin there (agents); ` +
					`if one lives there already, change that one (find it with pi__things__workspace__things; ` +
					`api("pi__sessions__defaults") lists its tools)`,
			},
		);
		const admin = await place("Admin", "admin");
		const made = (await script(`
			const { defaults } = await tools.pi__sessions__defaults__make({ workspace: "${admin}", shared: false });
			return { defaults, read: await tools.pi__sessions__defaults__read({ defaults }) };
		`)) as { defaults: string; read: object };
		// From Pi's (the first values), `shared` given.
		assert.deepEqual(made.read, { model: null, location: null, shared: false, opensWith: null });
		const edited = await script(
			`return await tools.pi__sessions__defaults__edit({ defaults: "${made.defaults}", shared: true });`,
		);
		assert.deepEqual(edited, { model: null, location: null, shared: true, opensWith: null });
	});

	it("make one keeping each value inherited at its place that is left out, replacing those given", async () => {
		// P's own defaults (not the first ones); the agents Admin of Q below it.
		const p = await place("Inherits");
		await defaultsAt(p, "P's", { model: null, location: null, shared: false, opensWith: SETTINGS });
		const q = await place("Below", "admin", p);
		const made = (await script(`
			const { defaults } = await tools.pi__sessions__defaults__make({ workspace: "${q}", shared: true });
			return await tools.pi__sessions__defaults__read({ defaults });
		`)) as SessionDefaults;
		assert.deepEqual(made, { model: null, location: null, shared: true, opensWith: SETTINGS });
	});

	it("keep both of two edits of one script at once: each changes only its fields", async () => {
		const workspace = await place("Two edits", "admin");
		const read = await script(`
			const { defaults } = await tools.pi__sessions__defaults__make({ workspace: "${workspace}" });
			await Promise.all([
				tools.pi__sessions__defaults__edit({ defaults, shared: false }),
				tools.pi__sessions__defaults__edit({ defaults, opensWith: "${SETTINGS}" }),
			]);
			return await tools.pi__sessions__defaults__read({ defaults });
		`);
		assert.deepEqual(read, { model: null, location: null, shared: false, opensWith: SETTINGS });
	});

	it("refuse an edit below Admin with what the agents may do and the fix", async () => {
		const editor = await place("Editor", "editor");
		const defaults = await defaultsAt(editor, "Theirs", FIRST_DEFAULTS);
		assert.deepEqual(
			await script(`return await tools.pi__sessions__defaults__edit({ defaults: "${defaults}", shared: false });`),
			{ error: `Error: you may read ${defaults} but not edit it (ask a person for a role there)` },
		);
	});
});
