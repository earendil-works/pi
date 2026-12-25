// The MCP files kind's tools for the agents (`files-agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, the mcp plugin's worker facet). A session's own agents (Editor of their session) make none, refused
// with the fix; at Admin they make one in their session from the one in effect (Pi's: the machine's file on, the
// project's off), the switches given replacing its, and `configure` changes only the switches given; with `manage`
// off none of these tools is theirs there.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Party, type Role, sessionOf } from "@earendil-works/pi-roam/v1";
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

/** The mcp plugin's folder: its worker facet is the session's. */
const MCP = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [MCP] }, context);
	store = await thingsStore(t.host, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's agents at `role` there. */
function agentsAt(role: Role) {
	const party: Party = { kind: "agent", session: sessionOf(h.workspace) };
	return store.setRole({ workspace: h.workspace, party, role, source: by, by }, context);
}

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

describe("the mcp.json switches", () => {
	it("are refused to a session's own agents (Editor), with the fix", async () => {
		await agentsAt("editor");
		const refused = await script(`return await tools.pi__mcp__files__make({});`);
		assert.match(String(refused.error), /Admin/);
	});

	it("at Admin are made from those in effect, the switches given replacing theirs, and set one by one", async () => {
		await agentsAt("admin");
		const made = await script(`return await tools.pi__mcp__files__make({ switches: { projectFile: true } });`);
		const files = JSON.stringify(made.files);
		assert.deepEqual(await script(`return await tools.pi__mcp__files__config({ files: ${files} });`), {
			switches: { machineFile: true, projectFile: true },
			manage: true,
		});
		assert.deepEqual(
			await script(
				`return await tools.pi__mcp__files__configure({ files: ${files}, switches: { machineFile: false } });`,
			),
			{},
		);
		assert.deepEqual(await script(`return await tools.pi__mcp__files__config({ files: ${files} });`), {
			switches: { machineFile: false, projectFile: true },
			manage: true,
		});
		// `manage` off, by the agents themselves: from then on none of these tools here, also for Admins sitting here.
		assert.deepEqual(
			await script(`return await tools.pi__mcp__files__configure({ files: ${files}, manage: false });`),
			{},
		);
		const gone = await eventually(
			() => script(`return await tools.pi__mcp__files__config({ files: ${files} });`),
			({ error }) => error !== undefined,
		);
		assert.match(String(gone.error), /pi__mcp__files/);
	});
});
