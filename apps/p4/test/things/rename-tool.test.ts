// The agents' `rename` tool (`rename-tool.ts`) on a real session's worker with a faux model, called from scripts: the
// session itself, a place where the agents are Editors and a thing living in the session are renamed, each answering
// the stored name; a place without a role (or none at all) is one refusal, a place where their role gives no Rename
// (Viewer) is refused as such, and a thing not living at the place is refused naming no place. A session named from its
// first message keeps a name an agent gave it first: the first-message naming renames only while the name is still
// its stand-in, and only clears the stand-in (`nameSession`, the sessions plugin's). Mutation rules:
// `test/mutations.ts` (`RENAME`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	sessionOf,
	type ThingId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { nameSession } from "../../plugins/sessions/first-message-name.ts";
import { AgentStore } from "../../plugins/sessions/store.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { Place } from "../plugins/places/contract.ts";

let t: TestServer;
let h: TestHarness;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let pi: WorkspaceId;
let store: Reference<typeof ThingsStore>;

before(async () => {
	t = await testServer({ plugins: ["test/plugins/places", TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [] }, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	store = await t.host.get(ThingsStore, {}, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const by = () => ({ kind: "person", person: owner.person }) as const;

/** The session's agents as a party. */
const agents = () => ({ kind: "agent", session: sessionOf(h.workspace) }) as const;

/** A workspace right below Pi, made by the owner. */
const plain = (name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: pi, name, input: {}, by: by() }, ctx))
				.workspace,
		context,
	);

/** A notebook named `name` made by the owner in `workspace`. */
const notebook = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), NotesKind, { workspace, name, input: {}, by: by() }, ctx)).thing,
		context,
	);

/** Workspace `workspace`'s name, as the server reads it. */
const nameOf = (workspace: WorkspaceId) =>
	t.host.root(async (ctx) => (await ctx.get(Workspace, { workspace })).info.value.name, context);

/** Thing `thing`'s name in the things store. */
async function thingName(thing: ThingId): Promise<string | undefined> {
	return (await store.things.one.page({ thing }, 1, context)).items[0]?.name;
}

/** Runs `code` as a script of the agents' next turn: its result's JSON value, or its error text. */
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
	assert.equal(isError, false, text);
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

describe("rename from a script", () => {
	it("renames the session, a place where the agents are Editors, and a thing living in the session", async () => {
		const place = await plain("Team");
		await store.setRole({ workspace: place, party: agents(), role: "editor", source: by(), by: by() }, context);
		const plan = await notebook(h.workspace, "Plan");
		const answers = await script(`
			const session = await tools.pi__things__workspace__rename({ name: "Deploy fix" });
			const place = await tools.pi__things__workspace__rename({ workspace: "${place}", name: "Release team" });
			const thing = await tools.pi__things__workspace__rename({ thing: "${plan}", name: "Release plan" });
			return { session, place, thing };
		`);
		assert.deepEqual(answers, {
			session: { name: "Deploy fix" },
			place: { name: "Release team" },
			thing: { name: "Release plan" },
		});
		assert.deepEqual(
			[await nameOf(h.workspace), await nameOf(place), await thingName(plan)],
			["Deploy fix", "Release team", "Release plan"],
		);
	});

	it("refuses a place without a role, one without Rename, and a thing not living at the place", async () => {
		const unseen = await plain("Elsewhere");
		const viewed = await plain("Viewed");
		await store.setRole({ workspace: viewed, party: agents(), role: "viewer", source: by(), by: by() }, context);
		const above = await notebook(pi, "From above");
		const { unseenPlace, gone, noRename, notHere } = (await script(`
			const why = (call) => call.then(() => "renamed", (e) => e.message);
			return {
				unseenPlace: await why(tools.pi__things__workspace__rename({ workspace: "${unseen}", name: "x" })),
				gone: await why(tools.pi__things__workspace__rename({ workspace: "w_nothing", name: "x" })),
				noRename: await why(tools.pi__things__workspace__rename({ workspace: "${viewed}", name: "x" })),
				notHere: await why(tools.pi__things__workspace__rename({ thing: "${above}", name: "x" })),
			};
		`)) as Record<string, string>;
		assert.equal(
			unseenPlace,
			`${unseen} is no place you have a role in (pi__things__workspace__workspaces lists them)`,
		);
		assert.equal(gone, unseenPlace!.replace(unseen, "w_nothing"));
		assert.match(noRename!, new RegExp(`^you may not rename at ${viewed}: your role there gives no Rename`));
		assert.match(notHere!, new RegExp(`^${above} is no thing living in ${h.workspace} that you can reach`));
		assert.deepEqual(
			[await nameOf(unseen), await nameOf(viewed), await thingName(above)],
			["Elsewhere", "Viewed", "From above"],
		);
	});

	it("keeps an agent's name on a session named from its first message: the naming finds no stand-in name", async () => {
		// A session made to be named by its first message, where the agents are Editors (as its own agents are).
		const named = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ workspace: pi, name: "Session", input: { nameFromFirstMessage: true }, by: by() },
						ctx,
					)
				).workspace,
			context,
		);
		await store.setRole({ workspace: named, party: agents(), role: "editor", source: by(), by: by() }, context);
		await script(
			`return await tools.pi__things__workspace__rename({ workspace: "${named}", name: "Agent's name" });`,
		);
		const agentStore = await t.host.get(AgentStore, {}, context);
		await t.host.root(
			(ctx) => nameSession(agentStore, t.host, sessionOf(named), "From the first message", ctx),
			context,
		);
		const [row] = (await agentStore.agents.ofSession.page({ session: sessionOf(named) }, 1, context)).items;
		assert.deepEqual([await nameOf(named), row?.standIn], ["Agent's name", ""]);
	});
});
