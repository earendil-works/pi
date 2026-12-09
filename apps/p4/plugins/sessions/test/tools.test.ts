// The sessions plugin's tools for the agents (`tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, whose fixture gives them as the plugin's worker facet does). Session defaults: a make refused for a
// session's own agents (making them needs Admin there), made by agents Admin of a place, starting from those in effect
// there with the given fields replacing them (a field left out keeps the value inherited there, not the first one);
// read and edit by id, an edit refused below Admin with its fix; two edits of one script at once both hold (each
// changes only its fields, in the store's commit). Sessions: a make refused where the agents have no role, made where
// they may, its own agents Editor of it and the maker Admin, `shared: false` making it Private. The agent's model:
// `set_model` writes the calling conversation's choice on the server's agent thing, a thinking level alone keeping the
// model it runs on now and a model (by a model mention's ids) keeping its thinking level; a call naming nothing, and a
// model the session's providers don't offer, are refused; so is a call once the agents lost Configure (the reference
// decides at the call), and one sets again once it is back. On stand-ins: a subagent's call writes its own
// conversation's choice, the part left out as that conversation runs now; two calls at once each write the whole
// choice (the last commit wins); a thinking level alone with no model yet is refused, writing nothing.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Host,
	MAIN_CONVERSATION,
	type P4Principal,
	type Party,
	Plain,
	type Reference,
	SessionDefaultsKind,
	type SessionId,
	sessionOf,
	until,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import {
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type SessionObjects,
	withChordHost,
} from "@earendil-works/p4/v1/worker";
import { within } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import type { Role } from "../../things/rungs.ts";
import { FIRST_DEFAULTS, type SessionDefaults } from "../contract.ts";
import { AgentStore } from "../store.ts";
import { AGENT_THING_TOOLS } from "../tools.ts";

let t: TestServer;
let h: TestHarness;
let store: Reference<typeof ThingsStore>;
let agentStore: Reference<typeof AgentStore>;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [] }, context);
	store = await t.host.get(ThingsStore, {}, context);
	agentStore = await t.host.get(AgentStore, {}, context);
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

/** The calling conversation's own model choice as the server's agent thing has it, once it is `model`'s. */
async function chosenOnServer(model: string): Promise<unknown> {
	const objects = (await h.harness(context)).objects!;
	const list = await until(
		objects.agent.settings,
		(settings) => settings.rows.some((row) => row.conversation === MAIN_CONVERSATION && row.model?.model === model),
		within("the choice on the server", context),
	);
	return list.rows.find((row) => row.conversation === MAIN_CONVERSATION)?.model;
}

// The fixture's settings are fixed, so the conversation's Durable agent runs faux-1 at `off` in every case, whatever an
// earlier case wrote on the server: each case asserts only what it wrote.
describe("the agent's model", () => {
	it("sets the calling conversation's thinking level, its model kept as it runs now", async () => {
		const set = (await script(`return await tools.pi__sessions__agent__set_model({ thinking: "high" });`)) as {
			provider: string;
			model: string;
			thinking: string;
		};
		assert.deepEqual([set.model, set.thinking], ["faux-1", "high"], "the model kept as the conversation runs on it");
		assert.deepEqual(await chosenOnServer("faux-1"), set);
	});

	it("sets a model by the ids a model mention carries, the thinking level kept as it runs now", async () => {
		const set = await script(`
			// The provider the conversation runs on: the faux one's thing, as its choice names it.
			const { provider } = await tools.pi__sessions__agent__set_model({ thinking: "off" });
			return await tools.pi__sessions__agent__set_model({ model: { provider, model: "faux-thinking" } });
		`);
		assert.deepEqual(await chosenOnServer("faux-thinking"), set);
		assert.equal((set as { thinking: string }).thinking, "off");
	});

	it("refuses a call naming nothing, and a model the session's providers don't offer", async () => {
		assert.deepEqual(
			await script("return await tools.pi__sessions__agent__set_model({});"),
			{ error: "Error: sessions: set_model takes `model`, `thinking` or both" },
			"a call naming nothing is refused",
		);
		const refused = (await script(`
			const { provider } = await tools.pi__sessions__agent__set_model({ thinking: "off" });
			return await tools.pi__sessions__agent__set_model({ model: { provider, model: "faux-missing" } });
		`)) as { error: string };
		assert.match(refused.error, /is not offered to session/);
	});

	it("refuses once the agents lose Configure on their agent thing, and sets again once it is back", async () => {
		const agentThing = (await agentStore.agents.ofSession.page({ session: sessionOf(h.workspace) }, 1, context))
			.items[0]!.agentThing;
		const objects = (await h.harness(context)).objects!;
		await store.setRole(
			{ workspace: h.workspace, thing: agentThing, party: agents(), role: "participant", source: by, by },
			context,
		);
		try {
			await until(
				objects.agent.state,
				() => !objects.agent.granted.has("configure"),
				within("Configure gone", context),
			);
			assert.deepEqual(
				await script(`return await tools.pi__sessions__agent__set_model({ thinking: "low" });`),
				{ error: "Error: sessions: you may not choose this session's models (ask a person for Configure)" },
				"refused while Configure is gone",
			);
		} finally {
			await store.unsetRole({ workspace: h.workspace, thing: agentThing, party: agents() }, context);
		}
		await until(objects.agent.state, () => objects.agent.granted.has("configure"), within("Configure back", context));
		const set = (await script(`return await tools.pi__sessions__agent__set_model({ thinking: "low" });`)) as {
			thinking: string;
		};
		assert.equal(set.thinking, "low");
	});
});

/**
 * `set_model` on stand-ins: the agent thing as held (live, Configure granted, its `setModel` recorded) and a call from
 * conversation `conversationId` whose agent runs `agent` now. Only what the tool reads of them is given.
 */
function stubbedSetModel(conversationId: number, agent: { model?: object; thinkingLevel: string }) {
	const written: unknown[] = [];
	const ref = {
		state: { value: { kind: "live" } },
		granted: new Set(["read", "configure"]),
		setModel: async (args: unknown) => {
			written.push(args);
			return null;
		},
	};
	const objects = { here: undefined, agent: ref, given: undefined } as unknown as SessionObjects;
	const tool = AGENT_THING_TOOLS.tools(objects).find(({ name }) => name === "set-model")!;
	const api = { conversationId, agent: async () => agent };
	const host = { root: (fn: (scope: unknown) => Promise<unknown>) => fn({}) } as unknown as Host<P4Principal>;
	const run = (args: object) => tool.execute(args as never, api as never, withChordHost(host, context));
	return { written, run };
}

describe("the agent's model in another conversation", () => {
	it("writes the calling conversation's choice, the part left out as that conversation runs now", async () => {
		const runs = { model: { provider: "p1", modelId: "m1" }, thinkingLevel: "medium" };
		const thinking = stubbedSetModel(3, runs);
		await thinking.run({ thinking: "high" });
		const model = stubbedSetModel(3, runs);
		await model.run({ model: { provider: "p2", model: "m2" } });
		assert.deepEqual(
			[...thinking.written, ...model.written],
			[
				{ conversation: "3", model: { provider: "p1", model: "m1", thinking: "high" } },
				{ conversation: "3", model: { provider: "p2", model: "m2", thinking: "medium" } },
			],
			"the subagent's own choice, kept parts from its agent",
		);
	});

	it("writes the whole choice at each of two calls at once, the other's part as the conversation runs now", async () => {
		const runs = { model: { provider: "p1", modelId: "m1" }, thinkingLevel: "medium" };
		const both = stubbedSetModel(1, runs);
		await Promise.all([both.run({ thinking: "high" }), both.run({ model: { provider: "p2", model: "m2" } })]);
		// Neither merges the other's part: the last commit decides (a model choice is one value).
		assert.deepEqual(
			both.written,
			[
				{ conversation: "1", model: { provider: "p1", model: "m1", thinking: "high" } },
				{ conversation: "1", model: { provider: "p2", model: "m2", thinking: "medium" } },
			],
			"each call wrote the whole choice",
		);
	});

	it("refuses a thinking level alone for a conversation with no model yet, writing nothing", async () => {
		const none = stubbedSetModel(3, { thinkingLevel: "off" });
		await assert.rejects(none.run({ thinking: "high" }), /this conversation has no model yet: give `model`/);
		assert.deepEqual(none.written, []);
	});
});
