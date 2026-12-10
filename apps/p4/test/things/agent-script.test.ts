// The agents' tools end to end through code mode (target §6): one script on a real session's worker (`testHarness`,
// a faux model) looks for notebooks (none), makes one, adds a note and reads it back; the notebook lives in the session
// with the agents Admin of it, and the holding holds no notebook (notes is an acting kind). After a restart of the
// worker a second script reads it again. A make at a place without a role and a read of an id nothing has both reject
// in the script with their refusals' texts.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference, type WorkspaceId } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { HeldThings } from "@earendil-works/p4/v1/worker/harness";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { Place } from "../plugins/places/contract.ts";

/** The notes plugin's folder: its worker facet is the session's. */
const NOTES = fileURLToPath(new URL("../../plugins/notes/", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

before(async () => {
	t = await testServer({ plugins: ["test/plugins/places", TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [NOTES] }, context);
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
	it("looks, makes, adds and reads; the notebook the agents', none held; read again after a restart", async () => {
		const text = await script(`
			const before = await tools.pi__things__workspace__things({ kind: "pi__notes__notes" });
			const { notebook } = await tools.pi__notes__notes__make({ name: "Plan" });
			await tools.pi__notes__notes__add({ notebook, text: "1. rate-limit" });
			const page = await tools.pi__notes__notes__read({ notebook });
			return { before: before.length, notebook, notes: page.rows.map((row) => row.text) };
		`);
		const result = JSON.parse(text.slice(text.indexOf("{")));
		assert.deepEqual([result.before, result.notes], [0, ["1. rate-limit"]]);
		const place = (await store.places.one.page({ thing: result.notebook }, 1, context)).items[0];
		const rows = await store.roles.at.page({ at: result.notebook }, 10, context);
		assert.deepEqual(
			[place?.workspace, rows.items.find((row) => row.party.kind === "agent")?.role],
			[h.workspace, "admin"],
		);
		const held = (await h.host.registry(HeldThings, context)).value;
		assert.equal(held?.things.has(NotesKind.name), false, "notes are never held");
		await h.restart(context);
		assert.match(
			await script(`return await tools.pi__notes__notes__read({ notebook: "${result.notebook}" });`),
			/"text":"1\. rate-limit"/,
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
			const made = await tools.pi__notes__notes__make({ workspace: "${elsewhere}", name: "x" })
				.catch((e) => e.message);
			const read = await tools.pi__notes__notes__read({ notebook: "nothing" }).catch((e) => e.message);
			return { made, read };
		`);
		const { made, read } = JSON.parse(text.slice(text.indexOf("{")));
		assert.equal(made, `${elsewhere} is no place you have a role in (pi__things__workspace__workspaces lists them)`);
		assert.match(
			read,
			/^nothing is no pi__notes__notes you can reach: it is gone, of another kind, or you have no role/,
		);
	});
});
