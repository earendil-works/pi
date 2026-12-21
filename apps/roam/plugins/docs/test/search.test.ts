// Code mode's tool search finds the docs (`docs-tools.ts`' wording): over a representative catalog (the built-in
// plugins giving agents tools, as `test/agent-tool-names.test.ts` loads them, plus the control plugin and this one),
// a search for how to build a plugin, what Pi Roam is, or documentation ranks `pi__docs__tools__list` among its first two hits,
// the ranking `api({ query })` shows.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

/** A built-in plugin's folder. */
const folder = (name: string) => fileURLToPath(new URL(`../../${name}/`, import.meta.url));

/** The built-in plugins whose worker facets give the agent tools (`agent-tool-names.test.ts`'s), control, docs. */
const PLUGINS = [
	"mentions",
	"markdown-documents",
	"tools",
	"coding",
	"providers",
	"environments",
	"prompt",
	"terminals",
	"ports",
	"search",
	"control",
	"docs",
].map(folder);

let t: TestServer;
let h: TestHarness;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: PLUGINS }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The first two hits of code mode's tool search for `query`, by name, as a script gets them. */
async function firstTwo(query: string): Promise<string[]> {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `return (await searchTools(${JSON.stringify(query)}, { limit: 2 })).map((hit) => hit.name);`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const text = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!.text;
	return JSON.parse(text.slice(text.indexOf("["))) as string[];
}

describe("the tool search", () => {
	for (const query of ["how to build a plugin for Pi Roam", "what is Pi Roam", "documentation"])
		it(`ranks pi__docs__tools__list among the first two hits for "${query}"`, async () => {
			const hits = await firstTwo(query);
			assert.ok(hits.includes("pi__docs__tools__list"), hits.join(", "));
		});
});
