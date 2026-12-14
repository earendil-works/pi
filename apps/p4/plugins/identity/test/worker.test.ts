// The identity plugin on a session's worker (`worker.ts`), run by a real session's agents on a faux model
// (`testHarness`) against a real server: every request carries the `identity` section, code mode lists the `docs`
// namespace, and a script lists the docs and reads Pi Roam's.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { IDENTITY_TEXT } from "../identity-section.ts";

/** The identity plugin's folder: its worker facet is the session's. */
const IDENTITY = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [IDENTITY] }, context);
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

describe("the agents' identity and docs", () => {
	it("tells every request what the agent is, and lists the docs namespace", async () => {
		h.respond([fauxAssistantMessage([fauxText("hi")])]);
		await h.ask("who are you?", context);
		assert.equal(h.sections().get("identity"), `<identity>\n${IDENTITY_TEXT}\n</identity>`);
		assert.match(h.sections().get("codemode")!, /\bdocs\b.*Pi Roam's docs/);
	});

	it("lists the docs and reads Pi Roam's from a script", async () => {
		const text = await script(
			"const listed = await tools.docs__list({});\n" +
				"const read = await tools.docs__read({ doc: 'identity:pi-roam' });\n" +
				"return { listed: listed.docs.map((d) => d.doc).includes('identity:pi-roam'), title: read.title };",
		);
		assert.match(text, /"listed":\s*true/);
		assert.match(text, /"title":\s*"Pi Roam"/);
	});

	it("refuses an unknown doc with where the ids are", async () => {
		assert.match(await script("return await tools.docs__read({ doc: 'nope' });"), /docs__list lists the docs/);
	});
});
