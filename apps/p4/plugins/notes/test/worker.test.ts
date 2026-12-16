// The notes kind's tools (target §6, §24), run by a real session's agents on a faux model (`testHarness`): notes is
// an acting kind, so nothing is held for it, and each tool opens its notebook for the call (`getThing`). `make` in
// the session with a first note, the agents Admin of it; at a place where they have a role; refused where they have
// none, and where their role is below the kind's `make`. `read` pages in the order; `add`, `edit`, `remove` and
// `order` change it, as the agents. A notebook they may only read refuses a write with what they may do and the fix; a
// role taken back between two calls refuses the second; an id of another kind is refused as unreachable. A mentioned
// notebook expands to its first page of notes, one per line, and says what it left out; one at a place where the
// agents have no role is unavailable: its id, no content.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentKind,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type Party,
	type Role,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ExpandedMention } from "@earendil-works/p4/v1/harness";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import {
	owner as machineOwner,
	Place,
	ROOT_CONVERSATION,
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
import { Expansion } from "@earendil-works/p4/v1/worker/mentions";
import { NotesKind } from "../contract.ts";

/** The notes plugin's folder: its worker facet is the session's. */
const NOTES = fileURLToPath(new URL("../", import.meta.url));

/** The mentions plugin: a notebook's mention expands on the session's worker. */
const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [NOTES, MENTIONS] }, context);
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

/** A notebook made in `workspace` by the machine's owner. */
const notebookIn = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), NotesKind, { workspace, name, input: {}, by }, ctx)).thing,
		context,
	);

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's text. */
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

describe("the notes kind's tools", () => {
	it("make a notebook with a first note (the agents Admin of it), then page, add, edit, remove, order", async () => {
		const result = (await script(`
			const { notebook } = await tools.pi__notes__notes__make({ name: "Plan", text: "1. rate-limit" });
			const first = await tools.pi__notes__notes__read({ notebook });
			const { note } = await tools.pi__notes__notes__add({ notebook, text: "2. retry" });
			await tools.pi__notes__notes__edit({ notebook, note, text: "2. retry twice" });
			await tools.pi__notes__notes__order({ notebook, order: "oldest" });
			const ordered = await tools.pi__notes__notes__read({ notebook });
			await tools.pi__notes__notes__remove({ notebook, note: first.rows[0].note });
			const last = await tools.pi__notes__notes__read({ notebook });
			const texts = (page) => page.rows.map((r) => r.text);
			return { notebook, first: texts(first), ordered: texts(ordered), last: texts(last) };
		`)) as { notebook: string; first: string[]; ordered: string[]; last: string[] };
		assert.deepEqual(
			[result.first, result.ordered, result.last],
			[["1. rate-limit"], ["1. rate-limit", "2. retry twice"], ["2. retry twice"]],
		);
		const rows = await store.rolesAt(result.notebook as never, context);
		assert.ok(rows.some(({ party, role }) => party.kind === "agent" && role === "admin"));
	});

	it("make at a place with a role, refuse one without and one where the role is below the kind's make", async () => {
		const [editing, none, participating] = [
			await place("Editing", "editor"),
			await place("None"),
			await place("Participating", "participant"),
		];
		const made = await script(
			`return await tools.pi__notes__notes__make({ workspace: "${editing}", name: "There" });`,
		);
		assert.ok("notebook" in (made as object));
		assert.deepEqual(
			[
				await script(`return await tools.pi__notes__notes__make({ workspace: "${none}", name: "x" });`),
				await script(`return await tools.pi__notes__notes__make({ workspace: "${participating}", name: "x" });`),
			],
			[
				{ error: `Error: ${none} is no place you have a role in (pi__things__workspace__workspaces lists them)` },
				{
					error:
						`Error: you may not make pi__notes__notes in ${participating}: making it needs Editor there ` +
						`(agents)`,
				},
			],
		);
	});

	it("refuse a write where the agents may only read, with the fix, and once their role is taken back", async () => {
		const viewed = await place("Viewed", "viewer");
		const read = await notebookIn(viewed, "Read only");
		assert.deepEqual(await script(`return await tools.pi__notes__notes__add({ notebook: "${read}", text: "x" });`), {
			error: `Error: you may read ${read} but not write it (ask a person for a role there)`,
		});
		const edited = await place("Edited", "editor");
		const notes = await notebookIn(edited, "Notes");
		assert.ok(
			"note" in
				((await script(
					`return await tools.pi__notes__notes__add({ notebook: "${notes}", text: "a" });`,
				)) as object),
		);
		await store.setRole({ workspace: edited, party: agents(), role: "viewer", source: by, by }, context);
		assert.deepEqual(await script(`return await tools.pi__notes__notes__add({ notebook: "${notes}", text: "b" });`), {
			error: `Error: you may read ${notes} but not write it (ask a person for a role there)`,
		});
	});

	it("refuse an id of another kind as unreachable", async () => {
		// Session defaults at a place where the agents have a role (none is made in a session: it shapes nothing there).
		const workspace = await place("Another kind", "editor");
		const defaults = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						SessionDefaultsKind,
						{
							workspace,
							name: "Mine",
							input: { defaults: { model: null, location: null, shared: true, opensWith: null } },
							by,
						},
						ctx,
					)
				).thing,
			context,
		);
		assert.deepEqual(await script(`return await tools.pi__notes__notes__read({ notebook: "${defaults}" });`), {
			error:
				`Error: ${defaults} is no pi__notes__notes you can reach: it is gone, of another kind, or you have no ` +
				"role where it is (pi__things__workspace__things lists what you can reach here and above; " +
				"pi__things__workspace__workspaces where you have a role).",
		});
	});
});

describe("a mentioned notebook", () => {
	/** Notebook `notebook` mentioned as "@Plan", expanded on the session's worker as a send expands it. */
	const expanded = async (notebook: ThingId): Promise<ExpandedMention> => {
		await h.harness(context);
		const {
			mentions: [mention],
		} = await h.host.root(
			async (ctx) =>
				(await ctx.get(Expansion, {})).expand(
					{
						conversation: ROOT_CONVERSATION,
						text: "@Plan",
						mentions: [
							{
								// A thing kind's mention type is named as the kind (`thingMention`).
								type: NotesKind.name as string as MentionTypeName,
								subject: { workspace: h.workspace, thing: notebook },
								label: "Plan",
								at: 0,
								end: 5,
							},
						],
						deadline: (Date.now() + 10_000) as EpochMs,
					},
					ctx,
				),
			context,
		);
		return mention!;
	};
	const texts = (mention: ExpandedMention) =>
		mention.content.map((block) => (block.type === "text" ? block.text : ""));

	it("expands to its first page of notes, one per line, saying what is left; out of reach, unavailable", async () => {
		const { notebook } = (await script(`
			const { notebook } = await tools.pi__notes__notes__make({ name: "Plan", text: "1. rate-limit" });
			await tools.pi__notes__notes__add({ notebook, text: "2. retry" });
			return { notebook };
		`)) as { notebook: ThingId };
		assert.deepEqual(texts(await expanded(notebook)), [
			`<mention n="1" type="${agentKind(NotesKind.name)}" kind="${agentKind(NotesKind.name)}" thing="${notebook}" label="Plan">`,
			// In its order: newest first.
			"- 2. retry\n- 1. rate-limit",
			"</mention>",
		]);
		const long = (await script(`
			const { notebook } = await tools.pi__notes__notes__make({ name: "Long" });
			for (let i = 0; i < 51; i++) await tools.pi__notes__notes__add({ notebook, text: "n" + i });
			return { notebook };
		`)) as { notebook: ThingId };
		const cut = await expanded(long.notebook);
		assert.equal(cut.mention.outcome, "cut", "past the first page: cut");
		assert.match(
			texts(cut)[0]!,
			/cut="more notes; pi__notes__notes__read gives them"/,
			"the cut names the read tool",
		);
		assert.equal(texts(cut)[1]!.split("\n").length, 50, "the first page");
		const none = await notebookIn(await place("Elsewhere"), "Secret");
		const refused = await expanded(none);
		assert.deepEqual(
			[refused.mention.outcome, texts(refused).some((text) => text.includes(none))],
			["unavailable", true],
			"out of reach: its id, no content",
		);
	});
});
