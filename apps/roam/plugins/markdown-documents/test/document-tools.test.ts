// The document tools kind (`pi.markdown-documents.tools`), a tool switches kind over another kind's tools, in a real
// session (`testHarness`): Pi's, seeded with every switch on, gives the four tools over documents and the kind's own
// make, config and switch, all in the documents' namespace: one line in every request, the set naming that namespace as
// where its tools are. A session's own with `make` off lets the agents change documents but not make them: the tool is
// gone, a call of it refused, the `where` section no longer offers it. A person's flip gives a tool back; the session's
// own agents, Editor of it, read the switches and don't flip them. With every switch off the line goes too. Where the
// set is disabled, or nothing comes down from above, the agents have none of the four tools, while people still make,
// read and change documents there.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type ThingId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { harnessBuiltIns } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { DOCUMENT_SWITCHES, DocumentKind, type DocumentToolsId, DocumentToolsKind } from "../contract.ts";

/** The Markdown documents plugin's folder: its worker facet is the session's. */
const DOCUMENTS = fileURLToPath(new URL("../", import.meta.url));

/** The tools over documents, sorted. */
const TOOLS = ["edit", "make", "read", "write"].map((verb) => `pi__markdown_documents__document__${verb}`);

/** The document tools kind's own tools, sorted. */
const OWN = ["config", "make", "switch"].map((verb) => `pi__markdown_documents__tools__${verb}`);

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };
/** The document tools made in the case's session (`overridden`). */
let own: ThingId;

before(async () => {
	t = await testServer(
		{ plugins: [TEST_MODEL_PROVIDER], leaveOut: harnessBuiltIns("markdown-documents", "mentions", "transcript") },
		context,
	);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	store = await thingsStore(t.host, context);
});

after(() => t?.close(context));

// Each case its own session: what it switches or hides there is its own.
beforeEach(async () => {
	h = await testHarness(t, { plugins: [DOCUMENTS] }, context);
	await eventually(tools, (names) => names.length === TOOLS.length + OWN.length);
});

afterEach(() => h?.close(context));

/** The document tools and their set's own the agents can call now, sorted. */
async function tools(): Promise<string[]> {
	const agent = await (await (await h.harness(context)).durable.root(context)).agent(context);
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => name.startsWith("pi__markdown_documents__"))
		.sort();
}

/** Pi's document tools, seeded. */
async function seeded(): Promise<ThingId> {
	return t.host.root(async (ctx) => (await ctx.get(OneThing, { kind: DocumentToolsKind.name })).thing.value, context);
}

/** Makes the session's own document tools with `disabled` off (`own`), given to the agents once it answers. */
async function overridden(disabled: (typeof DOCUMENT_SWITCHES)[number][]): Promise<void> {
	own = await t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					DocumentToolsKind,
					{ workspace: h.workspace, name: "Document tools", input: { disabled }, by },
					ctx,
				)
			).thing,
		context,
	);
	await h.held(own, (held) => held.granted.has("use"), within("the session's document tools", context));
	await eventually(tools, (names) => names.length === TOOLS.length + OWN.length - disabled.length);
}

/** Runs `fn` as the machine's owner. */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(await machineOwner(t, context), context)).root(fn, context);
}

/** Flips switch `tool` of the session's own document tools as a person. */
async function flip(tool: (typeof DOCUMENT_SWITCHES)[number] | "manage", on: boolean): Promise<void> {
	await asOwner(async (ctx) => {
		const set = await ctx.get(DocumentToolsKind.contract, { workspace: h.workspace, thing: own as DocumentToolsId });
		await withTicks(set, "edit")!.switchTool({ tool, on }, ctx);
	});
}

/** Runs `code` as a script of the agents' next turn: its text as the model got it, and whether it failed. */
async function script(code: string): Promise<{ readonly text: string; readonly isError: boolean }> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	return h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
}

/** The `codemode` section's lines naming a namespace of the plugin's, at the last request. */
function lines(): (string | undefined)[] {
	return [...(h.sections().get("codemode") ?? "").matchAll(/^- (pi__markdown_documents__\w+)/gm)].map(
		([, name]) => name,
	);
}

/** A person makes a document in the session, writes it and reads it: what it says. */
async function byPerson(): Promise<string> {
	return asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		const made = await here.makeThing!({ kind: DocumentKind.name, name: "Mine", input: { markdown: "one" } }, ctx);
		const thing = idOf(DocumentKind, { thing: made.thing, kind: DocumentKind.name })!;
		const document = withTicks(await ctx.get(DocumentKind.contract, { workspace: h.workspace, thing }), "write")!;
		await document.edit({ edits: [{ old: "one", new: "two" }] }, ctx);
		return (await document.readText({}, ctx)).markdown;
	});
}

describe("the document tools", () => {
	it("are all given by Pi's seeded set, with its own tools, under one line of the prompt", async () => {
		assert.deepEqual(await tools(), [...TOOLS, ...OWN]);
		const { text } = await script(`
			const { document } = await tools.pi__markdown_documents__document__make({ name: "Plan" });
			const rows = await tools.pi__things__workspace__things({});
			const toolsIn = (thing) => rows.find((row) => row.thing === thing)?.toolsIn;
			return [toolsIn(document), toolsIn("${await seeded()}")].join(" and ");
		`);
		assert.match(
			text,
			/pi__markdown_documents__document and pi__markdown_documents__document/,
			"the set's row names the documents' namespace",
		);
		assert.deepEqual(lines(), ["pi__markdown_documents__document"]);
		// The namespace shows both: the tools over documents and those that switch them.
		const shown = (await script('return await api("pi__markdown_documents__document");')).text;
		assert.deepEqual([...shown.matchAll(/tools\.(\w+)\(/g)].map(([, name]) => name).sort(), [...TOOLS, ...OWN]);
		// Two tools named `make` stand there: the set's says first what it makes, and what not.
		assert.match(shown, /\/\/ Makes a set of Document tools for a place, not a document: /);
		const ownShown = shown.slice(shown.indexOf("// Makes a set of Document tools"));
		assert.ok(
			ownShown.length < 900,
			`the set's own tools take ${ownShown.length} characters of every lookup:\n${ownShown}`,
		);
	});

	it("let the agents change documents but not make them with `make` off", async () => {
		const made = await script(
			'return (await tools.pi__markdown_documents__document__make({ name: "Before" })).document;',
		);
		const document = /[0-9a-f-]{36}/.exec(made.text.slice(made.text.indexOf("Output:")))![0];
		assert.match(h.sections().get("where")!, /pi__markdown_documents__document__make/);
		await overridden(["make"]);
		const changed = await script(`
			await tools.pi__markdown_documents__document__write({ document: "${document}", markdown: "changed" });
			return await tools.pi__markdown_documents__document__read({ document: "${document}" });
		`);
		assert.match(changed.text, /"markdown":"changed"/);
		assert.doesNotMatch(h.sections().get("where")!, /pi__markdown_documents__document__make/);
		const refused = await script('return await tools.pi__markdown_documents__document__make({ name: "After" });');
		assert.equal(refused.isError, true, refused.text);
	});

	it("come back as a person flips their switch, which the session's own agents read but don't flip", async () => {
		await overridden(["make"]);
		const read = await script(`return await tools.pi__markdown_documents__tools__config({ thing: "${own}" });`);
		assert.match(read.text, /"disabled":\["make"\]/);
		const flipped = await script(
			`return await tools.pi__markdown_documents__tools__switch({ thing: "${own}", tool: "make", on: true });`,
		);
		assert.match(flipped.text, new RegExp(`you may read ${own} but not edit it`));
		await flip("make", true);
		assert.deepEqual(await eventually(tools, (names) => names.includes(TOOLS[1]!)), [...TOOLS, ...OWN]);
	});

	it("leave no line in the prompt once every switch is off", async () => {
		await overridden([...DOCUMENT_SWITCHES]);
		await flip("manage", false);
		assert.deepEqual(await eventually(tools, (names) => names.length === 0), []);
		await script("return 1;");
		assert.deepEqual(lines(), []);
	});

	it("are gone where the set is disabled; people still make and change documents there", async () => {
		await store.setSwitch(
			{ workspace: h.workspace, item: { kind: "thing", thing: await seeded() }, shown: false },
			context,
		);
		assert.deepEqual(
			(await eventually(tools, (names) => !names.includes(TOOLS[0]!))).filter((name) => TOOLS.includes(name)),
			[],
		);
		assert.equal(await byPerson(), "two");
	});

	it("are gone in a closed place, where nothing comes down from above; people's own ways stay", async () => {
		await store.setDefaults({ workspace: h.workspace, showsThings: false }, context);
		assert.deepEqual(
			(await eventually(tools, (names) => !names.includes(TOOLS[0]!))).filter((name) => TOOLS.includes(name)),
			[],
		);
		assert.equal(await byPerson(), "two");
	});
});
