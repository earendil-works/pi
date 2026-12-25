// The tool sets over other kinds' things (the document tools and their like: `switchedTools` with a namespace) in a real
// session with every built-in plugin's worker facet, as an ordinary session has them: Pi's seeded set gives each tool,
// and its own make, config and switch, in one namespace, so a set costs the prompt no line; a lookup of the namespace
// (`api()`) shows every tool with its whole description, the set's own three in under 900 characters, its make saying
// first what it makes and what not and how its switches are named; a thing of the set names that namespace as where its
// tools are, which the refusal of a second one in a place sends to; no section of the prompt names a set, for an Admin
// either. A set a place makes with every tool off takes all of them, and no other set's. (A set's page: `agent-tool-pages.test.tsx`.)

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type AnyKind,
	agentKind,
	agentTool,
	BACKGROUND_CONTEXT as context,
	sessionOf,
	type ThingId,
	ThingKindsView,
} from "@earendil-works/pi-roam/v1";
import { A2A_SWITCHES, MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { BOARD_SWITCHES, BoardKind, BoardToolsKind } from "@earendil-works/pi-roam/v1/canvas";
import { PROJECT_SWITCHES, Project, ProjectToolsKind } from "@earendil-works/pi-roam/v1/coding";
import { ContextToolsKind } from "@earendil-works/pi-roam/v1/context";
import { DOCS_SWITCHES, DocsToolsKind } from "@earendil-works/pi-roam/v1/docs";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { WIDGET_SWITCHES, WidgetKind, WidgetToolsKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DOCUMENT_SWITCHES, DocumentKind, DocumentToolsKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { MCP_SERVER_SWITCHES, McpServerKind, McpServerToolsKind } from "@earendil-works/pi-roam/v1/mcp";
import { ModelToolsKind } from "@earendil-works/pi-roam/v1/model-tools";
import { PORTS_SWITCHES, PortsKind } from "@earendil-works/pi-roam/v1/ports";
import { INSTRUCTIONS_SWITCHES, InstructionsKind, InstructionsToolsKind } from "@earendil-works/pi-roam/v1/prompt";
import { SESSION_SWITCHES, SessionToolsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import { TERMINAL_SWITCHES, TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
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
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { REVIEW_SWITCHES, ReviewToolsKind } from "@earendil-works/pi-roam/v1/vcs";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { KindTools } from "@earendil-works/pi-roam/v1/worker/harness";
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
	{
		Kind: SessionToolsKind,
		over: SessionWorkspace,
		switches: SESSION_SWITCHES,
		first: "Makes a set of Session tools for a place, not a session: ",
	},
	{
		Kind: ProjectToolsKind,
		over: Project,
		switches: PROJECT_SWITCHES,
		first: "Makes a set of Project tools for a place, not a project: ",
	},
	{
		Kind: InstructionsToolsKind,
		over: InstructionsKind,
		switches: INSTRUCTIONS_SWITCHES,
		first: "Makes a set of Instructions tools for a place, not instructions: ",
	},
	{
		Kind: McpServerToolsKind,
		over: McpServerKind,
		switches: MCP_SERVER_SWITCHES,
		first: "Makes a set of MCP server tools for a place, not a server: ",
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

/** Makes a set of `Kind` in the session with `input`, for `fn`, then takes it away again. */
async function withSet(Kind: AnyKind, input: object, fn: () => Promise<void>): Promise<void> {
	const made = (await store.make(
		{ workspace: h.workspace, kind: Kind.name, name: "Mine", input, by },
		context,
	)) as unknown as ThingId;
	try {
		await fn();
	} finally {
		await store.remove({ workspace: h.workspace, thing: made }, context);
		await eventually(callable, (names) => SETS.every((set) => namesOf(set).every((name) => names.has(name))));
	}
}

/** The sets of whose namespace nothing is left but their own tools once every tool is off: those switching all off. */
const ALONE: readonly {
	readonly Kind: AnyKind;
	readonly namespace: string;
	readonly off: object;
	/** One of its tools, gone with the others. */
	readonly gone: string;
}[] = [
	...SETS.map(({ Kind, over, switches }) => ({
		Kind,
		namespace: agentKind(over.name),
		off: { disabled: [...switches] },
		gone: agentTool(over.name, switches[0]!),
	})),
	...[
		[DocsToolsKind, DOCS_SWITCHES, "list"] as const,
		[TerminalToolsKind, TERMINAL_SWITCHES, "open"] as const,
		[ReviewToolsKind, REVIEW_SWITCHES, "comment"] as const,
		[PortsKind, PORTS_SWITCHES, "open"] as const,
		[MessagesKind, A2A_SWITCHES, "send"] as const,
		[ContextToolsKind, ["search", "read", "handoff"], "search"] as const,
		[ModelToolsKind, ["classifiers", "images"], "models"] as const,
	].map(([Kind, switches, tool]) => ({
		Kind,
		namespace: agentKind(Kind.name),
		off: { disabled: [...switches] },
		gone: agentTool(Kind.name, tool),
	})),
	{
		Kind: SubagentToolsKind,
		namespace: agentKind(SubagentToolsKind.name),
		off: { enabled: false },
		gone: agentTool(SubagentToolsKind.name, "spawn"),
	},
];

describe("a set with every tool off", () => {
	it("says of its namespace only that it sets the tools up, in the prompt and among a subagent's tools", async () => {
		const line = (namespace: string) =>
			new RegExp(`^- ${namespace}: (.*)$`, "m").exec(h.sections().get("codemode")!)?.[1];
		for (const { Kind, namespace, off, gone } of ALONE) {
			await script("return 1;");
			assert.doesNotMatch(line(namespace)!, /settings only/, namespace);
			await withSet(Kind, off, async () => {
				await eventually(callable, (names) => !names.has(gone));
				await script("return 1;");
				assert.equal(line(namespace), `${Kind.info.seed!.name}: settings only.`);
				if (Kind === SubagentToolsKind || Kind === MessagesKind) return;
				const given = await script(
					`return (await tools.pi__subagents__tools__list({})).tools.find(({ name }) => name === "${namespace}").about;`,
				);
				assert.match(given, /settings only/, namespace);
			});
		}
	});
});

describe("a set's own make", () => {
	it("says in its first words that it makes a set for a place", async () => {
		const agent = await (await (await h.harness(context)).durable.root(context)).agent(context);
		const { kinds } = await t.host.get(ThingKindsView, {}, context);
		const sets = Object.values(kinds.value).filter((kind) => kind.implements === AgentTools.name);
		const own = new Set(sets.map(({ name }) => agentTool(name, "make")));
		const makes = agent.callable.filter(({ name }) => own.has(name));
		assert.equal(makes.length, sets.length);
		assert.deepEqual(
			makes.filter(({ description }) => !/^Makes a set of .* for a place/.test(description)).map(({ name }) => name),
			[],
		);
	});

	it("sends whoever looks for what its tools make to the tool that does", async () => {
		for (const [query, Kind, tool] of [
			["make a port forward", PortsKind, "open"],
			["make a terminal", TerminalToolsKind, "open"],
			["make a subagent", SubagentToolsKind, "spawn"],
			["make a review comment", ReviewToolsKind, "comment"],
		] as const) {
			const found = await script(`return await api({ query: ${JSON.stringify(query)} });`);
			const [make, does] = [agentTool(Kind.name, "make"), agentTool(Kind.name, tool)];
			// The tool itself, or what its namespace says first (a long tool ranks below its short neighbours).
			assert.ok(found.includes(`${does}(`) || found.includes(`// ${tool} makes `), `${query}: ${found}`);
			// Where the set's own is the first hit, its text just above says that it isn't what was asked for.
			const at = found.indexOf(`tools.${make}(`);
			if (at !== -1)
				assert.match(found.slice(0, at), /Makes a set of .* for a place, not an? /, `${query}: ${found}`);
		}
	});
});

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

	it("says how to name its switches in its lookup, and names them all when one is wrong", async () => {
		for (const set of SETS) {
			const own = (await script(`return await api("${agentKind(set.over.name)}");`)).split(`// ${set.first}`)[1]!;
			assert.match(own, /`disabled`[^.]*last parts/, own);
			assert.match(own, /`tool`[^.]*last part/, own);
			const made = await script(
				`try { return await tools.${agentTool(set.Kind.name, "make")}({ disabled: ["reed"] }); } catch (error) { return error.message; }`,
			);
			assert.ok(made.includes(`reed is no switch here: ${[...set.switches, "manage"].join(", ")}`), made);
		}
	});

	it("costs a request nothing: no section names a set, for the agents' own role and for Admin", async () => {
		const own = { kind: "agent", session: sessionOf(h.workspace) } as const;
		const forms = SETS.map(({ Kind }) => agentKind(Kind.name));
		const named = () => [...h.sections()].filter(([, text]) => forms.some((form) => text.includes(form)));
		await script("return 1;");
		assert.deepEqual(named(), []);
		await store.setRole({ workspace: h.workspace, party: own, role: "admin", source: by, by }, context);
		// What an Admin may make here is told: the sets of old, never these, which `api()` shows.
		await eventually(
			async () => {
				await script("return 1;");
				return h.sections().get("where")!;
			},
			(where) => where.includes(agentTool(CodingToolsKind.name, "make")),
		);
		assert.deepEqual(named(), []);
	});

	it("is found through what the refusal of a second one in a place names", async () => {
		for (const { Kind, over } of SETS) {
			const make = agentTool(Kind.name, "make");
			const [first, refusal] = JSON.parse(
				await script(
					`const { thing } = await tools.${make}({}); ` +
						`return [thing, await tools.${make}({}).then(() => "", (error) => error.message)];`,
				),
			) as [ThingId, string];
			assert.match(refusal, /change that one: the place's things list it, its tools' namespace in `toolsIn`$/);
			const shown = await script(
				`const rows = await tools.pi__things__workspace__things({ kind: "${agentKind(Kind.name)}" }); ` +
					`return await api(rows.find(({ thing }) => thing === "${first}").toolsIn);`,
			);
			assert.ok(shown.includes(`tools.${agentTool(Kind.name, "switch")}(`), `${over.name}: ${shown}`);
			await store.remove({ workspace: h.workspace, thing: first }, context);
		}
	});

	it("is declared with its namespace's line, as every kind's tools are", async () => {
		const declared = (await h.host.registry(KindTools, context)).value;
		assert.ok(SETS.every(({ Kind }) => declared.has(Kind.name)));
		assert.deepEqual(
			[...declared].filter(([, { value }]) => typeof value.description !== "string").map(([kind]) => kind),
			[],
		);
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
