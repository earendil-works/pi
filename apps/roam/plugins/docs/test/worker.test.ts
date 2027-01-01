// The docs plugin on a session's worker (`worker.ts`), run by a real session's agents on a faux model (`testHarness`)
// against a real server: every request carries the `identity` section, once in the conversation's system entries
// since its text is fixed, with Pi Roam's code while the agents hold Work on This device (the environments plugin's
// worker facet beside the docs' holds it): This device hidden in the session, once the worker's holding lost it, the
// next request's entry gives the section without the code; shown again, with it; code mode lists the `pi__docs__tools`
// namespace and `api("pi__docs__tools")` gives its instructions; scripts list the docs and read Pi Roam's overview, an
// outline and a section by its key, a part of a long doc whole under the script answer's limit, the API reference's
// outline in one page; a plugin's topic of 5,000 headings pages its outline, each page whole under the script answer's
// limit, the keys of all pages joined h1 to h5000 with no gap or repeat; an unknown doc is refused naming where the ids
// are. A first start with no family folder (its shared plugin root absent) lists all the same.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, PI_ROAM_CODE } from "@earendil-works/pi-roam/v1/worker";
import { HeldThings, type Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import { harnessBuiltIns } from "../../../test/support.ts";
import { PART_CHARS } from "../doc-text.ts";
import { DOCS_INSTRUCTIONS } from "../docs-tools.ts";
import { codeText, IDENTITY_TEXT } from "../identity-section.ts";

/** The docs plugin's folder: its worker facet is the session's. */
const DOCS = fileURLToPath(new URL("../", import.meta.url));

/** The environments plugin's folder: its worker facet registers This device, so the holding holds it. */
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));

/** The section as a request carries it while the agents hold Work on This device. */
const IDENTITY = `<identity>\n${IDENTITY_TEXT}\n\n${codeText(PI_ROAM_CODE)}\n</identity>`;

/** A doc of Pi Roam's `docs/`. */
const doc = (name: string) => readFile(new URL(`../../../docs/${name}.md`, import.meta.url), "utf8");

/** The test plugin's folder (`test.docs-outline`), with its topic of 5,000 headings. */
let root: string;

let t: TestServer;
let h: TestHarness;

/** How many headings the test plugin's `headings` topic has. */
const HEADINGS = 5000;

before(async () => {
	root = await mkdtemp(join(tmpdir(), "pi-roam-docs-worker-"));
	const plugin = join(root, "docs-outline");
	await mkdir(join(plugin, "docs"), { recursive: true });
	await writeFile(
		join(plugin, "plugin.json"),
		JSON.stringify({ name: "test.docs-outline", version: "1.0.0", title: "Outline", description: "A long outline." }),
	);
	await writeFile(
		join(plugin, "server.ts"),
		'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
	);
	const headings = Array.from({ length: HEADINGS }, (_, index) => `## Heading number ${index + 1}\n\nText.\n`);
	await writeFile(join(plugin, "docs", "headings.md"), `# Headings\n\n${headings.join("\n")}`);
	// A family folder that isn't there (a first start): its shared plugin root stays absent, and the docs list all
	// the same.
	const sharedRoot = join(root, "no-config", "plugins");
	t = await testServer(
		{ plugins: [TEST_MODEL_PROVIDER, plugin], leaveOut: harnessBuiltIns("docs", "control"), sharedRoot },
		context,
	);
	h = await testHarness(t, { plugins: [DOCS, ENVIRONMENTS] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			if (root !== undefined) await rm(root, { recursive: true, force: true });
		}
	}
});

/** Runs `code` as a script of the agents' next turn: its result's text, as the model read it. */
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

/** What a script returned as JSON, read back from its result's text. */
async function returned<T>(code: string): Promise<T> {
	const text = await script(code);
	return JSON.parse(text.slice(text.indexOf("{"))) as T;
}

describe("the agents' identity and docs", () => {
	it("carry the identity section in every request, one system entry for two requests, and the docs namespace", async () => {
		h.respond([fauxAssistantMessage([fauxText("hi")]), fauxAssistantMessage([fauxText("again")])]);
		await h.ask("who are you?", context);
		await h.ask("and now?", context);
		assert.equal(h.sections().get("identity"), IDENTITY);
		assert.match(h.sections().get("codemode")!, /\bpi__docs__tools\b.*Pi Roam's documentation/);
		const root = await (await h.harness(context)).durable.root(context);
		const entries = (await root.entries({ order: "ascending" }, 100, undefined, context)).items;
		const identities = entries.filter(
			({ kind, model }) =>
				kind === "pi.system" &&
				(model?.[0] as { sections?: Record<string, string | null> } | undefined)?.sections?.identity !== undefined,
		);
		assert.equal(identities.length, 1, "the identity section's text is fixed: one entry adds it");
	});

	it("names Pi Roam's code only while the agents hold Work on This device", async () => {
		const device = await t.host.root(
			async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
			context,
		);
		const store = await thingsStore(t.host, context);
		const show = (shown: boolean) =>
			store.setSwitch({ workspace: h.workspace, item: { kind: "thing", thing: device }, shown }, context);
		const held = await h.host.registry(HeldThings, context);
		const working = (holding: Holding | undefined | null) =>
			[...(holding?.things.values() ?? [])].some((things) =>
				things.some(({ kind, granted }) => kind === ThisDevice.name && granted.has("work")),
			);
		await show(false);
		try {
			await until(held, (holding) => !working(holding), within("This device gone from the holding", context));
			h.respond([fauxAssistantMessage([fauxText("hidden")])]);
			await h.ask("and without it?", context);
			assert.equal(h.sections().get("identity"), `<identity>\n${IDENTITY_TEXT}\n</identity>`);
		} finally {
			await show(true);
		}
		await until(held, working, within("This device held with Work again", context));
		h.respond([fauxAssistantMessage([fauxText("shown")])]);
		await h.ask("and with it?", context);
		assert.equal(h.sections().get("identity"), IDENTITY);
	});

	it("explains the namespace on demand, its instructions within code mode's 400 characters", async () => {
		assert.ok(DOCS_INSTRUCTIONS.length <= 400, `${DOCS_INSTRUCTIONS.length} characters`);
		assert.ok((await script('return api("pi__docs__tools");')).includes("start: pi:pi-roam"));
	});

	it("lists the docs and reads Pi Roam's overview, with no family folder on the machine", async () => {
		assert.equal(existsSync(join(root, "no-config")), false, "no family folder");
		const read = await returned<{ listed: string[]; title: string; text: string }>(
			"const listed = await tools.pi__docs__tools__list({});\n" +
				"const read = await tools.pi__docs__tools__read({ doc: 'pi:pi-roam' });\n" +
				"return { listed: listed.base.map((d) => d.doc), title: read.title, text: read.text };",
		);
		assert.deepEqual(read.listed.slice(0, 3), ["pi:pi-roam", "pi:writing-plugins", "pi:plugins"]);
		assert.equal(read.title, "Pi Roam");
		assert.equal(read.text, await doc("pi-roam"));
	});

	it("reads an outline, then a section by its key", async () => {
		const recipes = await doc("recipes");
		const read = await returned<{ key: string; text: string }>(
			"const outline = await tools.pi__docs__tools__read({ doc: 'pi:recipes', outline: true });\n" +
				// The shortest second-level section: a long one passes the script answer's limit.
				"const heading = outline.headings.filter((h) => h.level === 2).sort((a, b) => a.span - b.span)[0];\n" +
				"const { text } = await tools.pi__docs__tools__read({ doc: 'pi:recipes', section: heading.key });\n" +
				"return { key: heading.key, text };",
		);
		assert.match(read.key, /^h\d+$/);
		assert.ok(read.text.startsWith("## ") && recipes.includes(read.text));
	});

	it("returns a long doc's part whole, under the script answer's limit", async () => {
		const text = await script("return (await tools.pi__docs__tools__read({ doc: 'pi:recipes', part: 1 })).text;");
		const first = (await doc("recipes")).slice(0, PART_CHARS);
		const lastLine = first.slice(0, first.lastIndexOf("\n")).split("\n").at(-1)!;
		assert.ok(text.includes(lastLine), "the part's last line reached the model");
	});

	it("gives the API reference's outline in one page, and refuses it whole", async () => {
		const read = await returned<{ pages: number; count: number; refused: string }>(
			"const outline = await tools.pi__docs__tools__read({ doc: 'pi:target-api', outline: true });\n" +
				"const refused = await tools.pi__docs__tools__read({ doc: 'pi:target-api' }).then(() => 'read', (e) => String(e));\n" +
				"return { pages: outline.pages, count: outline.headings.length, refused };",
		);
		assert.equal(read.pages, 1);
		assert.ok(read.count > 50);
		assert.match(read.refused, /pi:target-api is read by section/);
	});

	it("pages a plugin topic's outline of 5,000 headings, each page whole under the script answer's limit", async () => {
		const doc = "test.docs-outline:headings";
		const read = await returned<{ pages: number; count: number; joined: boolean }>(
			`let page = 1, pages = 1; const keys = [];
			do {
				const outline = await tools.pi__docs__tools__read({ doc: "${doc}", outline: true, page });
				pages = outline.pages;
				keys.push(...outline.headings.map((heading) => heading.key));
				page++;
			} while (page <= pages);
			return { pages, count: keys.length, joined: keys.every((key, index) => key === "h" + (index + 1)) };`,
		);
		assert.ok(read.pages > 1, `${read.pages} pages`);
		assert.deepEqual([read.count, read.joined], [HEADINGS + 1, true]);
		const text = await script(`return await tools.pi__docs__tools__read({ doc: "${doc}", outline: true, page: 2 });`);
		const page = JSON.parse(text.slice(text.indexOf("{"))) as { headings: { key: string }[] };
		assert.ok(page.headings.length > 0, "page 2 reached the model whole");
	});

	it("refuses an unknown doc, naming a near id and where the ids are", async () => {
		assert.match(
			await script("return await tools.pi__docs__tools__read({ doc: 'pi.testing' });"),
			/no doc "pi\.testing" \(did you mean "pi:testing"\?\): pi__docs__tools__list lists the docs/,
		);
	});
});
