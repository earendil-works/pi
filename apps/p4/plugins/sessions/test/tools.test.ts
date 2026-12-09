// The sessions plugin's tools for the agents (`tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, whose fixture gives them as the plugin's worker facet does). Session defaults: a make refused for a
// session's own agents (making them needs Admin there), made by agents Admin of a place, starting from those in effect
// there with the given fields replacing them (a field left out keeps the value inherited there, not the first one);
// read and edit by id, an edit refused below Admin with its fix; two edits of one script at once both hold (each
// changes only its fields, in the store's commit). Sessions: a make refused where the agents have no role, made where
// they may, its own agents Editor of it and the maker Admin, `shared: false` making it Private. The agents' move
// (ERNDL-1417): the main agent moves the session's default and the main conversation, saying it applies from the next
// turn, a machine by name, an unknown one refused, no recent folder recorded for an agent's move.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	Plain,
	type Reference,
	SessionDefaultsKind,
	type SessionId,
	sessionOf,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { ThingsStore } from "../../things/contract.server.ts";
import type { Role } from "../../things/rungs.ts";
import { FIRST_DEFAULTS, type SessionDefaults } from "../contract.ts";
import { AgentStore } from "../store.ts";

let t: TestServer;
let h: TestHarness;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [] }, context);
	store = await t.host.get(ThingsStore, {}, context);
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

/** A plain workspace below `parent` (Pi when left out) where the session's agents have `role` (none: no row). */
async function place(name: string, role?: Role, parent?: WorkspaceId): Promise<WorkspaceId> {
	const workspace = await t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Plain, { workspace: parent ?? pi, name, input: {}, by }, ctx))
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

/** The role of session `session`'s agents' row at `at`, if any. */
async function rowOf(at: WorkspaceId, session: SessionId): Promise<string | undefined> {
	const rows = await store.roles.at.page({ at }, 20, context);
	return rows.items.find(({ party }) => party.kind === "agent" && party.session === session)?.role;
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
	it("refuse a make for a session's own agents; make one for Admins of a place, from those in effect", async () => {
		assert.deepEqual(await script("return await tools.pi__sessions__defaults__make({ shared: false });"), {
			error:
				`Error: you may not make pi__sessions__defaults in ${h.workspace}: making it needs Admin there (agents); ` +
				`if one lives there already, change that one (find it with pi__things__workspace__things; ` +
				`api("pi__sessions__defaults") lists its tools)`,
		});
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

describe("the session make", () => {
	it("refuses a place without a role; makes one: its agents Editor, the maker Admin, Private unshared", async () => {
		const none = await place("Nothing");
		assert.deepEqual(
			await script(`return await tools.pi__sessions__session__make({ workspace: "${none}", name: "x" });`),
			{ error: `Error: ${none} is no place you have a role in (pi__things__workspace__workspaces lists them)` },
		);
		const project = await place("Project", "editor");
		const { session } = (await script(
			`return await tools.pi__sessions__session__make({
				workspace: "${project}",
				name: "Login work",
				shared: false,
			});`,
		)) as { session: WorkspaceId };
		assert.deepEqual(
			[
				await rowOf(session, sessionOf(h.workspace)),
				await rowOf(session, sessionOf(session)),
				(await store.workspaces.one.page({ workspace: session }, 1, context)).items[0]?.private,
			],
			["admin", "editor", true],
		);
	});
});

describe("the agents' move (ERNDL-1417)", () => {
	/** The session's agent thing's row and its main conversation's own choice, as the server stored them. */
	const stored = async () => {
		const agents = await t.host.get(AgentStore, {}, context);
		const [row] = (await agents.agents.ofSession.page({ session: sessionOf(h.workspace) }, 1, context)).items;
		const own = (await agents.settings.ofAgentThing.page({ agentThing: row!.agentThing }, 10, context)).items;
		return { location: row!.location, main: own.find(({ conversation }) => conversation === "1")?.location };
	};

	it("moves the main agent's session from its next run: its default and the main conversation", async () => {
		const before = (await stored()).location;
		assert.ok(before !== null, "the session works somewhere at first");
		h.respond([
			fauxAssistantMessage(
				[
					fauxToolCall("codemode", {
						code: `return await tools.pi__sessions__agent__move({ folder: "/srv/moved" });`,
					}),
				],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		assert.equal((await h.ask("move", context)).status, "done");
		const { text, isError } = h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!;
		assert.equal(isError, false, text);
		assert.ok(
			text.includes("You'll work in /srv/moved on This device from your next run (after this answer)."),
			text,
		);
		const moved = { machine: before.machine, folder: "/srv/moved" };
		assert.deepEqual(await stored(), { location: moved, main: moved }, "the default and the main conversation");
		const recent = await t.host.get(AgentStore, {}, context);
		const folders = (await recent.recent.ofMachine.page({ person: by.person, machine: before.machine }, 10, context))
			.items;
		assert.ok(!folders.includes(ids.folder("/srv/moved")), "an agent's move is no person's recent folder");
	});

	it("takes a machine by name and refuses one no machine here has", async () => {
		const named = (await script(
			`return await tools.pi__sessions__agent__move({ folder: "/srv/named", machine: "This device" });`,
		)) as { folder: string };
		assert.equal(named.folder, "/srv/named");
		assert.deepEqual(
			await script(`return await tools.pi__sessions__agent__move({ folder: "/srv/x", machine: "nowhere" });`),
			{ error: `Error: pi__sessions__agent__move: no machine here is named or has the id "nowhere"` },
		);
	});
});
