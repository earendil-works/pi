// The dice tools with an agent on a faux model (`testHarness`, as a third party tests it: only `/v1*` imports): a script
// rolls and picks through the set seeded in Pi; a tool switched off there is gone from the next request, the others stay;
// where the set is disabled, every tool of the namespace is.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference, until, Workspace } from "@earendil-works/pi-roam/v1";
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
import { HeldThings } from "@earendil-works/pi-roam/v1/worker/harness";
import { type DiceToolsId, DiceToolsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
/** The dice tools seeded in Pi. */
let dice: DiceToolsId;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
	const { thing } = await t.host.get(OneThing, { kind: DiceToolsKind.name }, context);
	// The seeded thing of the kind asked for.
	dice = (await until(thing, (id) => id !== "", within("the dice tools", context))) as DiceToolsId;
	// The session's worker holds the set a moment after it opens; from then on the agent has its tools.
	await h.held(dice, (held) => held.granted.has("use"), within("the dice tools held", context));
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** What the script `code` answers the model. */
async function ran(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Roll.", context)).status, "done");
	return h.results().at(-1)!.text;
}

/** The script answering which of the namespace's tools it can call. */
const NAMES = 'return Object.keys(tools).filter((name) => name.startsWith("acme__dice__")).sort().join(" ");';

it("rolls and picks from a script", async () => {
	const answer = await ran(
		"const { rolls } = await tools.acme__dice__tools__roll({ sides: 2, times: 3 }); " +
			'const { picked } = await tools.acme__dice__tools__pick({ from: ["Ann"] }); ' +
			"return { rolled: rolls.length, inside: rolls.every((roll) => roll === 1 || roll === 2), picked };",
	);
	assert.deepEqual(JSON.parse(answer.slice(answer.indexOf("{"))), { rolled: 3, inside: true, picked: "Ann" });
});

it("goes with its switch, and with the set where that is disabled", async () => {
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const set = await ctx.get(DiceToolsKind.contract, { workspace: h.workspace, thing: dice });
			await set.switchTool!({ tool: "pick", on: false }, ctx);
		},
		context,
		{ principal },
	);
	// The held set is a dice tools thing.
	const off = (ref: object) => (ref as Reference<typeof DiceToolsKind.contract>).disabled?.value;
	await h.held(dice, (held) => off(held.ref)?.includes("pick") === true, within("pick off", context));
	assert.match(await ran(NAMES), /acme__dice__tools__config .*acme__dice__tools__roll acme__dice__tools__switch/);
	assert.doesNotMatch(await ran(NAMES), /tools__pick/);
	// Disable here, as the owner in the session's Settings.
	await t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			await here.hideThing!({ thing: dice, shown: false }, ctx);
		},
		context,
		{ principal },
	);
	await until(
		await h.host.registry(HeldThings, context),
		(holding) => holding !== null && (holding?.things.get(DiceToolsKind.name) ?? []).length === 0,
		within("the set gone", context),
	);
	assert.doesNotMatch(await ran(NAMES), /acme__dice__/);
});
