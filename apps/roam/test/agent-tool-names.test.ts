// Every code-mode tool a session's agent gets, and its name (target §6, names.md): a worker with the built-in plugins'
// worker facets and every recipe and test plugin giving the agent tools or hooks (`testHarness`, on a faux model, a
// counter held so the harness probe's tools appear, port forwards held so theirs do) installs every tool its plugins give with no name check reported.
// The tools behind code mode are exactly the expected inventory, so a tool left out or renamed fails here, not only in
// a report line. Each is named under a declared kind's, workspace kind's or interface's agent form (`toolOfAgent` reads
// it back; the `Workspace` contract's for the things plugin's own extension), or, for an always-installed extension's
// tool with no kind (`walk__wait`), `<noun>__<verb>`: two identifier parts, which read back to no declared kind.

import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { after, before, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	ThingKindsView,
	toolOfAgent,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { PortsKind } from "@earendil-works/pi-roam/v1/ports";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CounterKind } from "./plugins/harness-probe/contract.ts";

/** A plugin's folder, from `apps/roam`. */
const folder = (path: string) => fileURLToPath(new URL(`../${path}/`, import.meta.url));

/**
 * Every built-in plugin with a worker facet, read from the folder, so a new one is in the inventory without being named
 * here; the base brings its own two (the harness, the sessions plugin).
 */
const BUILT_IN = readdirSync(folder("plugins"), { withFileTypes: true })
	.filter((entry) => entry.isDirectory() && entry.name !== "harness" && entry.name !== "sessions")
	.map(({ name }) => folder(`plugins/${name}`))
	.filter((path) => existsSync(`${path}worker.ts`));

/**
 * The recipes' and the test plugins' that give the agent tools or hooks: the test server loads them besides the
 * built-in ones.
 */
const ADDED = [
	"docs/recipes/rc-dice",
	"docs/recipes/rc-tally",
	"docs/recipes/rc-gauge",
	"test/plugins/harness-probe",
	"test/plugins/harness-hook-probe",
	"test/plugins/transcript-probe",
	"test/plugins/walk",
]
	.map(folder)
	.concat(TEST_PLACES);

/**
 * Every tool behind code mode, sorted: the kinds' tools, the things plugin's lookups, the docs, the terminals, the walk's
 * gate.
 */
const INVENTORY = [
	"acme__dice__tools__config",
	"acme__dice__tools__make",
	"acme__dice__tools__pick",
	"acme__dice__tools__roll",
	"acme__dice__tools__switch",
	"acme__tally__tally__add",
	"acme__tally__tally__make",
	"acme__tally__tally__read",
	"acme__tally__tools__config",
	"acme__tally__tools__make",
	"acme__tally__tools__switch",
	"pi__agent_to_agent__messages__answer",
	"pi__agent_to_agent__messages__config",
	"pi__agent_to_agent__messages__inbox",
	"pi__agent_to_agent__messages__list",
	"pi__agent_to_agent__messages__make",
	"pi__agent_to_agent__messages__send",
	"pi__agent_to_agent__messages__stop",
	"pi__agent_to_agent__messages__switch",
	"pi__canvas__board__change",
	"pi__canvas__board__draw",
	"pi__canvas__board__erase",
	"pi__canvas__board__make",
	"pi__canvas__board__read",
	"pi__canvas__board__view",
	"pi__canvas__tools__config",
	"pi__canvas__tools__make",
	"pi__canvas__tools__switch",
	"pi__coding__project__make",
	"pi__coding__project_tools__config",
	"pi__coding__project_tools__make",
	"pi__coding__project_tools__switch",
	"pi__context__tools__config",
	"pi__context__tools__configure",
	"pi__context__tools__make",
	"pi__context__tools__read",
	"pi__context__tools__search",
	"pi__context__tools__switch",
	"pi__control__plugins__apply",
	"pi__control__plugins__check_updates",
	"pi__control__plugins__config",
	"pi__control__plugins__errors",
	"pi__control__plugins__install",
	"pi__control__plugins__list",
	"pi__control__plugins__new",
	"pi__control__plugins__remove",
	"pi__control__plugins__restart",
	"pi__control__plugins__retry",
	"pi__control__plugins__sources",
	"pi__control__plugins__switch",
	"pi__control__plugins__update",
	"pi__control__tools__config",
	"pi__control__tools__make",
	"pi__control__tools__switch",
	"pi__docs__tools__config",
	"pi__docs__tools__list",
	"pi__docs__tools__make",
	"pi__docs__tools__read",
	"pi__docs__tools__switch",
	"pi__harness__codemode__config",
	"pi__harness__codemode__configure",
	"pi__harness__codemode__make",
	"pi__harness__codemode__switch",
	"pi__harness__places__config",
	"pi__harness__places__make",
	"pi__harness__places__switch",
	"pi__html_widgets__tools__config",
	"pi__html_widgets__tools__make",
	"pi__html_widgets__tools__switch",
	"pi__html_widgets__widget__change_state",
	"pi__html_widgets__widget__edit",
	"pi__html_widgets__widget__errors",
	"pi__html_widgets__widget__frames",
	"pi__html_widgets__widget__make",
	"pi__html_widgets__widget__read",
	"pi__html_widgets__widget__run",
	"pi__html_widgets__widget__state",
	"pi__html_widgets__widget__write",
	"pi__markdown_documents__document__edit",
	"pi__markdown_documents__document__make",
	"pi__markdown_documents__document__read",
	"pi__markdown_documents__document__write",
	"pi__markdown_documents__tools__config",
	"pi__markdown_documents__tools__make",
	"pi__markdown_documents__tools__switch",
	"pi__mcp__files__config",
	"pi__mcp__files__configure",
	"pi__mcp__files__make",
	"pi__mcp__server__ask_sign_in",
	"pi__mcp__server__config",
	"pi__mcp__server__configure",
	"pi__mcp__server__make",
	"pi__mcp__server__reconnect",
	"pi__mcp__server_tools__config",
	"pi__mcp__server_tools__make",
	"pi__mcp__server_tools__switch",
	"pi__model_tools__tools__classify",
	"pi__model_tools__tools__config",
	"pi__model_tools__tools__generate_images",
	"pi__model_tools__tools__make",
	"pi__model_tools__tools__models",
	"pi__model_tools__tools__switch",
	"pi__ports__forwards__close",
	"pi__ports__forwards__config",
	"pi__ports__forwards__list",
	"pi__ports__forwards__make",
	"pi__ports__forwards__open",
	"pi__ports__forwards__switch",
	"pi__prompt__agents_files__config",
	"pi__prompt__agents_files__configure",
	"pi__prompt__agents_files__make",
	"pi__prompt__instructions__make",
	"pi__prompt__instructions__read",
	"pi__prompt__instructions__write",
	"pi__prompt__instructions_tools__config",
	"pi__prompt__instructions_tools__make",
	"pi__prompt__instructions_tools__switch",
	"pi__prompt__skills__config",
	"pi__prompt__skills__configure",
	"pi__prompt__skills__make",
	"pi__prompt__templates__config",
	"pi__prompt__templates__configure",
	"pi__prompt__templates__make",
	"pi__providers__model_provider__config",
	"pi__providers__model_provider__configure",
	"pi__providers__model_provider__models",
	"pi__public_address__address__config",
	"pi__public_address__address__configure",
	"pi__sessions__defaults__config",
	"pi__sessions__defaults__configure",
	"pi__sessions__defaults__make",
	"pi__sessions__session__archive",
	"pi__sessions__session__config",
	"pi__sessions__session__configure",
	"pi__sessions__session__make",
	"pi__sessions__session_tools__config",
	"pi__sessions__session_tools__make",
	"pi__sessions__session_tools__switch",
	"pi__subagents__tools__answer",
	"pi__subagents__tools__config",
	"pi__subagents__tools__list",
	"pi__subagents__tools__make",
	"pi__subagents__tools__send",
	"pi__subagents__tools__spawn",
	"pi__subagents__tools__stop",
	"pi__subagents__tools__switch",
	"pi__subagents__tools__update",
	"pi__terminals__tools__capture",
	"pi__terminals__tools__close",
	"pi__terminals__tools__config",
	"pi__terminals__tools__list",
	"pi__terminals__tools__make",
	"pi__terminals__tools__open",
	"pi__terminals__tools__read",
	"pi__terminals__tools__send",
	"pi__terminals__tools__switch",
	"pi__test_places__place__make",
	"pi__things__workspace__add_member",
	"pi__things__workspace__archive",
	"pi__things__workspace__archived",
	"pi__things__workspace__ask",
	"pi__things__workspace__ask_elevation",
	"pi__things__workspace__candidates",
	"pi__things__workspace__drop_elevation",
	"pi__things__workspace__group",
	"pi__things__workspace__groups",
	"pi__things__workspace__hide",
	"pi__things__workspace__invite",
	"pi__things__workspace__invite_link",
	"pi__things__workspace__invites",
	"pi__things__workspace__make_group",
	"pi__things__workspace__move",
	"pi__things__workspace__open",
	"pi__things__workspace__preview_invite",
	"pi__things__workspace__preview_move",
	"pi__things__workspace__preview_private",
	"pi__things__workspace__remove",
	"pi__things__workspace__remove_group",
	"pi__things__workspace__remove_member",
	"pi__things__workspace__rename",
	"pi__things__workspace__rename_group",
	"pi__things__workspace__request",
	"pi__things__workspace__request_schema",
	"pi__things__workspace__requests",
	"pi__things__workspace__restore",
	"pi__things__workspace__revoke_invite",
	"pi__things__workspace__roles",
	"pi__things__workspace__set_private",
	"pi__things__workspace__set_role",
	"pi__things__workspace__set_role_extra",
	"pi__things__workspace__show_things",
	"pi__things__workspace__things",
	"pi__things__workspace__unset_role",
	"pi__things__workspace__withdraw",
	"pi__things__workspace__workspaces",
	"pi__tools__coding__config",
	"pi__tools__coding__configure",
	"pi__tools__coding__make",
	"pi__tools__coding__switch",
	"pi__vcs__tools__comment",
	"pi__vcs__tools__comments",
	"pi__vcs__tools__config",
	"pi__vcs__tools__make",
	"pi__vcs__tools__reply",
	"pi__vcs__tools__resolve",
	"pi__vcs__tools__switch",
	"roam_test_harness_probe__counter__add",
	"roam_test_harness_probe__counter__list",
	"walk__wait",
];

/** The namespace of the plugin tools, no kind's: they kept it when the plugin tools kind (`pi.control.tools`) came to give them. */
const PLUGIN_TOOLS = "pi.control.plugins";

/** A free tool name: `<noun>__<verb>`, each an identifier part of lower-case letters, digits and `_` inside. */
const NOUN_VERB = /^[a-z][a-z0-9]*(_[a-z0-9]+)*__[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

let t: TestServer;
let h: TestHarness;

/** What was reported while the tools were installed. */
const said: string[] = [];

before(async () => {
	mock.method(console, "error", (...args: unknown[]) => void said.push(args.map(String).join(" ")));
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, ...ADDED] }, context);
	h = await testHarness(t, { plugins: [...BUILT_IN, ...ADDED] }, context);
});

after(async () => {
	mock.restoreAll();
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

describe("the agent's tool names", () => {
	it("are the expected inventory, each under a declared agent form or `<noun>__<verb>`, none reported", async () => {
		// A counter the agents may count: the harness probe gives its list and add only then.
		const { person } = await machineOwner(t, context);
		const counter = await t.host.root(async (ctx) => {
			const author = { kind: "person", person } as const;
			const made = await makeThing(
				await ctx.get(Things, {}),
				CounterKind,
				{ workspace: h.workspace, name: "Laps", input: {}, by: author },
				ctx,
			);
			return made.thing;
		}, context);
		await h.held(counter, (held) => held.granted.has("count"), within("the counter held", context));
		// Port forwards, seeded in Pi: their part gives the forward tools while held with Use.
		const ports = await until(
			(await t.host.get(OneThing, { kind: PortsKind.name }, context)).thing,
			(id) => id !== "",
			within("port forwards", context),
		);
		await h.held(ports, (held) => held.granted.has("use"), within("port forwards held", context));
		const harness = await h.harness(context);
		const agent = await (await harness.durable.root(context)).agent(context);
		const kinds = await t.host.root(async (ctx) => {
			const view = await ctx.get(ThingKindsView, {});
			return new Set([
				...Object.keys(view.kinds.value),
				...Object.keys(view.workspaceKinds.value),
				...Object.keys(view.interfaces.value),
				Workspace.name,
				PLUGIN_TOOLS,
			]);
		}, context);
		const behind = agent.callable
			.map(({ name }) => name)
			.filter((name) => name !== "codemode" && !agent.tools.some((tool) => tool.name === name))
			.sort();
		assert.deepEqual(behind, INVENTORY);
		const declared = (name: string) => {
			const kind = toolOfAgent(name)?.name;
			return kind !== undefined && kinds.has(kind);
		};
		assert.deepEqual(
			behind.filter((name) => !declared(name) && !NOUN_VERB.test(name)),
			[],
		);
		assert.deepEqual([h.errors, t.errors], [[], []]);
		assert.deepEqual(
			said.filter((line) => line.includes("the tool")),
			[],
			"no tool left out for its name",
		);
	});
});
