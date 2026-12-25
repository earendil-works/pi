// The prompt kinds' tools for the agents (`agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, the prompt plugin's worker facet). A session's own agents (Editor of their session) make no
// instructions, refused with the fix; at Admin they make instructions in their session, whose text reaches their next
// request, read them and replace the text with `write`. Skills made in the session start from those in effect (Pi's,
// both on) with the switches given replacing theirs, and a second make there is refused (one per place); `set`
// changes only the switches given, and two sets of one script at once both hold. AGENTS.md files and prompt templates
// make and set the same way.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	NO_KIND,
	type Party,
	type Role,
	sessionOf,
	ThingsList,
} from "@earendil-works/pi-roam/v1";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { AgentsFilesKind, InstructionsKind, SkillsKind, TemplatesKind } from "../contract.ts";

/** The prompt plugin's folder: its worker facet is the session's. */
const PROMPT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [PROMPT] }, context);
	store = await thingsStore(t.host, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's agents, as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** The session's agents at `role` there, and none of the prompt kinds' things of its own. */
async function fresh(role: Role) {
	await store.setRole({ workspace: h.workspace, party: agents(), role, source: by, by }, context);
	for (const thing of await ownThings()) await store.remove({ workspace: h.workspace, thing }, context);
}

/** The prompt plugin's kinds. */
const PROMPT_KINDS = new Set<string>([
	InstructionsKind.name,
	SkillsKind.name,
	AgentsFilesKind.name,
	TemplatesKind.name,
]);

/** The prompt kinds' things living in the session, read as the server. */
const ownThings = () =>
	t.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: h.workspace, kind: NO_KIND, from: "here" });
		// The list is sent only while followed: one look, then let go.
		const listed = await things.list.watch(ctx);
		const rows = listed.value.rows.filter((row) => PROMPT_KINDS.has(row.kind)).map((row) => row.thing);
		await listed.stop();
		return rows;
	}, context);

/** Runs `code` as a script of the agents' next turn: its value parsed, or `{ error }` with its error's text. */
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
	return isError ? { error: text } : JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

describe("instructions", () => {
	it("are refused to a session's own agents (Editor), with the fix", async () => {
		await fresh("editor");
		const refused = await script(`return await tools.pi__prompt__instructions__make({ name: "Rules", text: "a" });`);
		assert.match(String(refused.error), /Admin/);
	});

	it("at Admin are made, reach the next request, are read and written whole", async () => {
		await fresh("admin");
		const made = await script(
			`return await tools.pi__prompt__instructions__make({ name: "Rules", text: "Answer in haiku." });`,
		);
		const instructions = JSON.stringify(made.instructions);
		await eventually(
			async () => {
				await script("return {};");
				return h.sections().get("workspace_instructions") ?? "";
			},
			(section) => section.includes("Answer in haiku."),
		);
		assert.deepEqual(
			await script(
				`await tools.pi__prompt__instructions__write({ instructions: ${instructions}, text: "Answer in prose." });
				return await tools.pi__prompt__instructions__read({ instructions: ${instructions} });`,
			),
			{ text: "Answer in prose." },
		);
	});
});

describe("skills", () => {
	beforeEach(() => fresh("admin"));

	it("are made from those in effect, the switches given replacing theirs, one per place", async () => {
		const made = await script(`return await tools.pi__prompt__skills__make({ switches: { project: false } });`);
		const skills = JSON.stringify(made.skills);
		assert.deepEqual(await script(`return await tools.pi__prompt__skills__config({ skills: ${skills} });`), {
			switches: { user: true, project: false },
			manage: true,
		});
		const again = await script(`return await tools.pi__prompt__skills__make({});`);
		assert.match(String(again.error), /already/);
		// Admin there already: an elevation gives nothing more, so the refusal doesn't offer one.
		assert.doesNotMatch(String(again.error), /ask_elevation/);
	});

	it("set only the switches given, two sets at once both holding", async () => {
		const { skills } = await script(`return await tools.pi__prompt__skills__make({});`);
		const id = JSON.stringify(skills);
		await script(
			`await Promise.all([
				tools.pi__prompt__skills__configure({ skills: ${id}, switches: { user: false } }),
				tools.pi__prompt__skills__configure({ skills: ${id}, switches: { project: false } }),
			]);
			return {};`,
		);
		assert.deepEqual(await script(`return await tools.pi__prompt__skills__config({ skills: ${id} });`), {
			switches: { user: false, project: false },
			manage: true,
		});
	});
});

describe("AGENTS.md files and prompt templates", () => {
	beforeEach(() => fresh("admin"));

	it("are made and set as skills are", async () => {
		const files = await script(
			`const { agentsFiles } = await tools.pi__prompt__agents_files__make({ switches: { workingFolder: false } });
			await tools.pi__prompt__agents_files__configure({ agentsFiles, switches: { serverGlobal: false } });
			return await tools.pi__prompt__agents_files__config({ agentsFiles });`,
		);
		assert.deepEqual(files, {
			switches: { serverGlobal: false, machineGlobal: true, workingFolder: false },
			manage: true,
		});
		const templates = await script(
			`const { templates } = await tools.pi__prompt__templates__make({});
			await tools.pi__prompt__templates__configure({ templates, switches: { project: false } });
			return await tools.pi__prompt__templates__config({ templates });`,
		);
		assert.deepEqual(templates, { switches: { user: true, project: false }, manage: true });
	});
});
