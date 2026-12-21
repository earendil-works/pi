// The model tools in a real session (`testHarness`, with the model tools', providers' and environments' worker facets;
// This device working in the case's folder, its `~` the case's own home): Pi's seeded one gives every tool at once;
// once one is made with both switches on, `models` lists the test model provider's image and
// classifier models apart, `classify` answers through its classifier model, and `generate_images` answers its image as
// a block a script shows with `image()` (the model gets it) and writes it to the session's uploads folder, answering its
// path; a switch turned off takes its tool away at the next request, and a
// call of it is refused; a model of another type is refused with its type, a chat model too; with `manage` off the
// kind's own tools are gone too (a call of one refused), and come back with it.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { envPathsOn, makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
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
import { type ModelToolsId, ModelToolsKind } from "../contract.ts";
import { ModelToolsStore } from "../server.ts";

/** A plugin's folder. */
const folderOf = (path: string) => fileURLToPath(new URL(`../../${path}/`, import.meta.url));

let t: TestServer;
let h: TestHarness;
let folder: string;
let home: string | undefined;
let modelTools: ThingId;

before(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-model-tools-")));
	home = process.env.HOME;
	// This device's environment resolves `~` with Node's `homedir()`, which reads `HOME`.
	process.env.HOME = join(folder, "home");
	await mkdir(join(folder, "home"));
	await mkdir(join(folder, "work"));
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const machine = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		return ids.thing(await until(one.thing, (id) => id !== "", within("This device", ctx)), ThisDevice);
	}, context);
	const location: Location = { machine, folder: ids.folder(join(folder, "work")) };
	h = await testHarness(
		t,
		{
			plugins: [folderOf("model-tools"), folderOf("providers"), folderOf("mentions"), folderOf("environments")],
			location,
		},
		context,
	);
});

after(async () => {
	try {
		await h?.close(context);
		await t?.close(context);
	} finally {
		if (home === undefined) delete process.env.HOME;
		else process.env.HOME = home;
		await rm(folder, { recursive: true, force: true });
	}
});

/** Runs `code` as a script of the agents' next turn: its text as the model got it, and whether it failed. */
async function script(code: string): Promise<{ readonly text: string; readonly isError: boolean }> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { text, isError } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	return { text, isError };
}

/** The script's value: the JSON after its output's header. */
function scriptValue(text: string): unknown {
	return JSON.parse(text.slice(text.indexOf("Output:\n") + "Output:\n".length));
}

/** The model tools' tools the agent is offered now, sorted. */
async function offered(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => name.startsWith("pi__model_tools__tools__"))
		.sort();
}

/** The test model provider thing's id, as `models` names it. */
async function provider(): Promise<string> {
	const { text } = await script('return await tools.pi__model_tools__tools__models({ type: "classifier" });');
	return (scriptValue(text) as { provider: string }[])[0]!.provider;
}

describe("the model tools", () => {
	it("give every tool through Pi's seeded model tools", async () => {
		assert.deepEqual(await offered(), [
			"pi__model_tools__tools__classify",
			"pi__model_tools__tools__config",
			"pi__model_tools__tools__generate_images",
			"pi__model_tools__tools__make",
			"pi__model_tools__tools__models",
			"pi__model_tools__tools__switch",
		]);
	});

	it("list, classify and generate images once model tools are made with both switches on", async () => {
		const { person } = await machineOwner(t, context);
		modelTools = await t.host.root(async (ctx) => {
			const made = await makeThing(
				await ctx.get(Things, {}),
				ModelToolsKind,
				{ workspace: h.workspace, name: "Model tools", input: { disabled: [] }, by: { kind: "person", person } },
				ctx,
			);
			return made.thing;
		}, context);
		await h.held(modelTools, (held) => held.granted.has("use"), within("the model tools held", context));
		assert.deepEqual(await offered(), [
			"pi__model_tools__tools__classify",
			"pi__model_tools__tools__config",
			"pi__model_tools__tools__generate_images",
			"pi__model_tools__tools__make",
			"pi__model_tools__tools__models",
			"pi__model_tools__tools__switch",
		]);
		const images = await script('return await tools.pi__model_tools__tools__models({ type: "image" });');
		const rows = scriptValue(images.text) as { provider: string; models: { model: string; type: string }[] }[];
		assert.deepEqual(
			rows.map(({ models }) => models.map(({ model, type }) => ({ model, type }))),
			[[{ model: "faux-image", type: "image" }]],
		);
		const thing = await provider();
		const classified = await script(
			`return await tools.pi__model_tools__tools__classify({ provider: "${thing}", model: "faux-classifier", ` +
				'state: { text: "hello" }, questions: { mood: { type: "choice", instructions: "The mood.", criteria: ' +
				'{ glad: "happy", sad: "unhappy" } }, ok: { type: "bool", instructions: "Fine?", criteria: { true: "yes", ' +
				'false: "no" } } } });',
		);
		assert.equal(classified.isError, false, classified.text);
		assert.deepEqual(scriptValue(classified.text), {
			provider: thing,
			model: "faux-classifier",
			answers: {
				mood: { type: "choice", choice: "glad", probabilities: { glad: 1 }, confidence: 1 },
				ok: { type: "bool", probability: 1 },
			},
			stopReason: "stop",
		});
		const generated = await script(
			`const made = await tools.pi__model_tools__tools__generate_images({ provider: "${thing}", model: ` +
				'"faux-image", input: [{ type: "text", text: "a dot" }], name: "dot" });\n' +
				'for (const block of made.output) if (block.type === "image") image(block);\n' +
				"return { images: made.images, stopReason: made.stopReason };",
		);
		assert.equal(generated.isError, false, generated.text);
		assert.match(generated.text, /\[Image saved to /, "the script showed the image to the model");
		const value = JSON.parse(generated.text.slice(generated.text.lastIndexOf('{"images"'))) as {
			images: { path: string; mimeType: string }[];
			stopReason: string;
		};
		assert.equal(value.stopReason, "stop");
		const [saved] = value.images;
		assert.equal(saved?.mimeType, "image/png");
		const uploads = join(envPathsOn(process.platform, process.env, join(folder, "home")).uploads, h.session);
		assert.match(saved!.path, new RegExp(`^${uploads}/[0-9a-f]{8}-dot\\.png$`));
		const bytes = await readFile(saved!.path);
		assert.deepEqual([...bytes.subarray(1, 4)], [...Buffer.from("PNG")], "the model's PNG, written as it is");
	});

	it("refuse a model of another type, saying which it is", async () => {
		const thing = await provider();
		const wrong = await script(
			`return await tools.pi__model_tools__tools__generate_images({ provider: "${thing}", model: ` +
				'"faux-classifier", input: [{ type: "text", text: "a dot" }] });',
		);
		assert.equal(wrong.isError, true);
		assert.match(wrong.text, /is classifier, not image/);
		const chat = await script(
			`return await tools.pi__model_tools__tools__classify({ provider: "${thing}", model: "faux-1", state: {}, ` +
				'questions: { ok: { type: "bool", instructions: "Fine?", criteria: { true: "yes", false: "no" } } } });',
		);
		assert.equal(chat.isError, true);
	});

	it("take a tool away with its switch, and refuse a call of it", async () => {
		const store = await t.host.get(ModelToolsStore, {}, context);
		// The model tools made above: one of the kind.
		await store.switchTool({ modelTools: modelTools as ModelToolsId, tool: "images", on: false }, context);
		assert.deepEqual(
			await eventually(offered, (tools) => !tools.includes("pi__model_tools__tools__generate_images")),
			[
				"pi__model_tools__tools__classify",
				"pi__model_tools__tools__config",
				"pi__model_tools__tools__make",
				"pi__model_tools__tools__models",
				"pi__model_tools__tools__switch",
			],
		);
		const refused = await script(
			`return await tools.pi__model_tools__tools__generate_images({ provider: "${await provider()}", model: ` +
				'"faux-image", input: [{ type: "text", text: "a dot" }] });',
		);
		assert.equal(refused.isError, true);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("lack the kind's own tools while `manage` is off, and refuse a call of them", async () => {
		const store = await t.host.get(ModelToolsStore, {}, context);
		const own = ["pi__model_tools__tools__config", "pi__model_tools__tools__make", "pi__model_tools__tools__switch"];
		const managing = async () => (await offered()).filter((name) => own.includes(name));
		assert.deepEqual(await managing(), own);
		await store.switchTool({ modelTools: modelTools as ModelToolsId, tool: "manage", on: false }, context);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 0), []);
		const refused = await script(`return await tools.pi__model_tools__tools__config({ thing: "${modelTools}" });`);
		assert.equal(refused.isError, true, refused.text);
		await store.switchTool({ modelTools: modelTools as ModelToolsId, tool: "manage", on: true }, context);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 3), own);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});
});
