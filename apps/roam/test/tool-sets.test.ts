// The tool sets over other kinds' things (the document tools and their like: `switchedTools` with a namespace) in a real
// session with every built-in plugin's worker facet, as an ordinary session has them: Pi's seeded set gives each tool,
// and its own make, config and switch, in one namespace, so a set costs the prompt no line; a lookup of the namespace
// (`api()`) shows every tool with its whole description, the set's own three in under 900 characters, its make saying
// first what it makes and what not; a thing of the set names that namespace as where its tools are. A set a place makes
// with every tool off takes all of them, and no other set's. (A set's page: `agent-tool-pages.test.tsx`.)

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type AnyKind,
	agentKind,
	agentTool,
	BACKGROUND_CONTEXT as context,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { BOARD_SWITCHES, BoardKind, BoardToolsKind } from "@earendil-works/pi-roam/v1/canvas";
import { WIDGET_SWITCHES, WidgetKind, WidgetToolsKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DOCUMENT_SWITCHES, DocumentKind, DocumentToolsKind } from "@earendil-works/pi-roam/v1/markdown-documents";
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
import { eventually } from "./until.ts";

/** The built-in plugins whose worker facets give the agents tools, besides the base's (things, harness, sessions). */
const BUILT_IN = [
	"mentions",
	"agent-to-agent",
	"markdown-documents",
	"canvas",
	"html-widgets",
	"tools",
	"model-tools",
	"mcp",
	"coding",
	"providers",
	"environments",
	"docs",
	"prompt",
	"terminals",
	"ports",
	"public-address",
	"search",
	"context",
	"subagents",
	"vcs",
	"control",
].map((name) => fileURLToPath(new URL(`../plugins/${name}/`, import.meta.url)));

/** Each set: its kind, the kind or workspace kind its tools are named under, its switches, what its `make` says it makes. */
const SETS: readonly {
	readonly Kind: AnyKind;
	readonly over: { readonly name: string };
	readonly switches: readonly string[];
	readonly first: string;
}[] = [
	{
		Kind: DocumentToolsKind,
		over: DocumentKind,
		switches: DOCUMENT_SWITCHES,
		first: "Makes a set of Document tools for a place, not a document: ",
	},
	{
		Kind: WidgetToolsKind,
		over: WidgetKind,
		switches: WIDGET_SWITCHES,
		first: "Makes a set of Widget tools for a place, not a widget: ",
	},
	{
		Kind: BoardToolsKind,
		over: BoardKind,
		switches: BOARD_SWITCHES,
		first: "Makes a set of Board tools for a place, not a board: ",
	},
];

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	store = await thingsStore(t.host, context);
	h = await testHarness(t, { plugins: BUILT_IN }, context);
	await eventually(callable, (names) => SETS.every((set) => namesOf(set).every((name) => names.has(name))));
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The tools `set` switches, as installed. */
const toolsOf = ({ over, switches }: (typeof SETS)[number]) => switches.map((name) => agentTool(over.name, name));

/** `set`'s own tools, as installed. */
const ownOf = ({ Kind }: (typeof SETS)[number]) =>
	["make", "config", "switch"].map((verb) => agentTool(Kind.name, verb));

/** Every tool of `set`, sorted. */
const namesOf = (set: (typeof SETS)[number]) => [...toolsOf(set), ...ownOf(set)].sort();

/** The tools the agents' scripts can call now. */
async function callable(): Promise<ReadonlySet<string>> {
	const agent = await (await (await h.harness(context)).durable.root(context)).agent(context);
	return new Set(agent.callable.map(({ name }) => name));
}

/** What a script of the agents' next turn answered, as the model reads it. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { text, isError } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	assert.equal(isError, false, text);
	return text.slice(text.indexOf("Output:\n") + "Output:\n".length);
}

describe("a tool set over another kind's things", () => {
	it("shares its tools' namespace: no line of its own in the prompt, and its rows name that one", async () => {
		const rows = JSON.parse(
			await script(
				"return (await tools.pi__things__workspace__things({})).map(({ kind, toolsIn }) => [kind, toolsIn ?? null]);",
			),
		) as [string, string | null][];
		const lines = [
			...h
				.sections()
				.get("codemode")!
				.matchAll(/^- (\w+)/gm),
		].map(([, name]) => name);
		for (const { Kind, over } of SETS) {
			const kind = agentKind(Kind.name);
			assert.deepEqual(
				[
					rows.filter(([name]) => name === kind),
					lines.filter((name) => name === agentKind(over.name)).length,
					lines.includes(kind),
				],
				[[[kind, agentKind(over.name)]], 1, false],
				kind,
			);
		}
	});

	it("shows every tool with its whole description in one lookup, its own in under 900 characters", async () => {
		for (const set of SETS) {
			const namespace = agentKind(set.over.name);
			const shown = await script(`return await api("${namespace}");`);
			assert.deepEqual([...shown.matchAll(/^tools\.(\w+)\(/gm)].map(([, name]) => name).sort(), namesOf(set));
			const root = await (await h.harness(context)).durable.root(context);
			const agent = await root.agent(context);
			const cut = agent.callable.filter(
				({ name, description }) => namesOf(set).includes(name) && !shown.includes(description),
			);
			assert.deepEqual(
				cut.map(({ name }) => name),
				[],
				`${namespace}'s lookup (${shown.length} characters) shortens descriptions`,
			);
			const own = shown.slice(shown.indexOf(`// ${set.first}`));
			assert.ok(own.startsWith(`// ${set.first}`), shown);
			assert.ok(own.trimEnd().length < 900, `${namespace}: its set's own take ${own.length}:\n${own}`);
		}
	});

	it("takes its tools, and no other set's, where a place made one with them off", async () => {
		const all = SETS.flatMap(namesOf);
		for (const set of SETS) {
			// The set's input, `{ disabled }`, which TypeScript can't follow over kinds of any switches.
			const made = await store.make(
				{ workspace: h.workspace, kind: set.Kind.name, name: "Off", input: { disabled: [...set.switches] }, by },
				context,
			);
			const thing = (typeof made === "string" ? made : (made as { thing: ThingId }).thing) as ThingId;
			const left = await eventually(callable, (names) => toolsOf(set).every((name) => !names.has(name)));
			assert.deepEqual(
				all.filter((name) => !left.has(name)),
				all.filter((name) => toolsOf(set).includes(name)),
			);
			await store.remove({ workspace: h.workspace, thing }, context);
			await eventually(callable, (names) => all.every((name) => names.has(name)));
		}
	});
});
