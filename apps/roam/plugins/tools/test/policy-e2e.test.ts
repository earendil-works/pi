// Ana's bash switch end to end (a seeded kind's lock from the Pi's own `pi.json`, target §4 "Policy"): a real server
// whose `pi.json` locks coding tools with bash off from its first start, and a session's agents on a faux model. The
// lock comes in force on Pi's coding tools; the session's own coding tools (every tool on) are not applied, so the
// agent is offered no bash; server code switching bash back on is refused by the lock. The lock taken out of the file:
// the session's own apply again (bash offered), Pi's keep the file's value, and a person's bash turned on stays on
// through the file's next generation (nothing pushed again); the file's next value is pushed, in the kind's order. One
// case: the trace's steps in order, each on the state the one before it left.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PersonId,
	PolicyValuesView,
	until,
} from "@earendil-works/pi-roam/v1";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
} from "@earendil-works/pi-roam/v1/testing";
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
	root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-ana-")));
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

/**
 * Waits for the first generation installed after `after`, then until a step of it reported Pi's coding tools'
 * `disabled` pushed (the owners' view).
 */
async function reportedPushed(after: number, what: string): Promise<void> {
	const snapshot = await t.host.registry(PolicySnapshots, context);
	const now = await until(
		snapshot,
		(next) => (next?.compiled.generation ?? 0) > after,
		within(`${what}: installed`, context),
	);
	const generation = now!.compiled.generation;
	const client = await t.client(await machineOwner(t, context), context);
	try {
		const view = await client.get(PolicyValuesView, {}, context);
		await until(
			view.values,
			(values) =>
				values?.generation === generation &&
				values.entries.some(
					({ key, fields }) =>
						key === CodingToolsKind.name &&
						fields.some(({ field, state }) => field === "disabled" && state.kind === "pushed"),
				),
			within(what, context),
		);
	} finally {
		await client.close(context);
	}
}

describe("Ana's bash switch", () => {
	// One case, the trace's steps in order: each step stands on the state the one before it left.
	it("locked off from the start, then unlocked, then changed: the session's own coding tools as the lock allows", async () => {
		// Locked from the start: Pi's coding tools hold the file's value.
		const snapshot = await t.host.registry(PolicySnapshots, context);
		await until(snapshot, (now) => now?.locked.has(CodingToolsKind.name) === true, within("in force", context));
		assert.deepEqual(await piDisabled(), ["bash"]);
		// The session's own coding tools, every tool on, as an override there: not applied while locked.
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
		// Server code switching bash back on: refused by the lock.
		const store = await t.host.get(CodingToolsStore, {}, context);
		const refusal = await store.switchTool({ codingTools: piTools, tool: "bash", on: true }, context).then(
			() => "switched",
			(error: unknown) => (isChordError(error) ? error.code : String(error)),
		);
		assert.equal(refusal, "forbidden");
		assert.deepEqual(await piDisabled(), ["bash"]);
		// Unlocked: the session's own apply again; Pi's keep the file's value.
		const locked = snapshot.value!.compiled.generation;
		await file({ ...piJson(["bash"], false), n: 1 });
		await until(
			snapshot,
			(now) => now !== undefined && !now.locked.has(CodingToolsKind.name) && !now.gates.has(CodingToolsKind.name),
			within("unlocked", context),
		);
		await eventually(offered, (tools) => tools.join() === "bash,edit,read,write");
		await reportedPushed(locked, "the unlocked generation's step");
		// A person turns bash on on Pi's: it stays on through the file's next generation with the same value (its
		// record says the file's value was pushed already: nothing is pushed again).
		await store.switchTool({ codingTools: piTools, tool: "bash", on: true }, context);
		assert.deepEqual(await piDisabled(), []);
		const unlocked = snapshot.value!.compiled.generation;
		await file({ ...piJson(["bash"], false), n: 2 });
		await reportedPushed(unlocked, "the next generation's step");
		assert.deepEqual(await piDisabled(), [], "the person's bash stays on");
		// The file's next value: pushed, in the kind's order; the session's own still apply.
		await file(piJson(["bash", "write"], false));
		await eventually(piDisabled, (disabled) => disabled?.join() === "write,bash");
		assert.deepEqual(await offered(), ["bash", "edit", "read", "write"], "the session's own still apply");
	});
});
