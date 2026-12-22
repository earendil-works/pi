// The session kind's own tools (`session-tools.ts`), run by a real session's agents on a faux model (`testHarness`): a
// make refused where the agents have no role, made where they may, its own agents Editor of it and no row of the maker
// agents' on it, `shared: false` making it Private (refused where they are only Editor, also when the nearest defaults
// keep it unshared, the refusal saying to pass `shared: true`). `read` and `edit`: a rename and what the session opens
// with read back as written; a thinking level alone keeps the model the conversation runs on (the fixture's faux-1) and
// writes the session's default and the conversation's own choice on the server's agent thing; a model by a model
// mention's ids with its level; a call naming nothing and a model the providers don't offer are refused; a field whose
// tick the agents lack refuses the call before any write (Share for `shared`; Configure, taken away, for the model,
// while a rename still passes). Moving with `location`: the main agent moves the session's default and the main
// conversation, saying it applies from the next tool call or request, a machine by name, an unknown one refused, no
// recent folder recorded for an agent's move. Another session (`session`): its model and location written through its
// agent thing where the agents are Editors (its default and its main conversation's own, a level alone keeping its
// model), its name through its Rename, and read back as that session's; refused without Configure there, where they
// have no role and for a workspace that is no session, nothing written; read where they are Viewers. On stand-ins: the
// main conversation writes the session's choice and its own, the part left out as it runs now; a subagent only its own,
// and never the session's other settings nor another session; two edits at once each write the whole choice (the last
// commit wins); a level alone with no model yet is refused, nothing written.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	agentKind,
	BACKGROUND_CONTEXT as context,
	type Host,
	type Party,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type SessionId,
	sessionOf,
	until,
	type ViewId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner as machineOwner,
	Place,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, withChordHost } from "@earendil-works/pi-roam/v1/worker";
import type { SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionDefaultsKind, SessionWorkspace } from "../contract.ts";
import { sessionToolsOf } from "../session-tools.ts";
import { AgentStore } from "../store.ts";

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let agentStore: Reference<typeof AgentStore>;
let pi: WorkspaceId;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	by = { kind: "person", person: owner.person };
	h = await testHarness(t, { plugins: [] }, context);
	store = await thingsStore(t.host, context);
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

/** A workspace below Pi where the session's agents have `role` (none: no row). */
async function place(name: string, role?: Role): Promise<WorkspaceId> {
	const workspace = await t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: pi, name, input: {}, by }, ctx)).workspace,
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
	const rows = await store.rolesAt(at, context);
	return rows.find(({ party }) => party.kind === "agent" && party.session === session)?.role;
}

/** The session's workspace info as the server has it, once `done` holds. */
async function infoOnServer(done: (info: { readonly name: string }) => boolean) {
	return t.host.root(async (ctx) => {
		const workspace = await ctx.get(Workspace, { workspace: h.workspace });
		return until(workspace.info, done, within("the session's info", ctx));
	}, context);
}

/** The agent thing's default model and the main conversation's own, once both have thinking level `level`. */
async function modelsOnServer(level: string): Promise<{ readonly session: unknown; readonly main: unknown }> {
	const { agent } = (await h.harness(context)).objects!;
	const session = await until(agent.model, (model) => model?.thinking === level, within("the default", context));
	const settings = await until(
		agent.settings,
		(list) => list.rows.some((row) => row.conversation === ROOT_CONVERSATION && row.model?.thinking === level),
		within("the main conversation's own", context),
	);
	return { session, main: settings.rows.find((row) => row.conversation === ROOT_CONVERSATION)!.model };
}

describe("the session make", () => {
	it("refuses a place without a role; makes one: its agents Editor, none of the maker's, Private unshared at Admin", async () => {
		const none = await place("Nothing");
		assert.deepEqual(
			await script(`return await tools.pi__sessions__session__make({ workspace: "${none}", name: "x" });`),
			{
				error: `Error: ${none} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
		);
		const make = (workspace: WorkspaceId) =>
			script(`return await tools.pi__sessions__session__make({
				workspace: "${workspace}",
				name: "Login work",
				shared: false,
			});`);
		const editors = await place("Editors", "editor");
		const refusal =
			`Error: you may not make ${agentKind(SessionWorkspace.name)} in ${editors}: making it Private needs Admin ` +
			`there (agents; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it); pass \`shared: true\` to make it shared`;
		assert.deepEqual(await make(editors), { error: refusal }, "an Editor's unshared make: its fix");
		// The nearest session defaults keep sessions unshared: a make leaving `shared` out is refused alike.
		const defaults = { model: null, location: null, shared: false, opensWith: null };
		await store.make(
			{ kind: SessionDefaultsKind.name, workspace: editors, name: "Unshared", by, input: { defaults } },
			context,
		);
		assert.deepEqual(
			await script(
				`return await tools.pi__sessions__session__make({ workspace: "${editors}", name: "Login work" });`,
			),
			{ error: refusal },
			"the defaults' unshared make: its fix",
		);
		const project = await place("Project", "admin");
		const { session } = (await make(project)) as { session: WorkspaceId };
		assert.deepEqual(
			[
				await rowOf(session, sessionOf(h.workspace)),
				await rowOf(session, sessionOf(session)),
				(await store.workspace(session, context))?.private,
			],
			[undefined, "editor", true],
		);
	});
});

// The fixture's settings are fixed, so the conversation's Durable agent runs faux-1 at `off` in every case, whatever an
// earlier case wrote on the server: each case asserts only what it wrote.
describe("reading and editing the session", () => {
	it("renames the session and sets what it opens with; read gives them back", async () => {
		const name = `Deploy fix ${Date.now()}`;
		const view = "pi.things.settings" as ViewId;
		const edited = (await script(
			`return await tools.pi__sessions__session__configure({ name: "${name}", opensWith: "${view}" });`,
		)) as { name: string; opensWith: string };
		assert.deepEqual([edited.name, edited.opensWith], [name, view], "the edit answers what it wrote");
		const info = await infoOnServer((now) => now.name === name);
		const read = (await script("return await tools.pi__sessions__session__config({});")) as Record<string, unknown>;
		// Private once the make case gave its agents a role outside it (a session's agents with a role outside make it so).
		assert.deepEqual(
			[read.name, read.opensWith, read.shared],
			[name, view, info.present && !info.private],
			"read gives the session's settings",
		);
	});

	it("sets a thinking level alone on the running model, for the session and the conversation", async () => {
		const edited = (await script(`return await tools.pi__sessions__session__configure({ thinking: "high" });`)) as {
			model: { model: string; thinking: string };
		};
		assert.deepEqual([edited.model.model, edited.model.thinking], ["faux-1", "high"], "the running model kept");
		const { session, main } = await modelsOnServer("high");
		assert.deepEqual(
			[session, main],
			[edited.model, edited.model],
			"the session's default and the conversation's own",
		);
	});

	it("sets a model by the ids a model mention carries, with a level", async () => {
		const edited = (await script(`
			// The provider the conversation runs on: the faux one's thing, as its choice names it.
			const { model: { provider } } = await tools.pi__sessions__session__configure({ thinking: "off" });
			return await tools.pi__sessions__session__configure({ model: { provider, model: "faux-thinking", thinking: "low" } });
		`)) as { model: { model: string } };
		assert.equal(edited.model.model, "faux-thinking");
		assert.deepEqual((await modelsOnServer("low")).main, edited.model);
	});

	it("refuses a call naming nothing, and a model the session's providers don't offer", async () => {
		assert.deepEqual(
			await script("return await tools.pi__sessions__session__configure({});"),
			{
				error: "Error: sessions: configure takes at least one of name, model, thinking, location, shared, opensWith",
			},
			"a call naming nothing is refused",
		);
		const refused = (await script(`
			const { model: { provider } } = await tools.pi__sessions__session__configure({ thinking: "off" });
			return await tools.pi__sessions__session__configure({ model: { provider, model: "faux-missing", thinking: "off" } });
		`)) as { error: string };
		assert.match(refused.error, /is not offered to session/);
	});

	it("refuses a field whose tick the agents lack before writing any: Share, and Configure taken away", async () => {
		const name = `Untouched ${Date.now()}`;
		assert.deepEqual(
			await script(`return await tools.pi__sessions__session__configure({ name: "${name}", shared: false });`),
			{
				error: "Error: sessions: you may not make this session shared or Private: it needs Share (Admin) (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)",
			},
			"refused without Share",
		);
		const agentThing = (await agentStore.agents.ofSession.page({ session: sessionOf(h.workspace) }, 1, context))
			.items[0]!.agentThing;
		const { agent } = (await h.harness(context)).objects!;
		await store.setRole(
			{ workspace: h.workspace, thing: agentThing, party: agents(), role: "participant", source: by, by },
			context,
		);
		try {
			await until(agent.state, () => !agent.granted.has("configure"), within("Configure gone", context));
			assert.deepEqual(
				await script(`return await tools.pi__sessions__session__configure({ name: "${name}", thinking: "low" });`),
				{
					error: "Error: sessions: you may not choose this session's model or location: it needs Configure (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)",
				},
				"refused while Configure is gone",
			);
			// A rename needs Rename on the session, which the agents keep.
			const renamed = (await script(
				`return await tools.pi__sessions__session__configure({ name: "${name}" });`,
			)) as {
				name: string;
			};
			assert.equal(renamed.name, name);
		} finally {
			await store.unsetRole({ workspace: h.workspace, thing: agentThing, party: agents() }, context);
		}
		await until(agent.state, () => agent.granted.has("configure"), within("Configure back", context));
	});
});

describe("moving the session with edit", () => {
	/** The session's agent thing's row and its main conversation's own choice, as the server stored them. */
	const stored = async () => {
		const [row] = (await agentStore.agents.ofSession.page({ session: sessionOf(h.workspace) }, 1, context)).items;
		const own = (await agentStore.settings.ofAgentThing.page({ agentThing: row!.agentThing }, 10, context)).items;
		return {
			location: row!.location,
			main: own.find(({ conversation }) => conversation === ROOT_CONVERSATION)?.location,
		};
	};

	it("moves the session at once: its default and the main conversation, no recent folder", async () => {
		const before = (await stored()).location;
		assert.ok(before !== null, "the session works somewhere at first");
		const folder = join(t.home, "srv", "moved");
		await mkdir(folder, { recursive: true });
		// As an agent may type it: the server places it (`.` and the trailing separator gone, the machine's spelling).
		const typed = JSON.stringify(`${join(t.home, "srv")}/./moved/`);
		const moved = (await script(
			`return await tools.pi__sessions__session__configure({ location: { folder: ${typed} } });`,
		)) as { location: unknown; note: string };
		assert.equal(
			moved.note,
			`You work in ${folder} on This device from your next tool call or request.`,
			"the move answers the placed folder",
		);
		const location = { machine: before.machine, folder };
		assert.deepEqual(moved.location, location);
		assert.deepEqual(await stored(), { location, main: location }, "the default and the main conversation");
		const folders = (
			await agentStore.recent.ofMachine.page({ person: by.person, machine: before.machine }, 10, context)
		).items;
		assert.ok(!folders.includes(ids.folder(folder)), "an agent's move is no person's recent folder");
	});

	it("takes a machine by name and refuses one no machine here has, and a folder missing there", async () => {
		const folder = join(t.home, "srv", "named");
		await mkdir(folder, { recursive: true });
		const named = (await script(
			`return await tools.pi__sessions__session__configure({ location: { folder: ${JSON.stringify(folder)}, machine: "This device" } });`,
		)) as { location: { folder: string } };
		assert.equal(named.location.folder, folder);
		const missing = JSON.stringify(join(t.home, "srv", "missing"));
		assert.match(
			(
				(await script(
					`return await tools.pi__sessions__session__configure({ location: { folder: ${missing} } });`,
				)) as {
					error: string;
				}
			).error,
			/can't be placed: .*no such file or directory/,
			"a folder missing on the machine refused",
		);
		assert.deepEqual(
			await script(
				`return await tools.pi__sessions__session__configure({ location: { folder: "/srv/x", machine: "nowhere" } });`,
			),
			{ error: `Error: sessions: no machine here is named or has the id "nowhere"` },
			"an unknown machine refused",
		);
	});
});

describe("editing another session with edit", () => {
	/** A session the owner made in a new place where the session's agents have `role` (none: no row). */
	async function otherSession(name: string, role?: Role): Promise<{ project: WorkspaceId; session: WorkspaceId }> {
		const project = await place(`${name}'s place`, role);
		const session = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ workspace: project, name, input: { model: null, location: null }, by },
						ctx,
					)
				).workspace,
			context,
		);
		return { project, session };
	}

	/** Session `session`'s default model and location and its main conversation's own, as the server stored them. */
	const storedOf = async (session: WorkspaceId) => {
		const [row] = (await agentStore.agents.ofSession.page({ session: sessionOf(session) }, 1, context)).items;
		const own = (await agentStore.settings.ofAgentThing.page({ agentThing: row!.agentThing }, 10, context)).items;
		const main = own.find(({ conversation }) => conversation === ROOT_CONVERSATION);
		return { model: row!.model, location: row!.location, mainModel: main?.model, mainLocation: main?.location };
	};

	it("changes another session's model and location through its agent thing, as Editor there", async () => {
		const { project, session } = await otherSession("Other", "editor");
		const provider = await testModelProvider(t, { workspace: project, by: owner }, context);
		const folder = join(t.home, "srv", "other");
		await mkdir(folder, { recursive: true });
		const model = { provider, model: "faux-thinking", thinking: "low" };
		const edited = (await script(
			`return await tools.pi__sessions__session__configure({
				session: "${session}",
				model: ${JSON.stringify(model)},
				location: { folder: ${JSON.stringify(folder)}, machine: "This device" },
			});`,
		)) as { model: unknown; location: { folder: string }; note: string };
		assert.deepEqual([edited.model, edited.location.folder], [model, folder], "the edit answers what it wrote");
		assert.equal(
			edited.note,
			`Session ${session} works in ${folder} on This device from its next tool call or request.`,
		);
		const stored = await storedOf(session);
		assert.deepEqual(
			[stored.model, stored.mainModel, stored.location?.folder, stored.mainLocation?.folder],
			[model, model, folder, folder],
			"its default and its main conversation's own",
		);
		const level = (await script(
			`return await tools.pi__sessions__session__configure({ session: "${session}", thinking: "high" });`,
		)) as { model: unknown };
		assert.deepEqual(level.model, { ...model, thinking: "high" }, "a level alone keeps that session's model");
		const renamed = (await script(
			`return await tools.pi__sessions__session__configure({ session: "${session}", name: "Other, renamed" });`,
		)) as { name: string };
		assert.deepEqual(
			[renamed.name, (await store.workspace(session, context))?.name],
			["Other, renamed", "Other, renamed"],
			"renamed through its Workspace's Rename",
		);
		const read = (await script(`return await tools.pi__sessions__session__config({ session: "${session}" });`)) as {
			name: string;
			model: unknown;
			location: { folder: string };
		};
		assert.deepEqual(
			[read.name, read.model, read.location.folder],
			["Other, renamed", { ...model, thinking: "high" }, folder],
			"read gives that session's settings, not the calling conversation's",
		);
	});

	it("refuses without Configure there, where it has no role, a workspace that is no session; reads as Viewer", async () => {
		const viewed = await otherSession("Viewed", "viewer");
		const away = await otherSession("Away");
		const team = await place("Team", "editor");
		const before = await storedOf(viewed.session);
		const why = (code: string) => script(code) as Promise<{ readonly error?: string }>;
		const edit = (session: WorkspaceId, fields: string) =>
			why(`return await tools.pi__sessions__session__configure({ session: "${session}", ${fields} });`);
		assert.deepEqual(
			await edit(viewed.session, 'model: { provider: "p1", model: "m1", thinking: "high" }, name: "Renamed"'),
			{
				error: `Error: sessions: you may not choose session ${viewed.session}'s model or location: it needs Configure (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
			"no Configure on its agent thing",
		);
		assert.deepEqual(
			await edit(away.session, 'name: "x"'),
			{
				error: `Error: ${away.session} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
			"no role there",
		);
		assert.match(String((await edit(team, 'name: "x"')).error), new RegExp(`sessions: ${team} is no session`));
		const read = (session: WorkspaceId) =>
			why(`return await tools.pi__sessions__session__config({ session: "${session}" });`);
		assert.deepEqual(
			[((await read(viewed.session)) as { name?: string }).name, (await read(away.session)).error],
			[
				"Viewed",
				`Error: ${away.session} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			],
			"read needs only Read there; no role there is refused",
		);
		assert.deepEqual(
			[await storedOf(viewed.session), (await store.workspace(viewed.session, context))?.name],
			[before, "Viewed"],
			"nothing written",
		);
	});
});

/** A watchable standing at `value`; its watch ends when its context does. */
const standing = <T>(value: T) => ({
	watch: async () => ({ value, closed: new Promise(() => {}), start: () => {}, stop: async () => {} }),
});

/**
 * `edit` on stand-ins: the session's objects as held (its workspace granted `here`, its agent thing granted
 * `configure`, their writes recorded in `written`; the worker's settings naming `main` the main conversation) and a call from conversation
 * `conversationId` whose agent runs `running` now, a task owning it when `owned` (a subagent's), `rows` the
 * conversations' own choices. Only what the tool reads of them is given.
 */
function stubbedEdit(
	conversationId: number,
	running: { readonly model?: object; readonly thinkingLevel: string },
	here: readonly string[] = ["rename"],
	{
		owned = conversationId !== 1,
		main = ROOT_CONVERSATION,
		rows = [],
	}: { owned?: boolean; main?: ConversationKey; rows?: readonly object[] } = {},
) {
	const written: unknown[] = [];
	const record = (method: string) => async (args: unknown) => {
		written.push([method, args]);
		return null;
	};
	const workspace = {
		granted: new Set(here),
		info: { value: { present: true, name: "Agent", private: false, opensWith: null } },
		setName: record("setName"),
		setOpensWith: record("setOpensWith"),
		setPrivate: record("setPrivate"),
	};
	const agent = {
		granted: new Set(["read", "configure"]),
		model: { value: null },
		location: { value: null },
		settings: standing({ rows }),
		setModel: record("setModel"),
		moveLocation: record("moveLocation"),
	};
	const objects = { here: workspace, agent, given: undefined } as unknown as SessionObjects;
	// The worker's settings: only their `main` is read, once known.
	const settings = { value: { known: true, main }, ...standing({ known: true, main }) } as never;
	const tool = sessionToolsOf(settings)
		.tools(objects)
		.find(({ name }) => name === "configure")!;
	const record_ = { id: conversationId, ...(owned ? { owner: { taskId: 1, conversationId: 1 } } : {}) };
	const api = {
		conversationId,
		agent: async () => running,
		// The conversation's record, as the tool reads it in a commit that writes nothing.
		commit: async (fn: (tx: unknown) => unknown) => fn({ conversation: async () => record_ }),
	};
	const host = { root: (fn: (scope: unknown) => Promise<unknown>) => fn(context) } as unknown as Host<PiRoamPrincipal>;
	const run = (args: object) => tool.execute(args as never, api as never, withChordHost(host, context));
	return { written, run };
}

/** The conversation key of Durable's conversation 3: a subagent's, or (not owned) a branch of the session's tree. */
const THIRD = "3" as ConversationKey;

describe("editing the session on stand-ins", () => {
	const running = { model: { provider: "p1", modelId: "m1" }, thinkingLevel: "medium" };

	it("writes the main conversation's choice in one write, the part left out as it runs now", async () => {
		const edit = stubbedEdit(1, running);
		await edit.run({ thinking: "high" });
		const choice = { provider: "p1", model: "m1", thinking: "high" };
		assert.deepEqual(
			edit.written,
			[["setModel", { conversation: ROOT_CONVERSATION, model: choice }]],
			"the calling conversation's own, one write (the store sets the session's default with main's), the model it runs on kept",
		);
	});

	it("writes a subagent's own choice only, and refuses it the session's other settings", async () => {
		const edit = stubbedEdit(3, running);
		await edit.run({ thinking: "high" });
		assert.deepEqual(
			edit.written,
			[["setModel", { conversation: THIRD, model: { provider: "p1", model: "m1", thinking: "high" } }]],
			"a subagent's own choice, not the session's",
		);
		await assert.rejects(
			edit.run({ name: "x" }),
			/a subagent changes only its own model and location/,
			"a subagent is refused the session's name",
		);
		await assert.rejects(
			edit.run({ session: "w-other", thinking: "low" }),
			/a subagent changes only its own model and location/,
			"a subagent is refused another session",
		);
		assert.equal(edit.written.length, 1, "nothing more written");
	});

	it("answers a model reset (null) as the server wrote it, a level beside it ignored", async () => {
		const filled = { provider: "p2", model: "m2", thinking: "low" };
		const edit = stubbedEdit(3, running, ["rename"], { rows: [{ conversation: THIRD, model: filled }] });
		const { structuredOutput } = (await edit.run({ model: null, thinking: "high" })) as {
			structuredOutput?: { model?: unknown };
		};
		assert.deepEqual(edit.written, [["setModel", { conversation: THIRD, model: null }]], "the server fills it in");
		assert.deepEqual(structuredOutput?.model, filled, "the model the server wrote");
	});

	it("writes the whole choice at each of two edits at once", async () => {
		const edit = stubbedEdit(1, running);
		await Promise.all([
			edit.run({ thinking: "high" }),
			edit.run({ model: { provider: "p2", model: "m2", thinking: "low" } }),
		]);
		// Neither merges the other's part: the last commit decides (a model choice is one value).
		const models = edit.written.map((entry) => (entry as [string, { model: unknown }])[1].model);
		const wholes = [
			{ provider: "p1", model: "m1", thinking: "high" },
			{ provider: "p2", model: "m2", thinking: "low" },
		];
		assert.deepEqual(
			wholes.map((whole) => models.filter((model) => isDeepStrictEqual(model, whole)).length),
			[1, 1],
			"each edit wrote the whole choice once: the main conversation's, the session's with it in the store's one write",
		);
	});

	it("writes the session's choice from the main conversation the agent thing names, a moved one", async () => {
		const edit = stubbedEdit(3, running, ["rename"], { owned: false, main: THIRD });
		await edit.run({ thinking: "high", name: "Moved" });
		const choice = { provider: "p1", model: "m1", thinking: "high" };
		assert.deepEqual(
			edit.written,
			[
				["setModel", { conversation: THIRD, model: choice }],
				["setName", { name: "Moved" }],
			],
			"the session's choice from the moved main",
		);
	});

	it("lets a top-level conversation that is not main rename the session, its model its own", async () => {
		const edit = stubbedEdit(3, running, ["rename"], { owned: false });
		await edit.run({ thinking: "high", name: "Branch" });
		assert.deepEqual(edit.written, [
			["setModel", { conversation: THIRD, model: { provider: "p1", model: "m1", thinking: "high" } }],
			["setName", { name: "Branch" }],
		]);
	});

	it("refuses a level alone for a conversation with no model yet, and a field without its tick, writing nothing", async () => {
		const none = stubbedEdit(1, { thinkingLevel: "off" });
		await assert.rejects(none.run({ thinking: "high" }), /this conversation has no model yet: give `model`/);
		const unshared = stubbedEdit(1, running);
		await assert.rejects(unshared.run({ name: "x", shared: false }), /it needs Share \(Admin\)/);
		assert.deepEqual([...none.written, ...unshared.written], [], "nothing written");
	});
});
