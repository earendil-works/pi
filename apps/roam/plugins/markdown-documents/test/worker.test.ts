// The document kind's tools, run by a real session's agents on a faux model (`testHarness`): `make` in the session,
// with a first text or empty, no role of the agents' own on it; `write`, `edit` (on the text as it is now: a person's
// edit elsewhere in it since stays) and `read` on the live text as the agents; two edits a script runs at once both
// hold; an edit that doesn't apply writes nothing; a document they may only read refuses a write with what they may do
// and the fix. No answer names a version. A mentioned document expands to its text now, cut to the mention's budget
// with the tool that reads the rest.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type Party,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ExpandedMention } from "@earendil-works/pi-roam/v1/harness";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Expansion } from "@earendil-works/pi-roam/v1/worker/mentions";
import { type DocumentId, DocumentKind } from "../contract.ts";

/** The Markdown documents plugin's folder: its worker facet is the session's. */
const DOCUMENTS = fileURLToPath(new URL("../", import.meta.url));

/** The mentions plugin: a document's mention expands on the session's worker. */
const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let owner: Awaited<ReturnType<typeof machineOwner>>;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	by = { kind: "person", person: owner.person };
	h = await testHarness(t, { plugins: [DOCUMENTS, MENTIONS] }, context);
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

describe("the document kind's tools", () => {
	it("make a document (no role of the agents' own on it), then write, edit and read its live text", async () => {
		const result = (await script(`
			const made = await tools.pi__markdown_documents__document__make({ name: "Plan", markdown: "# One" });
			const first = await tools.pi__markdown_documents__document__read({ document: made.document });
			const wrote = await tools.pi__markdown_documents__document__write({ document: made.document, markdown: "# Two" });
			const edited = await tools.pi__markdown_documents__document__edit({ document: made.document, edits: [{ old: "Two", new: "Three" }] });
			const now = await tools.pi__markdown_documents__document__read({ document: made.document });
			return { made, first, wrote, edited, now };
		`)) as { made: { document: string }; first: unknown; wrote: unknown; edited: unknown; now: unknown };
		assert.deepEqual(
			[Object.keys(result.made), result.first, result.wrote, result.edited, result.now],
			[["document"], { markdown: "# One" }, {}, {}, { markdown: "# Three" }],
		);
		const rows = await store.rolesAt(result.made.document as ThingId, context);
		assert.ok(!rows.some(({ party }) => party.kind === "agent"), "no maker row for the agents");
	});

	it("make an empty document when given no Markdown", async () => {
		assert.deepEqual(
			await script(`
				const { document } = await tools.pi__markdown_documents__document__make({ name: "Blank" });
				return await tools.pi__markdown_documents__document__read({ document });
			`),
			{ markdown: "" },
		);
	});

	it("edit the text as it is now: a person's edit elsewhere since stays", async () => {
		const made = (await script(
			`return await tools.pi__markdown_documents__document__make({ name: "Shared", markdown: "# Title\\n\\nBody." });`,
		)) as { document: string };
		// A person edits the body after the agents read it; the agents then change the title.
		await t.host.root(
			async (ctx) =>
				(await ctx.get(DocumentKind.contract, { workspace: h.workspace, thing: made.document as DocumentId }))
					.edit!({ edits: [{ old: "Body.", new: "Body, edited." }] }, ctx),
			context,
			{ principal: owner },
		);
		await script(
			`return await tools.pi__markdown_documents__document__edit({ document: "${made.document}", edits: [{ old: "# Title", new: "# New title" }] });`,
		);
		assert.deepEqual(
			await script(`return await tools.pi__markdown_documents__document__read({ document: "${made.document}" });`),
			{ markdown: "# New title\n\nBody, edited." },
		);
	});

	it("keep both of two edits a script runs at once", async () => {
		const result = (await script(`
			const { document } = await tools.pi__markdown_documents__document__make({ name: "Both", markdown: "first\\nsecond" });
			await Promise.all([
				tools.pi__markdown_documents__document__edit({ document, edits: [{ old: "first", new: "FIRST" }] }),
				tools.pi__markdown_documents__document__edit({ document, edits: [{ old: "second", new: "SECOND" }] }),
			]);
			return await tools.pi__markdown_documents__document__read({ document });
		`)) as { markdown: string };
		assert.deepEqual(result, { markdown: "FIRST\nSECOND" });
	});

	it("refuse an edit that doesn't apply, writing nothing", async () => {
		const made = (await script(
			`return await tools.pi__markdown_documents__document__make({ name: "Twice", markdown: "a a" });`,
		)) as { document: string };
		assert.deepEqual(
			await script(
				`return await tools.pi__markdown_documents__document__edit({ document: "${made.document}", edits: [{ old: "a", new: "" }] });`,
			),
			{ error: 'Error: text: a replacement\'s old text is in the text more than once (give more of it): "a"' },
		);
		assert.deepEqual(
			await script(`return await tools.pi__markdown_documents__document__read({ document: "${made.document}" });`),
			{ markdown: "a a" },
		);
	});

	it("refuse a write where the agents may only read, with the fix", async () => {
		const viewed = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: pi, name: "Viewed", input: {}, by },
						ctx,
					)
				).workspace,
			context,
		);
		await store.setRole({ workspace: viewed, party: agents(), role: "viewer", source: by, by }, context);
		const document = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						DocumentKind,
						{ workspace: viewed, name: "Theirs", input: { markdown: "x" }, by },
						ctx,
					)
				).thing,
			context,
		);
		assert.deepEqual(
			await script(
				`return await tools.pi__markdown_documents__document__write({ document: "${document}", markdown: "y" });`,
			),
			{
				error: `Error: you may read ${document} but not write it (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
		);
	});
});

/** What the mention of `document` labelled `label` expands to: its text blocks, and the cut its block says. */
async function expanded(document: DocumentId, label: string): Promise<{ texts: string[]; cut: string | undefined }> {
	await h.harness(context);
	const {
		mentions: [mention],
	} = await h.host.root(
		async (ctx) =>
			(await ctx.get(Expansion, {})).expand(
				{
					conversation: ROOT_CONVERSATION,
					text: `@${label}`,
					mentions: [
						{
							// A thing kind's mention type is named as the kind (`thingMention`).
							type: DocumentKind.name as string as MentionTypeName,
							subject: { workspace: h.workspace, thing: document },
							label,
							at: 0,
							end: label.length + 1,
						},
					],
					deadline: (Date.now() + 10_000) as EpochMs,
				},
				ctx,
			),
		context,
	);
	const texts = (mention as ExpandedMention).content.map((block) => (block.type === "text" ? block.text : ""));
	// The cut, as the `<mention>` block's attribute says it to the model.
	return { texts, cut: /cut="([^"]*)"/.exec(texts[0] ?? "")?.[1] };
}

describe("a document's mention", () => {
	it("expands to its text now", async () => {
		const { document } = (await script(`
			const { document } = await tools.pi__markdown_documents__document__make({ name: "Mentioned", markdown: "# Q3" });
			await tools.pi__markdown_documents__document__write({ document, markdown: "# Q3\\n\\nNumbers are up." });
			return { document };
		`)) as { document: DocumentId };
		const { texts } = await expanded(document, "Mentioned");
		assert.equal(texts[1], "Text now:\n# Q3\n\nNumbers are up.");
	});

	it("cuts a long document at its budget, saying how much is left and which tool reads it", async () => {
		const lines = Array.from({ length: 2_000 }, (_, i) => `line ${i}`).join("\\n");
		const { document } = (await script(
			`return await tools.pi__markdown_documents__document__make({ name: "Long", markdown: "${lines}" });`,
		)) as { document: DocumentId };
		const { texts, cut } = await expanded(document, "Long");
		assert.ok(texts[1]?.startsWith("Text now:\nline 0\nline 1\n"), texts[1]?.slice(0, 40));
		assert.match(cut ?? "", /^\d+ more lines; pi__markdown_documents__document__read gives the whole document$/);
	});
});
