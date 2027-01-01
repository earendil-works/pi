// The control plugin's tools for the agents (`worker.ts`, `agent-plugins.ts`; target §6), run by a real session's
// agents on a faux model (`testHarness`) against a real server (`testServer`): a script that edited a plugin in the
// server's user root applies it and gets the record (the plugin applied, its failure's located lines while it is
// broken, the call then an error result with the record still its value; a web facet importing a name its host
// package doesn't export failing the page's build with the file, line and name); with This device hidden in the session the
// agents hold no Work on it, and apply and restart are refused, saying so; on a server no supervisor runs, restart
// is refused saying why (a restart would only stop it); the config tool reads the config files through their display,
// checked; the list shows each plugin's switch and state, the switch turns a plugin off and on again, and a refused
// switch is an error result with the refusal its value (a script gets the value); the errors tool reads the errors
// pages hit (reported as a page does, one in a plugin's published script mapped to its file), the newest first, one
// plugin's when named, and an apply of that plugin's server code alone answers it among the plugins it touched with
// page errors (its page script stays, so do they); the plugin source tools install a
// folder source and list it, behind the same Work; `new` makes a plugin repository in a new folder (`~/` in the server's
// home) and installs it as a folder source, its plugin loaded, and refuses a folder that exists, a name a plugin of the
// Pi has and a folder in a plugin root. An agent of a session on a worker of the server's runner turning off the
// harness it runs on: its call ends interrupted (an error result, the switch its one call), is never run again once the
// harness is back and claims nothing, and the owner's `plugin-list` says off meanwhile (last: it switches the server's
// plugins, and switches them back). A supervised server's restart end to end is `agent-e2e.test.ts`'s.

import assert from "node:assert/strict";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	makeWorkspace,
	OneThing,
	type PluginListAnswer,
	ServerCommands,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import {
	defineTask,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { publishedFrame, reportPageErrors } from "../../../test/page-errors-report.ts";
import { folders, gitRepository, plugin as pluginFiles, write } from "../../../test/plugin-sources/sources-server.ts";
import { manifestOf, pluginFile } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { warmWorkers } from "../../../test/worker-cache.ts";

/** The control plugin's folder: its worker facet is the session's. */
const CONTROL = fileURLToPath(new URL("../", import.meta.url));

/** A plugin's server facet that builds and sets up nothing. */
const SERVER_OK = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** A plugin's web facet with an error it never throws: what a page's frame names in its published script. */
const PAGED_WEB =
	'import { defineFacet } from "@earendil-works/pi-roam/v1";\n' +
	'export default defineFacet(() => { if (Math.random() > 2) throw new Error("paged: boom"); });\n';

/** A server facet that does not build: a syntax error, which the build locates. */
const SERVER_BROKEN = `${SERVER_OK}export const broken = ;\n`;

let t: TestServer;
let h: TestHarness;

before(async () => {
	// The agent reads restartNeeded through the tool: compare the base files behind that answer.
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER], bases: "recorded" }, context);
	h = await testHarness(t, { plugins: [CONTROL] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** A task that owns a subagent's conversation here (never run: the test only needs its record). */
const ANCHOR = defineTask<null, { phase: "done" }, null>({
	name: "test.anchor",
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

/** Runs `code` as a script of the agents' next turn: what it returned, as the script's result's text has it. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const text = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!.text;
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** How the last script's apply call ended, as its result lists it (`ok`, `error`): the card's "Apply failed". */
async function applyStatus(): Promise<string | undefined> {
	return (await lastCall("pi__control__plugins__apply"))?.status;
}

/** The last script's call of tool `name`, as its result lists it: how it ended. */
async function lastCall(name: string): Promise<{ status: string } | undefined> {
	const root = (await (await h.harness(context)).durable.conversation(ROOT_CONVERSATION_ID, context))!;
	const result = (await root.context(context)).messages.filter((message) => message.role === "toolResult").at(-1);
	// Code mode's result lists its script's calls in its details (the transcript's cards read them alike).
	const calls = (result?.details as { calls?: { name: string; status: string }[] } | undefined)?.calls ?? [];
	return calls.findLast((call) => call.name === name);
}

/**
 * Writes a plugin named `name` in the user root's folder `folder`, requiring `requires`: its server facet serves the
 * command `<folder>-ping` while it runs.
 */
async function plugin(folder: string, name: string, requires: readonly string[] = []): Promise<void> {
	const dir = join(t.userRoot, folder);
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name, version: "1.0.0", title: name, description: `The plugin ${name}.`, requires }),
	);
	await writeFile(
		join(dir, "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("${name}").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "${folder}-ping", run: async () => "pong" });
	});
});
`,
	);
}

/** Whether the plugin in folder `folder` runs on the server: its command is served. */
async function runs(folder: string): Promise<boolean> {
	return (await t.host.registry(ServerCommands, context)).value.has(`${folder}-ping`);
}

/** Writes `text` as the user-root plugin `edited`'s server facet. */
async function edit(text: string): Promise<void> {
	await mkdir(join(t.userRoot, "edited"), { recursive: true });
	await writeFile(join(t.userRoot, "edited", "plugin.json"), manifestOf("edited"));
	await writeFile(join(t.userRoot, "edited", "server.ts"), text);
}

/** Shows or hides This device in the session: hidden, the session's agents hold no Work on it. */
async function showDevice(shown: boolean): Promise<void> {
	const store = await thingsStore(t.host, context);
	const device = await t.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
		context,
	);
	await store.setSwitch({ workspace: h.workspace, item: { kind: "thing", thing: device }, shown }, context);
}

describe("the agents' apply, restart and config", () => {
	it("applies an edited plugin and answers the record, a failure with its located lines", async () => {
		await edit(SERVER_OK);
		const applied = (await script("return await tools.pi__control__plugins__apply({});")) as {
			kind: string;
			plugins: string[];
			record: { seq: number; restartNeeded: string[] };
		};
		assert.ok(applied.kind === "applied" && applied.plugins.includes("edited (edited)"), JSON.stringify(applied));
		assert.deepEqual(applied.record.restartNeeded, []);
		assert.equal(await applyStatus(), "ok", "an apply that failed nowhere is no error");
		// The Game lab, ERNDL-2015: only its plugin.json edited, and the answer said nothing had changed.
		const manifest = { ...(JSON.parse(manifestOf("edited")) as object), version: "1.1.0" };
		await writeFile(join(t.userRoot, "edited", "plugin.json"), JSON.stringify(manifest));
		const alone = (await script("return await tools.pi__control__plugins__apply({});")) as {
			plugins: string[];
			manifests: string[];
		};
		assert.deepEqual([alone.plugins, alone.manifests], [[], ["edited"]]);
		// Astra 3, ERNDL-2015's last round: with code that doesn't build beside it, the answer said "no code".
		await writeFile(join(t.userRoot, "edited", "plugin.json"), manifestOf("edited"));
		await writeFile(join(t.userRoot, "edited", "server.ts"), SERVER_BROKEN);
		const broken = (await script("return await tools.pi__control__plugins__apply({});")) as typeof alone;
		assert.deepEqual(broken.manifests, ["edited"]);
		await edit(SERVER_BROKEN);
		const failed = (await script(`
			const { record } = await tools.pi__control__plugins__apply({});
			return { seq: record.seq, failed: record.steps.flatMap((step) => step.hosts.flatMap((host) =>
				host.kind === "reloaded" ? host.failed : [])) };
		`)) as { seq: number; failed: { plugin: string; lines: string[] }[] };
		assert.ok(failed.seq > applied.record.seq);
		const lines = failed.failed.find(({ plugin }) => plugin === "edited")?.lines ?? [];
		assert.ok(
			lines.some((line) => /^server\.ts:\d+:\d+: /.test(line)),
			`the failure's located lines: ${JSON.stringify(failed)}`,
		);
		assert.equal(await applyStatus(), "error", "a failed apply is an error result, its record still the value");
		await edit(SERVER_OK);
		await script("return await tools.pi__control__plugins__apply({});");
	});

	it("answers a web facet importing a name its host package lacks as the page's build failure, file, line and name", async () => {
		const file = await pluginFile(t.userRoot, "fonts", "web.tsx");
		// `defineFacet` is `/v1`'s, not `/v1/web`'s.
		await writeFile(
			file,
			'import { defineFacet } from "@earendil-works/pi-roam/v1/web";\nexport default defineFacet(() => {});\n',
		);
		const failed = (await script(`
			const { record } = await tools.pi__control__plugins__apply({});
			return { failed: record.steps.flatMap((step) => step.name !== "web" ? [] : step.hosts.flatMap((host) =>
				host.kind === "reloaded" ? host.failed : [])) };
		`)) as { failed: { plugin: string; lines: string[] }[] };
		assert.deepEqual(failed.failed, [
			{
				plugin: "fonts",
				lines: ['web.tsx:1:10: No matching export in "@earendil-works/pi-roam/v1/web" for import "defineFacet"'],
			},
		]);
		assert.equal(await applyStatus(), "error");
		await rm(join(t.userRoot, "fonts"), { recursive: true });
		await script("return await tools.pi__control__plugins__apply({});");
	});

	it("reads the errors pages hit, the newest first, one plugin's when named; an apply names the plugins it touched with some", async () => {
		await mkdir(join(t.userRoot, "paged"), { recursive: true });
		await writeFile(join(t.userRoot, "paged", "plugin.json"), manifestOf("paged"));
		await writeFile(join(t.userRoot, "paged", "server.ts"), SERVER_OK);
		await writeFile(join(t.userRoot, "paged", "web.ts"), PAGED_WEB);
		await t.apply(context);
		const ann = await machineOwner(t, context);
		const leo = await person(t, { name: "Leo" }, context);
		const frame = await publishedFrame(t, ann, ids.pluginPath("paged"), "paged: boom");
		await reportPageErrors(t, ann, [{ message: "Error: paged: boom", frames: [frame] }], context);
		await reportPageErrors(t, leo, [{ message: "Error: the page's own", frames: [] }], context);
		const read = (await script(`
			const all = await tools.pi__control__plugins__errors({});
			const paged = await tools.pi__control__plugins__errors({ plugin: "paged" });
			return { all: all.errors.map(({ plugin, name, owner }) => ({ plugin, name, owner })), paged: paged.errors.map(({ where }) => where) };
		`)) as { all: unknown[]; paged: (string | null)[] };
		assert.deepEqual(read.all, [
			{ plugin: null, name: "Leo", owner: false },
			{ plugin: "paged", name: ann.name, owner: true },
		]);
		assert.deepEqual(read.paged, ["web.ts:2:75"]);
		// An apply of its server code alone: its page script stays, and so do its page errors.
		await writeFile(join(t.userRoot, "paged", "server.ts"), `${SERVER_OK}// edited\nexport const edited = 1;\n`);
		const applied = (await script("return await tools.pi__control__plugins__apply({});")) as {
			pageErrors: { plugin: string; errors: number }[];
		};
		assert.deepEqual(applied.pageErrors, [{ plugin: "paged (paged)", errors: 1 }]);
	});

	it("refuses apply and restart while the agents hold no Work on This device, saying so", async () => {
		await showDevice(false);
		try {
			const refused = (await script(`
				const apply = await tools.pi__control__plugins__apply({}).then(() => "applied", (e) => e.message);
				const restart = await tools.pi__control__plugins__restart({}).then(() => "restarted", (e) => e.message);
				const config = await tools.pi__control__plugins__config({}).then(() => "read", (e) => e.message);
				const list = await tools.pi__control__plugins__list({}).then(() => "listed", (e) => e.message);
				const turned = await tools.pi__control__plugins__switch({ plugins: ["pi.ssh"], on: false })
					.then(() => "switched", (e) => e.message);
				const sources = await tools.pi__control__plugins__sources({}).then(() => "listed", (e) => e.message);
				const install = await tools.pi__control__plugins__install({ source: "npm:acme" }).then(() => "installed", (e) => e.message);
				const made = await tools.pi__control__plugins__new({ folder: "~/code/refused", name: "ana.refused", description: "D." }).then(() => "made", (e) => e.message);
				const errors = await tools.pi__control__plugins__errors({}).then(() => "read", (e) => e.message);
				return { apply, restart, config, list, turned, sources, install, made, errors };
			`)) as Record<
				"apply" | "restart" | "config" | "list" | "turned" | "sources" | "install" | "made" | "errors",
				string
			>;
			for (const said of Object.values(refused))
				assert.match(said, /need Work on This device/, "no Work on This device: refused, saying so");
			await assert.rejects(stat(join(t.home, "code", "refused")), { code: "ENOENT" }, "nothing made");
		} finally {
			await showDevice(true);
		}
	});

	it("installs a folder plugin source and lists it; a removal of a source not listed is an error result", async () => {
		const folder = join(t.dataDir, "..", "agents-plugin");
		await mkdir(folder, { recursive: true });
		await writeFile(
			join(folder, "plugin.json"),
			JSON.stringify({ name: "ana.agents", version: "1.0.0", title: "Agents", description: "Agents." }),
		);
		await writeFile(join(folder, "server.ts"), SERVER_OK);
		const done = (await script(`
			const installed = await tools.pi__control__plugins__install({ source: ${JSON.stringify(folder)} });
			const listed = await tools.pi__control__plugins__sources({});
			const removed = await tools.pi__control__plugins__remove({ source: "npm:@acme/none" }).then(() => "removed", (e) => e.message);
			return { installed: installed.kind, plugins: installed.plugins, sources: listed.sources.map((row) => row.layer ?? row.listing.layer), removed };
		`)) as { installed: string; plugins: string[]; sources: string[]; removed: string };
		assert.deepEqual([done.installed, done.plugins, done.sources], ["installed", ["ana.agents"], ["app"]]);
		assert.match(done.removed, /no such plugin source is listed/);
	});

	it("installs a plugin with the one it says it requires from a source, and says both", async (test) => {
		const { temp, clean } = folders();
		test.after(clean);
		const needed = await gitRepository("agents-needed", pluginFiles("ana.needed"), temp);
		const folder = join(t.dataDir, "..", "agents-needing");
		await write(folder, pluginFiles("ana.needing"));
		const manifest = {
			...(JSON.parse(pluginFiles("ana.needing")["plugin.json"] ?? "{}") as object),
			requires: ["ana.needed"],
			requiresFrom: { "ana.needed": { source: needed.source } },
		};
		await writeFile(join(folder, "plugin.json"), JSON.stringify(manifest));
		const done = (await script(`
			const installed = await tools.pi__control__plugins__install({ source: ${JSON.stringify(folder)} });
			return { kind: installed.kind, plugins: installed.plugins, with: installed.with.map((each) => [each.source, each.outcome.kind, each.plugins]) };
		`)) as { kind: string; plugins: string[]; with: unknown[] };
		assert.deepEqual(done, {
			kind: "installed",
			plugins: ["ana.needing"],
			with: [[needed.source, "installed", ["ana.needed"]]],
		});
	});

	it("removes no source other plugins need, saying who, unless told to anyway", async (test) => {
		const { temp, clean } = folders();
		test.after(clean);
		const needed = await gitRepository("kept-needed", pluginFiles("ana.kept-needed"), temp);
		const folder = join(t.dataDir, "..", "kept-needing");
		const manifest = JSON.parse(pluginFiles("ana.kept-needing")["plugin.json"] ?? "{}") as object;
		const requiresFrom = { "ana.kept-needed": { source: needed.source } };
		await write(folder, {
			...pluginFiles("ana.kept-needing"),
			"plugin.json": JSON.stringify({ ...manifest, requires: ["ana.kept-needed"], requiresFrom }),
		});
		const { refused, removed } = (await script(`
			await tools.pi__control__plugins__install({ source: ${JSON.stringify(folder)} });
			const source = ${JSON.stringify(needed.source)};
			const refused = await tools.pi__control__plugins__remove({ source });
			const removed = await tools.pi__control__plugins__remove({ source, anyway: true });
			return { refused: refused.sources[0].outcome, removed: removed.sources[0].outcome.kind };
		`)) as { refused: { kind: string; why: string }; removed: string };
		assert.deepEqual(refused, {
			kind: "refused",
			why: "ana.kept-needing needs ana.kept-needed: ask the person, then send anyway: true",
		});
		assert.equal(removed, "removed");
	});

	it("makes a new plugin in a new folder and installs it as a folder source; refuses a taken folder, name or plugin root", async () => {
		await mkdir(join(t.home, "code"), { recursive: true });
		await mkdir(join(t.userRoot, "inner"), { recursive: true });
		const made = (await script(`
			const made = await tools.pi__control__plugins__new({ folder: "~/code/made", name: "ana.made", description: "Made by the agents." });
			const listed = await tools.pi__control__plugins__list({});
			const again = await tools.pi__control__plugins__new({ folder: "~/code/made", name: "ana.again", description: "D." }).then(() => "made", (e) => e.message);
			const taken = await tools.pi__control__plugins__new({ folder: "~/code/other", name: "ana.made", description: "D." }).then(() => "made", (e) => e.message);
			const root = await tools.pi__control__plugins__new({ folder: ${JSON.stringify(join(t.userRoot, "inner", "x"))}, name: "ana.inner", description: "D." }).then(() => "made", (e) => e.message);
			const spaced = await tools.pi__control__plugins__new({ folder: "~/code/made ", name: "ana.spaced", description: "D." }).then(() => "made", (e) => e.message);
			return {
				kind: made.kind, folder: made.folder, files: made.files.length, install: made.install.kind,
				rollout: made.install.rollout?.kind, failed: made.failed,
				loaded: listed.plugins.some((plugin) => plugin.name === "ana.made" && plugin.state === "loaded"), again, taken, root, spaced,
			};
		`)) as Record<string, unknown>;
		assert.deepEqual(
			{ ...made, again: undefined, taken: undefined, root: undefined, spaced: undefined },
			{
				kind: "made",
				folder: join(t.home, "code", "made"),
				files: 14,
				install: "installed",
				rollout: "applied",
				failed: false,
				loaded: true,
				again: undefined,
				taken: undefined,
				root: undefined,
				spaced: undefined,
			},
		);
		assert.equal((await lastCall("pi__control__plugins__new"))?.status, "error", "the last call, refused");
		assert.match(String(made.again), /already exists: new makes a new folder/);
		assert.match(String(made.taken), /ana\.made is a plugin of this Pi already/);
		assert.match(
			String(made.root),
			/is in or holds the plugin root .*: new makes a plugin as a source in a folder of its own/,
		);
		// A trailing space would be trimmed from the source's text, naming the folder made before (Astra, must 3).
		assert.match(String(made.spaced), /no space at the start or end of its last name/);
	});

	it("refuses a restart in a subagent's conversation: the main agent's only (scope main)", async () => {
		const harness = await h.harness(context);
		// A subagent's conversation: one a task owns (a background task of the main one, never run here).
		const sub = await harness.durable.commit(async (tx) => {
			const taskId = await tx.createTask(ANCHOR, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
				background: true,
			});
			return (await tx.createConversation({ ownership: { kind: "task", taskId } })).id;
		}, context);
		h.respond([
			fauxAssistantMessage(
				[
					fauxToolCall("codemode", {
						code: `return { restart: await tools.pi__control__plugins__restart({}).then(() => "restarted", (e) => e.message) };`,
					}),
				],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const author = { kind: "agent", session: h.session, name: "Test" } as const;
		await harness.submit(conversationKey(sub), { text: "go", requestId: "r-sub", author }, context);
		const conversation = (await harness.durable.conversation(sub, context))!;
		await conversation.waitForIdle(context);
		const result = (await conversation.context(context)).messages.filter(({ role }) => role === "toolResult").at(-1);
		assert.match(
			JSON.stringify(result?.content),
			/for the session's top-level conversations, not a subagent's/,
			"a subagent's restart refused",
		);
	});

	it("reads the config files, checked, showing nothing of a value its file doesn't let show", async () => {
		const marker = "SECRET-MARKER-c0nf1g";
		await writeFile(
			join(t.dataDir, "pi.json"),
			JSON.stringify({ kinds: { "acme.unregistered": { value: { apiKey: marker }, lock: true } } }),
		);
		const read = (await script("return await tools.pi__control__plugins__config({ check: true });")) as {
			files: {
				name: string;
				layers: { layer: string; leaves: { at: string; value?: unknown; present?: true }[] }[];
			}[];
			checked: boolean;
		};
		assert.equal(read.checked, true, "every file settled and every owner reported");
		const pi = read.files.find(({ name }) => name === "pi.json")?.layers.find(({ layer }) => layer === "pi");
		assert.deepEqual(pi?.leaves, [
			{ at: "/kinds/acme.unregistered/value", present: true },
			{ at: "/kinds/acme.unregistered/lock", value: true },
		]);
		const text = h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!.text;
		assert.doesNotMatch(
			`${text}${JSON.stringify(read)}`,
			new RegExp(marker),
			"no credential in the answer or its text",
		);
	});

	it("reads this Pi's mcp.json through its display: each server's name present, the keeper's records value-free", async () => {
		const marker = "SECRET-MARKER-mcp";
		await writeFile(
			join(t.dataDir, "mcp.json"),
			JSON.stringify({
				mcpServers: {
					web: { url: `https://mcp.example/mcp?key=${marker}` },
					headers: { url: "https://h.example/mcp", headers: { Authorization: `Bearer ${marker}` } },
				},
			}),
		);
		const read = (await script("return await tools.pi__control__plugins__config({ check: true });")) as {
			files: {
				name: string;
				layers: { layer: string; leaves: { at: string; value?: unknown; present?: true }[] }[];
				entries: { at: string; status: string; text: string }[];
			}[];
		};
		const mcp = read.files.find(({ name }) => name === "mcp.json");
		assert.deepEqual(mcp?.layers.find(({ layer }) => layer === "pi")?.leaves, [
			{ at: "/mcpServers/web", present: true },
			{ at: "/mcpServers/headers", present: true },
		]);
		assert.deepEqual(mcp?.entries.map(({ at, status }) => [at, status]).sort(), [
			["/mcpServers/headers", "not-applied"],
			["/mcpServers/web", "applied"],
		]);
		const text = h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!.text;
		assert.doesNotMatch(`${text}${JSON.stringify(read)}`, new RegExp(marker), "no value in the answer or its text");
	});

	it("refuses a restart where no supervisor runs the server, saying why", async () => {
		const said = (await script(`
			return { restart: await tools.pi__control__plugins__restart({}).then(() => "restarted", (e) => e.message) };
		`)) as { restart: string };
		assert.match(said.restart, /without a supervisor/, "an unsupervised restart refused, saying why");
	});
});

describe("the agents' list and switch", () => {
	it("lists a plugin with its switch and state, turns it off and on again", async () => {
		await plugin("polls", "acme.polls");
		await t.apply(context);
		const listed = (await script(`
			const { plugins } = await tools.pi__control__plugins__list({});
			return { polls: plugins.find(({ name }) => name === "acme.polls") };
		`)) as { polls?: { switch: unknown; state: string; origin: string } };
		assert.deepEqual(listed.polls && { switch: listed.polls.switch, state: listed.polls.state }, {
			switch: { kind: "free", on: true, from: "default" },
			state: "loaded",
		});
		const off = (await script(`
			return await tools.pi__control__plugins__switch({ plugins: ["acme.polls"], on: false });
		`)) as { kind: string; switched: unknown };
		assert.deepEqual(
			{ kind: off.kind, switched: off.switched },
			{
				kind: "delivered",
				switched: [{ plugin: "acme.polls", on: false }],
			},
		);
		assert.equal((await lastCall("pi__control__plugins__switch"))?.status, "ok", "a delivered switch is no error");
		assert.equal(await runs("polls"), false, "its code left the server");
		const on = (await script(`
			return await tools.pi__control__plugins__switch({ plugins: ["acme.polls"], on: true });
		`)) as { kind: string };
		assert.equal(on.kind, "delivered");
		assert.equal(await runs("polls"), true, "its code runs again");
	});

	it("answers a refused switch as an error result, its refusal the value", async () => {
		// Folders no built-in has: the same folder name in two roots is one Chord name, which the built-in's holds.
		await plugin("acme-files", "acme.files");
		await plugin("acme-notes", "acme.notes", ["acme.files"]);
		await t.apply(context);
		const refused = (await script(`
			return await tools.pi__control__plugins__switch({ plugins: ["acme.files"], on: false });
		`)) as { kind: string; refusals: unknown };
		assert.deepEqual(refused, { kind: "refused", refusals: [{ kind: "also", off: ["acme.notes"], on: [] }] });
		assert.equal(
			(await lastCall("pi__control__plugins__switch"))?.status,
			"error",
			"a refused switch is an error result",
		);
		assert.equal(await runs("acme-files"), true, "nothing written for a refused switch");
	});
});

describe("an agent turning off the harness it runs on", () => {
	it("ends its call interrupted, never run again and claiming nothing; the owner's plugin-list says off", async () => {
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const by = await machineOwner(t, context);
		const pi = (await thingsStore(t.host, context)).pi;
		const code =
			'return await tools.pi__control__plugins__switch({ plugins: ["pi.harness"], on: false, others: "leave" });';
		const script = [callAnswer("codemode", { code }), "Back."];
		const provider = await testModelProvider(t, { workspace: pi, by, script, name: "Own path" }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		// A session of its own: its worker a process of the server's runner, running the harness's worker facet.
		const session = await t.host.root(async (ctx) => {
			const made = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{ workspace: pi, name: "Own path", input: { model }, by: { kind: "person", person: by.person } },
				ctx,
			);
			return sessionOf(made.workspace);
		}, context);
		await warmWorkers(runtime.cacheDir);
		const harness = async () =>
			(await ownersList()).plugins.find(({ name }) => name === "pi.harness")?.state ?? "not listed";
		try {
			await onMain(session, async (feed, ctx) => {
				const request = { parts: ["Turn the harness off."], whenBusy: "steer" as const, requestId: uuidv7() };
				await withTicks(feed, "send")!.submit(request, ctx);
			});
			assert.equal(await eventually(harness, (state) => state === "off"), "off", "the owner's list says off");
		} finally {
			await runtime.plugins.change({ kind: "switch", request: { plugins: ["pi.harness"], on: true } }, context);
		}
		// The run goes on on the next worker: the call's result, then the model's next answer.
		const entries = await onMain(session, async (feed, ctx) => {
			// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
			const of = (view: unknown) => ((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[];
			const back = (all: readonly EntryRecord[]) => all.some((entry) => textOf(entry) === "Back.");
			return of(await until(withTicks(feed, "read")!.view, (view) => back(of(view)), within("the run's end", ctx)));
		});
		const result = entries.map(({ model }) => model?.[0]).find((message) => message?.role === "toolResult");
		assert.ok(result?.role === "toolResult" && result.isError, "the call ended as an error result");
		// Code mode's result lists its script's calls in its details (the transcript's cards read them alike).
		const calls = (result.details as { calls?: { name: string; status: string; error?: string }[] }).calls ?? [];
		assert.deepEqual(
			calls.map(({ name, status, error }) => [name, status, /was interrupted/.test(error ?? "")]),
			[["pi__control__plugins__switch", "error", true]],
			"one call, interrupted: never run again",
		);
		assert.doesNotMatch(JSON.stringify(result.content), /pi\.harness {2}off|delivered/, "it claims nothing");
		assert.equal(await harness(), "loaded", "on again after the run: the switch never run again");
	});
});

/** The owner's `pi-roam plugin list`: the server's `plugin-list` command's answer. */
async function ownersList(): Promise<PluginListAnswer> {
	const list = (await t.host.registry(ServerCommands, context)).value.get("plugin-list")!;
	// The control plugin's answer to its own command.
	return (await list.run(context, {})) as PluginListAnswer;
}

/** An entry's assistant text: its message's text parts, joined. */
function textOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** Runs `fn` with session `session`'s main conversation, as the machine's owner over a link signed in as them. */
async function onMain<T>(
	session: SessionId,
	fn: (feed: Awaited<ReturnType<typeof mainOf>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await t.client(await machineOwner(t, context), context);
	return client.root(async (ctx) => fn(await mainOf(session, ctx), ctx), context);
}

/** Session `session`'s main conversation, held in `ctx`, once its agent thing names it. */
async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}
