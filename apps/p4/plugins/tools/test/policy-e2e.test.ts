// Ana's bash switch end to end (a seeded kind's lock from the Pi's own `pi.json`, target §4 "Policy"): a real server
// whose `pi.json` locks coding tools with bash off from its first start, and a session's agents on a faux model. The
// lock comes in force on Pi's coding tools; the session's own coding tools (every tool on) are not applied, so the
// agent is offered no bash; server code switching bash back on is refused by the lock. The lock taken out of the file:
// the session's own apply again (bash offered) and nothing is pushed (Pi's keep the file's value); the file's next
// value is pushed, in the kind's order. One server: the cases are the trace's steps, in order.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, isChordError, type PersonId, until } from "@earendil-works/p4/v1";
import { makeThing, OneThing, Things } from "@earendil-works/p4/v1/server";
import {
	ids,
	owner as machineOwner,
	PolicySnapshots,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { type CodingSwitch, type CodingTool, type CodingToolsId, CodingToolsKind } from "../contract.ts";
import { CodingToolsStore } from "../server.ts";

/** The tools plugin's folder: its worker facet is the session's. */
const TOOLS = fileURLToPath(new URL("../", import.meta.url));

/** Coding tools in the Pi's own `pi.json` with `disabled`, locked or not. */
const piJson = (disabled: readonly CodingTool[], lock: boolean) => ({
	kinds: { [CodingToolsKind.name]: { value: { disabled }, ...(lock ? { lock: true } : {}) } },
});

let root: string;
let t: TestServer;
let h: TestHarness;
let piTools: CodingToolsId;
let by: { readonly kind: "person"; readonly person: PersonId };

before(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "p4-ana-")));
	// The Pi's own config folder is its data folder in a test server: the file is there before its first start.
	const dataDir = join(root, "data");
	await mkdir(dataDir, { mode: 0o700 });
	await writeFile(join(dataDir, "pi.json"), JSON.stringify(piJson(["bash"], true)), { mode: 0o600 });
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER], dataDir }, context);
	h = await testHarness(t, { plugins: [TOOLS] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	const one = await t.host.get(OneThing, { kind: CodingToolsKind.name }, context);
	piTools = ids.thing(
		await until(one.thing, (id) => id !== "", within("Pi's coding tools", context)),
		CodingToolsKind,
	);
	one.release();
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await rm(root, { recursive: true, force: true });
	}
});

/** Writes the Pi's own `pi.json` (a new content: the reader publishes it). */
async function file(content: object): Promise<void> {
	await writeFile(join(t.dataDir, "pi.json"), JSON.stringify(content), { mode: 0o600 });
}

/** The direct coding tools the agent is offered now, sorted. */
async function offered(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.tools
		.map(({ name }) => name)
		.filter((name) => ["read", "write", "edit", "bash"].includes(name))
		.sort();
}

/** Pi's coding tools' switched-off tools as stored. */
async function piDisabled(): Promise<readonly CodingSwitch[] | undefined> {
	const store = await t.host.get(CodingToolsStore, {}, context);
	return (await store.disabled.ofCodingTools.page({ codingTools: piTools }, 1, context)).items[0];
}

describe("Ana's bash switch", () => {
	it("is locked off from the start: the session's own coding tools aren't applied, its agent has no bash", async () => {
		const snapshot = await t.host.registry(PolicySnapshots, context);
		await until(snapshot, (now) => now?.locked.has(CodingToolsKind.name) === true, within("in force", context));
		assert.deepEqual(await piDisabled(), ["bash"]);
		// The session's own coding tools, every tool on, as an override there.
		await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					CodingToolsKind,
					{ workspace: h.workspace, name: "Own", input: { disabled: [] }, by },
					ctx,
				),
			context,
		);
		await eventually(offered, (tools) => tools.join() === "edit,read,write");
	});

	it("refuses server code switching bash back on", async () => {
		const store = await t.host.get(CodingToolsStore, {}, context);
		const refusal = await store.switchTool({ codingTools: piTools, tool: "bash", on: true }, context).then(
			() => "switched",
			(error: unknown) => (isChordError(error) ? error.code : String(error)),
		);
		assert.equal(refusal, "forbidden");
		assert.deepEqual(await piDisabled(), ["bash"]);
	});

	it("unlocked: the session's own apply again, nothing pushed", async () => {
		await file(piJson(["bash"], false));
		const snapshot = await t.host.registry(PolicySnapshots, context);
		await until(
			snapshot,
			(now) => now !== undefined && !now.locked.has(CodingToolsKind.name) && !now.gates.has(CodingToolsKind.name),
			within("unlocked", context),
		);
		await eventually(offered, (tools) => tools.join() === "bash,edit,read,write");
		assert.deepEqual(await piDisabled(), ["bash"], "Pi's keep the file's value");
	});

	it("pushes the file's next value, in the kind's order", async () => {
		await file(piJson(["bash", "write"], false));
		await eventually(piDisabled, (disabled) => disabled?.join() === "write,bash");
		assert.deepEqual(await offered(), ["bash", "edit", "read", "write"], "the session's own still apply");
	});
});
