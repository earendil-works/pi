// The servers of `mcp.json` files in a real session (`testHarness`, the environments plugin's worker facet giving This
// device's environment and starting its programs; with `P4_LOCAL_PI_ENV=1` through pi-env's daemon, the path remote
// machines take), the session working in a folder of the case's own, the home in a folder of its own: the machine's
// file's server gives its tools in code mode (`mcp__<server>__<tool>`), which a script calls; a server thing of the
// same name keeps the plain name and the file's server gets a short hash; Pi's MCP files thing with the project's
// switch on runs the project's file's servers; This device hidden in the session (no Work there) stops the program and
// a call is refused; a worker's restart ends the old worker's program before the next worker starts its own, one
// program after; the harness's close leaves none. A server whose tools are still coming is listed as connecting; a
// script calls its tool already, the call waiting until the tool is listed, or failing once the first attempt failed.
// Each start of the fake server leaves a file named by its process id, so a case counts the programs alive. A server by
// URL gives its tools the same way, its requests from the location's machine; it doesn't run where an MCP server thing
// on the session's path has its key, the agents holding that thing or not, and runs again once that thing's alias gives
// another key; one asking for a sign-in waits for one, made through Pi's MCP files thing, then sends its token,
// refreshed on the server after a 401.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import { makeThing, OneThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { McpServerKind } from "../contract.ts";
import { McpFileStatus, type PlaceStatus } from "../file-status.ts";
import { type McpFilesId, McpFilesKind } from "../files-kind.ts";
import { McpFilesStore } from "../files-store.ts";
import { httpMcp } from "./http-server.ts";
import { browse, oauthMcp } from "./oauth-server.ts";

/** The mcp plugin's folder and the environments plugin's: their worker facets are the session's. */
const MCP = fileURLToPath(new URL("../", import.meta.url));
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));

/** The fake server as a program. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));

let folder: string;
let home: string | undefined;
let pids: string;
let location: Location;
let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "p4-mcp-session-")));
	home = process.env.HOME;
	// This device resolves `~` with the home of the process (Node's `homedir()`, a daemon started from it).
	process.env.HOME = join(folder, "home");
	await mkdir(join(folder, "home/.config/pi"), { recursive: true });
	pids = join(folder, "pids");
	await mkdir(pids);
	await mkdir(join(folder, "work"));
	await machineFile({ fake: fake() });
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const one = await t.host.get(OneThing, { kind: ThisDevice.name }, context);
	// `OneThing` answers any kind's id: this one is This device's.
	const machine = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), ThisDevice);
	location = { machine, folder: ids.folder(join(folder, "work")) };
	h = await testHarness(t, { plugins: [MCP, ENVIRONMENTS], location }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			if (home === undefined) delete process.env.HOME;
			else process.env.HOME = home;
			await rm(folder, { recursive: true, force: true });
		}
	}
});

/** The fake server's entry: run by `node` with `more` arguments, leaving its process id's file. */
function fake(more: readonly string[] = []): object {
	return { command: process.execPath, args: [PROGRAM, "--pids", pids, ...more] };
}

/** Writes the machine's file with `servers`. */
async function machineFile(servers: Record<string, object>): Promise<void> {
	await writeFile(join(folder, "home/.config/pi/mcp.json"), JSON.stringify({ mcpServers: servers }));
}

/** The process ids of the fake servers still running. */
async function alive(): Promise<number[]> {
	return (await readdir(pids)).map(Number).filter((pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	});
}

/** Waits until `count` fake servers run, and answers their ids. */
function running(count: number): Promise<number[]> {
	return eventually(alive, (now) => now.length === count);
}

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's text. */
async function script(code: string): Promise<unknown> {
	assert.equal((await ask(code)).status, "done");
	return scriptAnswer();
}

/** Sends an input whose turn runs `code` as a script: the run's settled record. */
function ask(code: string) {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	return h.ask("go", context);
}

/** The last script's value parsed, or its error's text. */
function scriptAnswer(): unknown {
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** The line of `namespace` in the `codemode` section once it is listed as connecting: its tools are still coming. */
function connecting(namespace: string): Promise<unknown> {
	return eventually(
		async () => {
			await script(`return {};`);
			return h.sections().get("codemode");
		},
		(text) =>
			text?.includes(
				`- ${namespace} (connecting: its tools are not listed yet; a call to one by name waits for it)`,
			) === true,
	);
}

/** Waits until a script's call sleeps, waiting for its tool. */
async function parked(): Promise<void> {
	const harness = await h.harness(context);
	await eventually(
		() => harness.durable.inspect(context),
		({ tasks }) => tasks.some((task) => task.record.kind === "pi.tool" && task.state.kind === "sleeping"),
	);
}

/** Lets a server held by `--hold` go on, with `text` (`fail`: it fails), written whole at once. */
async function release(hold: string, text: string): Promise<void> {
	await writeFile(`${hold}.tmp`, text);
	await rename(`${hold}.tmp`, hold);
}

/** Whether a script's answer is no error. */
function answered(value: unknown): boolean {
	return !(typeof value === "object" && value !== null && "error" in value);
}

/** The echo of the file's server through a script, once it is there. */
function echo(tool = "mcp__fake__echo"): Promise<unknown> {
	return eventually(() => script(`return { result: await tools.${tool}({ text: "hi" }) };`), answered);
}

describe("an mcp.json server in a session", () => {
	it("gives its tools in code mode, which a script calls", async () => {
		assert.deepEqual(await echo(), { result: { content: [{ type: "text", text: "hi" }] } });
		await running(1);
	});

	it("gets a short hash where a server thing has its name", async () => {
		const http = await httpMcp();
		try {
			await t.host.root(async (ctx) => {
				const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
				const input = { transport: { kind: "http" as const, url: http.url } };
				await makeThing(
					await ctx.get(Things, {}),
					McpServerKind,
					{ workspace: h.workspace, name: "fake", input, by },
					ctx,
				);
			}, context);
			const names = (await eventually(
				() => script(`return { names: Object.keys(tools).filter((name) => name.endsWith("__echo")).sort() };`),
				(value) => ((value as { names?: string[] }).names ?? []).length === 2,
			)) as { names: string[] };
			assert.ok(names.names.includes("mcp__fake__echo"), "the thing keeps the plain name");
			const hashed = names.names.find((name) => name !== "mcp__fake__echo") ?? "";
			assert.match(hashed, /^mcp__fake_[0-9a-f]{6}__echo$/);
			assert.deepEqual(await echo(hashed), { result: { content: [{ type: "text", text: "hi" }] } });
		} finally {
			await http.close();
		}
	});

	it("runs the project's file's servers with Pi's MCP files' project switch on", async () => {
		await mkdir(join(location.folder, ".pi"));
		await writeFile(join(location.folder, ".pi/mcp.json"), JSON.stringify({ mcpServers: { local: fake() } }));
		await echo();
		const one = await t.host.get(OneThing, { kind: McpFilesKind.name }, context);
		// The seeded thing of the MCP files kind.
		const thing = (await until(one.thing, (id) => id !== "", within("Pi's MCP files", context))) as McpFilesId;
		const store = await t.host.get(McpFilesStore, {}, context);
		await store.set({ thing, switches: { projectFile: true } }, context);
		await echo("mcp__local__echo");
		await running(2);
	});

	it("stops where the agents hold no Work, and refuses a call there", async () => {
		await echo();
		await running(1);
		const store = await thingsStore(t.host, context);
		await store.setSwitch(
			{ workspace: h.workspace, item: { kind: "thing", thing: location.machine }, shown: false },
			context,
		);
		await running(0);
		const refused = await eventually(
			() => script(`return { result: await tools.mcp__fake__echo({ text: "hi" }) };`),
			(value) => !answered(value),
		);
		assert.ok(!answered(refused));
	});

	it("runs one program after a worker's restart, a new one: the old one gone before", async () => {
		await echo();
		const [first] = await running(1);
		await h.restart(context);
		assert.deepEqual(await alive(), [], "the old worker's program ended with it");
		await echo();
		const [second] = await running(1);
		assert.notEqual(second, first);
	});

	it("lists a server whose tools are still coming as connecting, and a call to one waits for it", async () => {
		const hold = join(folder, "hold");
		await machineFile({ fake: fake(), slow: fake(["--hold", hold]) });
		await connecting("mcp__slow");
		const asked = ask(`return { result: await tools.mcp__slow__echo({ text: "late" }) };`);
		await parked();
		await release(hold, "");
		assert.equal((await asked).status, "done");
		assert.deepEqual(scriptAnswer(), { result: { content: [{ type: "text", text: "late" }] } });
	});

	it("fails a waiting call once the server's first attempt failed", async () => {
		const hold = join(folder, "hold");
		await machineFile({ fake: fake(), slow: fake(["--hold", hold]) });
		await connecting("mcp__slow");
		const asked = ask(`return { result: await tools.mcp__slow__echo({ text: "late" }) };`);
		await parked();
		await release(hold, "fail");
		assert.equal((await asked).status, "done");
		assert.match(String((scriptAnswer() as { error?: string }).error), /Tool mcp__slow__echo is not available/);
	});

	it("leaves no program after the harness's close", async () => {
		await echo();
		await running(1);
		await h.close(context);
		await running(0);
	});
});

describe("an mcp.json server by URL in a session", () => {
	it("gives its tools in code mode, its requests sent from the location's machine", async () => {
		const http = await httpMcp();
		try {
			await machineFile({ web: { url: http.url } });
			assert.deepEqual(await echo("mcp__web__echo"), { result: { content: [{ type: "text", text: "hi" }] } });
			assert.ok(http.connects() >= 1);
		} finally {
			await http.close();
		}
	});

	it("doesn't run where an MCP server thing on the session's path has its key, whether its agents hold it or not", async () => {
		const http = await httpMcp();
		try {
			await machineFile({ fake: fake(), web: { url: http.url } });
			await echo("mcp__web__echo");
			const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
			const server = await t.host.root(async (ctx) => {
				const input = { transport: { kind: "http" as const, url: http.url } };
				const things = await ctx.get(Things, {});
				return (await makeThing(things, McpServerKind, { workspace: h.workspace, name: "web", input, by }, ctx))
					.thing;
			}, context);
			const webTools = () =>
				script(`return { names: Object.keys(tools).filter((name) => name.startsWith("mcp__web")).sort() };`);
			const names = (value: unknown) => (value as { names?: string[] }).names ?? [];
			// Held: the thing's tools alone, under the plain name; the file's entry gives no hashed one.
			await eventually(
				webTools,
				(value) => names(value).length > 0 && names(value).every((name) => !/_[0-9a-f]{6}__/.test(name)),
			);
			await placeShows((state) => state.kind === "read" && state.replaced.some(({ name }) => name === "web"));
			// Not held (no role for the agents on it): the file's entry still doesn't run.
			const store = await thingsStore(t.host, context);
			await store.setRole(
				{
					workspace: h.workspace,
					thing: server,
					party: { kind: "agent", session: h.session },
					role: "none",
					source: by,
					by,
				},
				context,
			);
			assert.deepEqual(names(await eventually(webTools, (value) => names(value).length === 0)), []);
			assert.deepEqual(await echo("mcp__fake__echo"), { result: { content: [{ type: "text", text: "hi" }] } });
		} finally {
			await http.close();
		}
	});

	it("runs again once the Settings server's alias no longer matches its name", async () => {
		const http = await httpMcp();
		try {
			await machineFile({ web: { url: http.url } });
			const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
			const server = await t.host.root(async (ctx) => {
				const input = { transport: { kind: "http" as const, url: http.url } };
				const things = await ctx.get(Things, {});
				return (await makeThing(things, McpServerKind, { workspace: h.workspace, name: "web", input, by }, ctx))
					.thing;
			}, context);
			await placeShows((state) => state.kind === "read" && state.replaced.some(({ name }) => name === "web"));
			await t.host.root(async (ctx) => {
				const thing = await ctx.get(McpServerKind.contract, { workspace: h.workspace, thing: server });
				await withTicks(thing, "edit")!.setAlias({ alias: "other" }, ctx);
			}, context);
			await placeShows((state) => state.kind === "read" && state.replaced.length === 0);
			const names = (await eventually(
				() => script(`return { names: Object.keys(tools).filter((name) => name.endsWith("__echo")).sort() };`),
				(value) => ((value as { names?: string[] }).names ?? []).includes("mcp__web__echo"),
			)) as { names: string[] };
			assert.ok(names.names.includes("mcp__other__echo"), "the thing's under its alias");
		} finally {
			await http.close();
		}
	});

	it("waits for a sign-in, then sends the sign-in's token, refreshed on the server after a 401", async () => {
		const oauth = await oauthMcp();
		try {
			await machineFile({ secure: { url: oauth.url } });
			await placeShows((state) => state.kind === "read");
			await eventually(fileStatus, (status) => status?.places[0]?.servers[0]?.status.kind === "signIn");
			await signIn("secure", oauth.url);
			assert.deepEqual(await echo("mcp__secure__echo"), { result: { content: [{ type: "text", text: "hi" }] } });
			assert.equal(oauth.refreshes(), 0);
			oauth.expire();
			assert.deepEqual(await echo("mcp__secure__echo"), { result: { content: [{ type: "text", text: "hi" }] } });
			assert.equal(oauth.refreshes(), 1, "refreshed once, on the server");
		} finally {
			await oauth.close();
		}
	});
});

/** The session's file servers as its worker reports them now (`null`: no report). */
async function fileStatus() {
	const board = await t.host.get(McpFileStatus, { session: h.session }, context);
	try {
		const status = board.status.value;
		return status?.kind === "known" ? status : null;
	} finally {
		board.release();
	}
}

/** Waits until the session's one place shows what `done` asks. */
function placeShows(done: (state: PlaceStatus["state"]) => boolean): Promise<unknown> {
	return eventually(fileStatus, (status) => {
		const state = status?.places[0]?.state;
		return state !== undefined && done(state);
	});
}

/**
 * The machine's owner signs in for the file's server `alias` at `url` from This device, through Pi's MCP files thing
 * as it comes down to the session, the browser returning to Pi's loopback address; the sign-in kept.
 */
async function signIn(alias: string, url: string): Promise<void> {
	const owner = await machineOwner(t, context);
	const one = await t.host.get(OneThing, { kind: McpFilesKind.name }, context);
	// The seeded thing of the MCP files kind.
	const files = (await until(one.thing, (id) => id !== "", within("Pi's MCP files", context))) as McpFilesId;
	one.release();
	const sign = await t.host.get(CredentialSignIns, { person: owner.person }, context);
	try {
		const thing = { workspace: h.workspace, thing: files };
		await t.host.root(
			async (ctx) => {
				const edit = withTicks(await ctx.get(McpFilesKind.contract, thing), "edit")!;
				await edit.startSignIn({ method: "oauth", alias, url, machine: location.machine }, ctx);
			},
			context,
			{ principal: owner },
		);
		const asking = await until(
			sign.attempt,
			(attempt) => attempt?.status === "working" && attempt.prompt !== null,
			within("the address to open", context),
		);
		const opened = asking?.notices.find((notice) => notice.type === "auth_url");
		assert.ok(opened?.type === "auth_url");
		await fetch(await browse(opened.url));
		const done = await until(sign.attempt, (attempt) => attempt?.status === "done", within("the sign-in", context));
		await t.host.root(
			async (ctx) => {
				const edit = withTicks(await ctx.get(McpFilesKind.contract, thing), "edit")!;
				await edit.signIn({ attempt: done!.attempt }, ctx);
			},
			context,
			{ principal: owner },
		);
	} finally {
		sign.release();
	}
}
