// The agents' tools end to end through code mode (target §6): one script on a real session's worker (`testHarness`, a
// faux model) looks for documents (none), makes one, writes a version and reads it back; the document lives in the
// session with no row of the agents' own on it, and the holding holds no document (documents are an acting kind). After
// a restart of the worker a second script reads it again. A make at a place without a role and a read of an id nothing
// has both reject in the script with their refusals' texts.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { HeldThings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ThingsStore } from "../../src/things/contract.server.ts";

/** The Markdown documents plugin's folder: its worker facet is the session's. */
const DOCUMENTS = fileURLToPath(new URL("../../plugins/markdown-documents/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [DOCUMENTS] }, context);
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

/** Runs `code` as a script of the agents' next turn: its result's text. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	return h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!.text;
}

describe("a script with the agents' tools", () => {
	it("looks, makes, writes and reads; the document in the session, no row of the agents' on it, none held; read again after a restart", async () => {
		const text = await script(`
			const before = await tools.pi__things__workspace__things({ kind: "pi__markdown_documents__document" });
			const { document } = await tools.pi__markdown_documents__document__make({ name: "Plan" });
			await tools.pi__markdown_documents__document__write({ document, markdown: "1. rate-limit" });
			const read = await tools.pi__markdown_documents__document__read({ document });
			return { before: before.length, document, read: read.markdown };
		`);
		const result = JSON.parse(text.slice(text.indexOf("{")));
		assert.deepEqual([result.before, result.read], [0, "1. rate-limit"]);
		const place = (await store.places.one.page({ thing: result.document }, 1, context)).items[0];
		const rows = await store.roles.at.page({ at: result.document }, 10, context);
		assert.deepEqual(
			[place?.workspace, rows.items.find((row) => row.party.kind === "agent")?.role],
			[h.workspace, undefined],
		);
		const held = (await h.host.registry(HeldThings, context)).value;
		assert.equal(held?.things.has(DocumentKind.name), false, "documents are never held");
		await h.restart(context);
		assert.match(
			await script(`return await tools.pi__markdown_documents__document__read({ document: "${result.document}" });`),
			/"markdown":"1\. rate-limit"/,
		);
	});

	it("rejects a make where the agents have no role and a read of nothing, with the refusals' texts", async () => {
		const elsewhere = await t.host.root(async (ctx) => {
			const by = { kind: "person", person: (await store.machineOwner({}, ctx)).person } as const;
			const made = await makeWorkspace(
				await ctx.get(Things, {}),
				Place,
				{ workspace: pi, name: "Elsewhere", input: {}, by },
				ctx,
			);
			return made.workspace;
		}, context);
		const text = await script(`
			const made = await tools.pi__markdown_documents__document__make({ workspace: "${elsewhere}", name: "x" })
				.catch((e) => e.message);
			const read = await tools.pi__markdown_documents__document__read({ document: "nothing" }).catch((e) => e.message);
			return { made, read };
		`);
		const { made, read } = JSON.parse(text.slice(text.indexOf("{")));
		assert.equal(
			made,
			`${elsewhere} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
		);
		assert.match(
			read,
			/^nothing is no pi__markdown_documents__document you can reach: it is gone, of another kind, or you have no role/,
		);
	});
});
