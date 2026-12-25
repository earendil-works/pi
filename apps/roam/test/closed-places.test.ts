// What agents have where nothing comes down from above (a closed place), in a real session with every built-in plugin's
// worker facet: a tool set is there or it isn't, so there it has none of the sets' tools, none of their own make,
// config and switch, none of the settings kinds' (session defaults, skills, ...), and no line of any in the prompt. A
// set gets in two ways: a person makes one there, or an agent sitting elsewhere that is Admin there; that agent also
// changes one whose `manage` is off for the agents sitting in the place, while its own place gives it the tools.
// In an open place each settings kind's own tools go by its `manage`, on unless set.
//
// One server; each case its own sessions, what it closes or makes there its own. Code mode is a set too: where a case
// has to look at the prompt of a closed place, a person made code mode there.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type AnyKind,
	agentKind,
	BACKGROUND_CONTEXT as context,
	sessionOf,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { CodemodeKind } from "@earendil-works/pi-roam/v1/harness";
import { DocumentToolsKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { AgentsFilesKind, type SkillsId, SkillsKind, TemplatesKind } from "@earendil-works/pi-roam/v1/prompt";
import { PublicAddressKind } from "@earendil-works/pi-roam/v1/public-address";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner as machineOwner,
	type PagePerson,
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

/** The kinds that are no set but have tools changing them, by their `manage` (mcp.json's: `mcp/test/files-agent-tools.test.ts`). */
const SETTINGS = [SessionDefaultsKind, AgentsFilesKind, SkillsKind, TemplatesKind, PublicAddressKind];

/** What stays in a closed place, code mode made there: its own tools, and those of the model provider living there. */
const LEFT = [
	...["config", "configure", "make", "switch"].map((verb) => `pi__harness__codemode__${verb}`),
	...["config", "configure", "models"].map((verb) => `pi__providers__model_provider__${verb}`),
];

let t: TestServer;
let store: TestThings;
let owner: PagePerson;
let by: { readonly kind: "person"; readonly person: PagePerson["person"] };
/** The case's session. */
let h: TestHarness;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	by = { kind: "person", person: owner.person };
	store = await thingsStore(t.host, context);
});

after(() => t?.close(context));

beforeEach(async () => {
	h = await opened();
});

afterEach(() => h?.close(context));

/** A session right below Pi, open: everything comes down to it. */
async function opened(): Promise<TestHarness> {
	const made = await testHarness(t, { plugins: BUILT_IN }, context);
	await eventually(
		() => callable(made),
		(names) => names.includes("pi__markdown_documents__document__make") && names.includes("pi__docs__tools__read"),
	);
	return made;
}

/** The tools the agents of `of` can call now, sorted. */
async function callable(of: TestHarness = h): Promise<string[]> {
	const agent = await (await (await of.harness(context)).durable.root(context)).agent(context);
	return agent.callable.map(({ name }) => name).sort();
}

/** Pi's seeded thing of `Kind`. */
async function seeded(Kind: AnyKind): Promise<ThingId> {
	return t.host.root(async (ctx) => (await ctx.get(OneThing, { kind: Kind.name })).thing.value, context);
}

/** Closes the case's session: nothing comes down from above. */
async function closed(): Promise<void> {
	await store.setDefaults({ workspace: h.workspace, showsThings: false }, context);
	await eventually(callable, (names) => !names.some((name) => name.startsWith("pi__things__workspace__")));
}

/** A person makes a thing of `Kind` in the case's session. */
async function byPerson(Kind: AnyKind, input: object): Promise<ThingId> {
	const made = { workspace: h.workspace, kind: Kind.name, name: "Theirs", input, by };
	return (await store.make(made, context)) as unknown as ThingId;
}

/** Runs `code` as a script of the next turn of `of`'s agents: its value parsed, or the error's text. */
async function script(code: string, of: TestHarness = h): Promise<unknown> {
	of.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await of.ask("go", context)).status, "done");
	const { text, isError } = of
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	const said = text.slice(text.indexOf("Output:\n") + "Output:\n".length).trim();
	return isError ? { error: text } : JSON.parse(said);
}

/** The namespaces the last request of the case's session listed. */
const lines = () =>
	[
		...h
			.sections()
			.get("codemode")!
			.matchAll(/^- (\w+)/gm),
	].map(([, name]) => name);

describe("a closed place", () => {
	it("has no tool of any set and none of the settings kinds', and no line of them", async () => {
		await closed();
		// No set's, Agent to agent's among them.
		await eventually(callable, (names) => names.every((name) => name.startsWith("pi__providers__")));
		await byPerson(CodemodeKind, {});
		assert.deepEqual(await eventually(callable, (names) => names.length === LEFT.length), LEFT);
		await script("return 1;");
		assert.deepEqual(lines(), ["pi__harness__codemode", "pi__providers__model_provider"]);
		// One shown there comes down again.
		const item = { kind: "thing", thing: await seeded(MessagesKind) } as const;
		await store.setSwitch({ workspace: h.workspace, item, shown: true }, context);
		await eventually(callable, (names) => names.includes("pi__agent_to_agent__messages__list"));
	});

	it("gets a set from a person", async () => {
		await closed();
		await byPerson(DocumentToolsKind, { disabled: ["make"] });
		const tools = await eventually(callable, (names) => names.includes("pi__markdown_documents__document__read"));
		assert.deepEqual(
			tools.filter((name) => name.startsWith("pi__markdown_documents__")),
			[
				...["edit", "read", "write"].map((verb) => `pi__markdown_documents__document__${verb}`),
				...["config", "make", "switch"].map((verb) => `pi__markdown_documents__tools__${verb}`),
			],
		);
	});

	it("gets a set from an agent elsewhere that is Admin there, never from its own", async () => {
		await closed();
		await byPerson(CodemodeKind, {});
		await eventually(callable, (names) => names.includes("pi__harness__codemode__config"));
		// Its own agents, Admin of their session even: the tool isn't there to call.
		const own = { kind: "agent", session: sessionOf(h.workspace) } as const;
		await store.setRole({ workspace: h.workspace, party: own, role: "admin", source: by, by }, context);
		const refused = (await script("return await tools.pi__markdown_documents__tools__make({});")) as object;
		assert.match(JSON.stringify(refused), /pi__markdown_documents__tools__make/);
		assert.equal("error" in refused, true);
		const setup = await opened();
		try {
			const party = { kind: "agent", session: sessionOf(setup.workspace) } as const;
			await store.setRole({ workspace: h.workspace, party, role: "admin", source: by, by }, context);
			const made = (await script(
				`return await tools.pi__markdown_documents__tools__make({ workspace: "${h.workspace}", disabled: ["make", "manage"] });`,
				setup,
			)) as { thing: string; applies: string };
			assert.equal(made.applies, "elsewhere");
			const given = await eventually(callable, (names) => names.includes("pi__markdown_documents__document__read"));
			// "Agents in here can change this" is off: the place's own agents, Admin or not, lack the set's own tools.
			assert.deepEqual(
				given.filter((name) => name.startsWith("pi__markdown_documents__")),
				["edit", "read", "write"].map((verb) => `pi__markdown_documents__document__${verb}`),
			);
			// The agent sitting elsewhere still changes it, and turns it back on.
			assert.deepEqual(
				await script(
					`return await tools.pi__markdown_documents__tools__switch({ thing: "${made.thing}", tool: "manage", on: true });`,
					setup,
				),
				{ disabled: ["make"] },
			);
			await eventually(callable, (names) => names.includes("pi__markdown_documents__tools__switch"));
			// Admin there alone isn't enough: the tools are its own place's to give.
			const theirs = { workspace: setup.workspace, kind: DocumentToolsKind.name, name: "Theirs" };
			await store.make({ ...theirs, input: { disabled: ["manage"] }, by }, context);
			await eventually(
				() => callable(setup),
				(names) => !names.includes("pi__markdown_documents__tools__switch"),
			);
			const lacks = await script(
				`return await tools.pi__markdown_documents__tools__switch({ thing: "${made.thing}", tool: "manage", on: false });`,
				setup,
			);
			assert.match(JSON.stringify(lacks), /does not exist/);
		} finally {
			await setup.close(context);
		}
	});
});

describe("a settings kind's own tools", () => {
	it("are the agents' in an open place unless its `manage` is off there", async () => {
		const client = await t.client(owner, context);
		for (const Kind of SETTINGS) {
			const form = `${agentKind(Kind.name)}__`;
			const its = (await callable()).filter((name) => name.startsWith(form));
			assert.ok(its.includes(`${form}config`), Kind.name);
			const thing = await seeded(Kind);
			const flip = (on: boolean) =>
				client.root(async (ctx) => {
					const held = await ctx.get(Kind.contract as typeof SkillsKind.contract, {
						workspace: store.pi,
						thing: thing as SkillsId,
					});
					// Each has `switchTool` (`MANAGED`): held as the skills' for the types.
					await held.switchTool!({ tool: "manage", on }, ctx);
				}, context);
			await flip(false);
			const without = await eventually(callable, (names) => !names.some((name) => name.startsWith(form)));
			assert.ok(without.includes("pi__markdown_documents__tools__config"), "no other kind's go");
			await flip(true);
			await eventually(callable, (names) => its.every((name) => names.includes(name)));
		}
	});
});
