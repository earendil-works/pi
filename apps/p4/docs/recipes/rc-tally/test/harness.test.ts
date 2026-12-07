// The tally part with an agent on a faux model (`testHarness`, as a third party tests it: only `/v1*` imports): a
// script counts a tally the agent holds, and the prompt section shows the new count.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { TallyKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	// The test model provider gives the agent its faux model; the harness's worker loads the tally's worker facet.
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	// The server closes also when the harness's close throws (that failure still fails the case).
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("counts a tally from a script, and the prompt shows the new count", async () => {
	// A tally where the agent works: its agents are Editors there, so they have Count (Participant) and the worker
	// holds it, a moment after the make.
	const { person } = await owner(t, context);
	const tally = await t.host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const things = await ctx.get(Things, {});
		return (await makeThing(things, TallyKind, { workspace: h.workspace, name: "Laps", input: {}, by }, ctx)).thing;
	}, context);
	await h.held(tally, (held) => held.granted.has("write"), context);
	// The model's answers: a script calling the tally's tools, then a plain answer.
	const code =
		"const [laps] = await tools.acme__tally__tally__list({}); return await tools.acme__tally__tally__add({ tally: laps.tally, by: 2 });";
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Counted.")]),
	]);
	assert.equal((await h.ask("Count two laps.", context)).status, "done");
	assert.match(h.results()[0]!.text, /"count":2/);
	// The section renders before each request: the next one shows the count.
	h.respond([fauxAssistantMessage([fauxText("Two.")])]);
	await h.ask("How many?", context);
	assert.equal(h.sections().get("tallies"), `<tallies>\nLaps: 2\n</tallies>`);
});
