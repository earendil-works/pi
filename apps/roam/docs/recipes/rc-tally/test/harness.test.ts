// The tally kind's tools with an agent on a faux model (`testHarness`, as a third party tests it: only `/v1*` imports):
// a script makes a tally, counts it and reads it; a count is refused once the agents may only read it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until, Workspace } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { TallyToolsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	// The test model provider gives the agent its faux model; the harness's worker loads the tally's worker facet.
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
	// The agents' tools come from the tally tools seeded in Pi, which the session's worker holds a moment later.
	const { thing } = await t.host.get(OneThing, { kind: TallyToolsKind.name }, context);
	const tools = await until(thing, (id) => id !== "", within("the tally tools", context));
	await h.held(tools, (held) => held.granted.has("use"), within("the tally tools held", context));
});
afterEach(async () => {
	// The server closes also when the harness's close throws (that failure still fails the case).
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("makes, counts and reads a tally from a script, and refuses a count once Count is taken back", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { tally } = await tools.acme__tally__tally__make({ name: "Laps" }); ' +
						"await tools.acme__tally__tally__add({ tally, by: 2 }); " +
						"return { tally, ...(await tools.acme__tally__tally__read({ tally })) };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Counted.")]),
	]);
	assert.equal((await h.ask("Count two laps.", context)).status, "done");
	const made = JSON.parse(h.results()[0]!.text.slice(h.results()[0]!.text.indexOf("{")));
	assert.deepEqual([made.count, made.goal], [2, 0]);
	// The agents only Viewers of it now: a count is refused with what they may do and the fix. As the machine's owner
	// (Admin of Pi: Share everywhere): their session's Viewers.
	const principal = await owner(t, context);
	const party = { kind: "agent", session: sessionOf(h.workspace) } as const;
	await t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			await here.setRole!({ party, role: "viewer" }, ctx);
		},
		context,
		{ principal },
	);
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `return await tools.acme__tally__tally__add({ tally: "${made.tally}", by: 1 });`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("No.")]),
	]);
	await h.ask("One more.", context);
	assert.match(h.results().at(-1)!.text, new RegExp(`you may read ${made.tally} but not write it`));
});
