// The agents' apply when it reloads the control plugin's own server facet (`worker.ts`; target §6, "The control
// plugin's tools"): the object answering the call is replaced by that reload, and once the old one's drain runs out
// the call's answer is lost. The tool says so as no failure (`{ kind: "replaced" }`, not an error result), and the
// apply goes on to its end: its record arrives as the owner's `lastApply`. On a real server (`testServer`) whose
// built-in plugins are a copy the case edits, its runner's worker step held until the old object's drain ran out.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { appendFile, cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { WorkerRunners } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { ControlPlugins } from "../contract.ts";

/** The checkout's built-in plugins, which the case copies (no tests). */
const BUILT_IN = fileURLToPath(new URL("../../", import.meta.url));

let dataDir: string;
let control: string;
let t: TestServer;
let h: TestHarness;

before(async () => {
	dataDir = await mkdtemp(join(tmpdir(), "pi-roam-control-replaced-"));
	// A copy of the control plugin, edited below, in the built-in one's place; the others load from the checkout.
	control = join(dataDir, "control");
	await cp(join(BUILT_IN, "control"), control, { recursive: true, filter: (path) => basename(path) !== "test" });
	t = await testServer(
		{ dataDir, plugins: [TEST_MODEL_PROVIDER], shipped: [control], leaveOut: ["control"] },
		context,
	);
	h = await testHarness(t, { plugins: [control] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await rm(dataDir, { recursive: true, force: true });
	}
});

describe("the agents' apply reloading the control plugin itself", () => {
	it("says its answer was lost, as no failure, and the apply goes on to its record", async () => {
		const owners = await (await t.client(await machineOwner(t, context), context)).get(ControlPlugins, {}, context);
		const last = owners.lastApply.value?.seq ?? 0;
		await appendFile(join(control, "server.ts"), "\nexport const edited = 1;\n");
		// The worker step held until the replaced object's drain ran out: the call waiting on it is released.
		const runner = (await t.host.registry(WorkerRunners, context)).value!;
		const reload = runner.reload.bind(runner);
		runner.reload = async (ctx) => {
			await eventually(
				() => t.errors.some((error) => error.kind === "host" && error.error.kind === "drain_timeout"),
				(drained) => drained,
			);
			return reload(ctx);
		};
		h.respond([
			fauxAssistantMessage(
				[fauxToolCall("codemode", { code: "return await tools.pi__control__plugins__apply({});" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		assert.equal((await h.ask("go", context)).status, "done");
		const text = h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!.text;
		assert.match(text, /"kind":\s*"replaced"/, "the answer lost, said as such");
		assert.doesNotMatch(text, /failed/i, "no failure");
		await until(owners.lastApply, (record) => (record?.seq ?? 0) > last, within("the apply's record", context));
	});
});
