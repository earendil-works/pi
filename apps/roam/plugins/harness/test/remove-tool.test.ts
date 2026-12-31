// The agents' `remove` tool (`remove-tool.ts`) on a real session's worker with a faux model, called from scripts: a
// document the agents made and one a person made in their session are deleted (their role there gives Move: Editors),
// and a place (the places test plugin's workspace) the agents made where they are Editors, each answering
// `{ removed: true }`; its details carry the name read before the remove. Refused: their own session and a place above
// it (Pi), a thing where their role gives no Move (Viewer), a thing they can't reach there or one coming down from
// above, and a workspace they have no role in (each one refusal, existing or not), and a call naming nothing. An
// archived session is deleted by its `archived` row's id and leaves that list; an archived workspace is refused without
// Move in its parent, inside an archived one, where they have no role and once gone. Mutation rules:
// `test/things/mutations.ts` (`REMOVE`) and this folder's `mutations.ts`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type AnyKind,
	BACKGROUND_CONTEXT as context,
	type KindName,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocsToolsKind } from "@earendil-works/pi-roam/v1/docs";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { AgentsFilesKind, InstructionsKind, SkillsKind, TemplatesKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import {
	ids,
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
} from "@earendil-works/pi-roam/v1/testing";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { fauxAssistantMessage, fauxText, fauxToolCall, withChordHost } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { REMOVE_TOOL } from "../remove-card.ts";
import { thingsExtension } from "./world.ts";

/** The plugins whose worker facets the session has: documents the agents make, and tool sets with their switches. */
const PLUGINS = ["markdown-documents", "docs", "tools", "subagents"].map((name) =>
	fileURLToPath(new URL(`../../${name}/`, import.meta.url)),
);

let t: TestServer;
let h: TestHarness;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let pi: WorkspaceId;
let store: TestThings;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [...PLUGINS, TEST_PLACES] }, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	store = await thingsStore(t.host, context);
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

/** A place right below Pi, made by the owner. */
const place = (name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: pi, name, input: {}, by: by() }, ctx))
				.workspace,
		context,
	);

/** A document named `name` made by the owner in `workspace`. */
const ownersDocument = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), DocumentKind, { workspace, name, input: {}, by: by() }, ctx))
				.thing,
		context,
	);

/** Whether thing `thing` still lives anywhere. */
async function lives(thing: ThingId): Promise<boolean> {
	return ((await store.thing(thing, context)) === undefined ? 0 : 1) > 0;
}

/** Runs `code` as a script of the agents' next turn: its result's JSON value. */
async function script(code: string): Promise<Record<string, unknown>> {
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

/** Calls `remove` itself with `args`, as the agents: its answer and the details it wrote. */
async function direct(args: { readonly thing: ThingId } | { readonly workspace: WorkspaceId }) {
	const extension = await thingsExtension(h.host, context);
	const tool = extension.tools!.find(({ name }) => name === REMOVE_TOOL)!;
	const written: unknown[] = [];
	// The one part of a tool call's api `remove` uses: its details.
	const api = {
		details: async (value: unknown) => {
			written.push(value);
		},
	};
	const answer = (await tool.execute(args as never, api as never, withChordHost(h.host, context))) as {
		structuredOutput: unknown;
	};
	return { answer: answer.structuredOutput, written };
}

describe("remove from a script", () => {
	it("deletes a thing the agents made, one a person made in their session, and a workspace they made", async () => {
		const team = await place("Team");
		await store.setRole({ workspace: team, party: agents(), role: "editor", source: by(), by: by() }, context);
		const persons = await ownersDocument(h.workspace, "Person's");
		const made = await script(`
			const { document } = await tools.pi__markdown_documents__document__make({ name: "Agent's" });
			const { workspace } = await tools.pi__test_places__place__make({ workspace: "${team}", name: "Scratch" });
			return { document, workspace };
		`);
		const answers = await script(`
			const own = await tools.pi__things__workspace__remove({ thing: "${made.document}" });
			const persons = await tools.pi__things__workspace__remove({ thing: "${persons}", workspace: "${h.workspace}" });
			const place = await tools.pi__things__workspace__remove({ workspace: "${made.workspace}" });
			return { own, persons, place };
		`);
		const removed = { removed: true };
		assert.deepEqual(answers, { own: removed, persons: removed, place: removed });
		assert.deepEqual([await lives(made.document as ThingId), await lives(persons)], [false, false]);
		const below = await store.children(team, context);
		assert.deepEqual(
			below.map((row) => row.workspace),
			[],
		);
	});

	/** A thing of `Kind` made by the owner in the session with `input`. */
	const ownersThing = async (Kind: Pick<AnyKind, "name">, input: object = {}, workspace = h.workspace) =>
		(await store.make({ workspace, kind: Kind.name, name: "Mine", input, by: by() }, context)) as unknown as ThingId;

	/** What a removal of each of `things` answered: `removed`, or the refusal. */
	const removals = (things: readonly ThingId[]) =>
		script(`
			const said = {};
			for (const thing of ${JSON.stringify(things)})
				said[thing] = await tools.pi__things__workspace__remove({ thing }).then(() => "removed", (error) => error.message);
			return said;
		`) as Promise<Record<ThingId, string>>;

	/** The session's agents' role in it. */
	const ownRole = (role: "admin" | "editor") =>
		store.setRole({ workspace: h.workspace, party: agents(), role, source: by(), by: by() }, context);

	it("refuses an Editor agent what it could not have made: a tool set, a settings thing, instructions, an MCP server", async () => {
		const made = [];
		for (const [Kind, input] of [
			[DocsToolsKind, { disabled: [] }],
			[CodingToolsKind, { disabled: [] }],
			[SubagentToolsKind, {}],
			[AgentsFilesKind, {}],
			[SkillsKind, {}],
			[TemplatesKind, {}],
			[{ name: ids.kind("pi.mcp.files") }, {}],
			[InstructionsKind, { text: "Be kind." }],
			[McpServerKind, { transport: { kind: "http", url: "https://mcp.example/mcp" } }],
		] as const)
			made.push(await ownersThing(Kind, input));
		const refused = await removals(made);
		for (const thing of made)
			assert.match(
				refused[thing]!,
				/needs Admin of agents at .* \(pi__things__workspace__ask_elevation asks/,
				thing,
			);
		assert.deepEqual(
			await Promise.all(made.map(lives)),
			made.map(() => true),
		);
		await ownRole("admin");
		const gone = await removals(made);
		await ownRole("editor");
		assert.deepEqual(
			Object.values(gone),
			made.map(() => "removed"),
		);
	});

	it("lets an Admin agent delete a set whose `manage` is off where it sits: Admin decides, not that switch", async () => {
		await ownRole("admin");
		const mine = await ownersThing(DocsToolsKind, { disabled: ["read", "manage"] });
		await h.held(mine, (held) => held.granted.has("use"), context);
		assert.equal((await removals([mine]))[mine], "removed");
		await ownRole("editor");
	});

	it("writes the removed thing's name, read before, as its details", async () => {
		const plan = await ownersDocument(h.workspace, "Plan");
		assert.deepEqual(await direct({ thing: plan }), {
			answer: { removed: true },
			written: [{ name: "Plan", removed: "thing" }],
		});
	});

	it("refuses its own session, a place above, no Move, what it can't reach, and nothing named", async () => {
		const viewed = await place("Viewed");
		await store.setRole({ workspace: viewed, party: agents(), role: "viewer", source: by(), by: by() }, context);
		const there = await ownersDocument(viewed, "There");
		const unseen = await place("Unseen");
		const elsewhere = await ownersDocument(unseen, "Elsewhere");
		const above = await ownersDocument(pi, "From above");
		const why = await script(`
			const why = (call) => call.then(() => "removed", (e) => e.message);
			const remove = tools.pi__things__workspace__remove;
			return {
				session: await why(remove({ workspace: "${h.workspace}" })),
				pi: await why(remove({ workspace: "${pi}" })),
				noMove: await why(remove({ thing: "${there}", workspace: "${viewed}" })),
				thingAway: await why(remove({ thing: "${elsewhere}" })),
				thingGone: await why(remove({ thing: "t_nothing" })),
				thingAbove: await why(remove({ thing: "${above}" })),
				placeAway: await why(remove({ workspace: "${unseen}" })),
				placeGone: await why(remove({ workspace: "w_nothing" })),
				nothing: await why(remove({})),
			};
		`);
		const own = "you can't remove your own session or a place above it";
		assert.deepEqual([why.session, why.pi], [own, own]);
		assert.match(
			String(why.noMove),
			new RegExp(`^you may not remove ${there}: your role where it lives gives no Move`),
		);
		assert.match(
			String(why.thingAway),
			new RegExp(`^${elsewhere} is no thing living in ${h.workspace} that you can reach`),
		);
		assert.equal(why.thingGone, String(why.thingAway).replace(elsewhere, "t_nothing"));
		assert.equal(why.thingAbove, String(why.thingAway).replace(elsewhere, above));
		assert.equal(
			why.placeAway,
			`${unseen} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
		);
		assert.equal(why.placeGone, String(why.placeAway).replace(unseen, "w_nothing"));
		assert.match(String(why.nothing), /give `thing`/);
		assert.deepEqual([await lives(there), await lives(elsewhere), await lives(above)], [true, true, true]);
	});
});

describe("remove of an archived workspace from a script", () => {
	/** A place right below Pi where the session's agents have role `role`. */
	async function placeWithAgents(name: string, role: "editor" | "viewer"): Promise<WorkspaceId> {
		const made = await place(name);
		await store.setRole({ workspace: made, party: agents(), role, source: by(), by: by() }, context);
		return made;
	}

	/** A workspace of kind `kind` right below `parent`, made by the owner. */
	const below = (parent: WorkspaceId, name: string, kind: KindName = Place.name) =>
		store.makeWorkspace({ workspace: parent, kind, name, input: {}, by: by() }, context);

	/** Archives `workspace`, right below `parent`, as server code, once its make is through (refused before). */
	const archive = (parent: WorkspaceId, workspace: WorkspaceId) =>
		eventually(
			() =>
				store.setArchived({ parent, workspace, archived: true }, context).then(
					() => true,
					(error: Error) => {
						if (error.message.endsWith("is still being made")) return false;
						throw error;
					},
				),
			(archived) => archived,
		);

	/** Which of `workspaces` are archived now; one that is gone for good is no longer among them. */
	const archivedOf = async (workspaces: readonly WorkspaceId[]) =>
		(
			await t.host.root(
				async (ctx) => (await ctx.get(Things, {})).archivedOf({ workspaces: [...workspaces] }, ctx),
				context,
			)
		)
			.filter(({ archived }) => archived)
			.map(({ workspace }) => workspace)
			.sort();

	it("deletes an archived session by its row's id: it leaves the archived list, the others stay", async () => {
		const team = await placeWithAgents("Shelf", "editor");
		const old = await below(team, "Old", SessionWorkspace.name);
		const kept = await below(team, "Kept", SessionWorkspace.name);
		await archive(team, old);
		await archive(team, kept);
		const said = await script(`
			const list = async () =>
				(await tools.pi__things__workspace__archived({ workspace: "${team}" })).rows.map((row) => row.workspace);
			const before = await list();
			const removed = await tools.pi__things__workspace__remove({ workspace: "${old}" }).catch((e) => e.message);
			return { before, removed, after: await list() };
		`);
		assert.deepEqual(
			said,
			{ before: [kept, old], removed: { removed: true }, after: [kept] },
			"an archived session is deleted",
		);
		assert.deepEqual(await archivedOf([old, kept]), [kept], "gone for good, the other still archived");
	});

	it("writes the archived workspace's name as its details", async () => {
		const team = await placeWithAgents("Attic", "editor");
		const plan = await below(team, "Plan");
		await archive(team, plan);
		assert.deepEqual(await direct({ workspace: plan }), {
			answer: { removed: true },
			written: [{ name: "Plan", removed: "workspace" }],
		});
	});

	it("refuses one without Move in its parent, inside an archived one, where it has no role, and once gone", async () => {
		const viewed = await placeWithAgents("Glass", "viewer");
		const shelved = await below(viewed, "Shelved");
		await archive(viewed, shelved);
		const team = await placeWithAgents("Loft", "editor");
		const old = await below(team, "Old");
		const inside = await below(old, "Inside");
		await archive(old, inside);
		await archive(team, old);
		const gone = await below(team, "Gone");
		await archive(team, gone);
		const unseen = await place("Dark");
		const away = await below(unseen, "Away");
		await archive(unseen, away);
		const why = await script(`
			const why = (workspace) =>
				tools.pi__things__workspace__remove({ workspace }).then(() => "removed", (e) => e.message);
			return {
				noMove: await why("${shelved}"),
				inside: await why("${inside}"),
				away: await why("${away}"),
				first: await why("${gone}"),
				gone: await why("${gone}"),
			};
		`);
		assert.match(
			String(why.noMove),
			new RegExp(`^you may not remove ${shelved}: your role where it lives gives no Move`),
			"no Move in its parent refused",
		);
		const none = (workspace: WorkspaceId) =>
			`${workspace} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`;
		assert.deepEqual(
			[why.inside, why.away, why.first, why.gone],
			[none(inside), none(away), "removed", none(gone)],
			"one refusal for every one it can't find",
		);
		const all = [shelved, old, inside, away];
		assert.deepEqual(await archivedOf(all), [...all].sort(), "the refused ones still archived");
	});
});
