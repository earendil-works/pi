// The servers of `mcp.json` files per location (`file-servers.ts`, `file-server.ts`), over This device's real
// environments in a temporary folder (a home of its own there) and real programs (the fake MCP server, started on Node
// as the environments plugin starts them without a daemon, `node-process.ts`), with a stand-in for the open harness
// (where each conversation works, and the environment at a location, none once Work is withdrawn). Each start of the
// fake server leaves a file named by its process id, so a case counts the programs alive. Lifecycle: the machine file's
// server starts at a location and answers a call, in the location's folder or its `cwd`, with the file's variables and
// the machine's inherited one; readiness waits for a server slow to start at most a second, its tools coming once
// it lists them; an edit of its entry restarts it (one program alive after), an edit of another entry
// leaves it running; the file removed, or its entry disabled, stops it; the project's file runs only with its switch
// on (shown as there but unread while it is off), and can turn a machine's server off; the location left stops its
// servers, a location again starts them anew,
// never twice at once; a program that ends is started again after a pause, its failure shown meanwhile; a program that
// fails at its start shows its error output, a call to it refused with that output, and is tried again; the machine's
// programs lost (their end rejects, as a lost daemon connection does) start again; Work withdrawn stops every server,
// Work back starts them; no MCP files thing held stops them; a program that ignores its input's end and SIGTERM is
// killed at the stop; the close leaves no program, no watcher and no listener. What a place shows: an entry the file
// refused, with its reason; a file that isn't JSON.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { type ExecutionEnv, NodeExecutionEnv } from "@earendil-works/p4/v1/worker";
import type { MachineProcessStarter } from "@earendil-works/p4/v1/worker/environments";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import { eventually } from "../../../test/until.ts";
import { NodeProcesses } from "../../environments/node-process.ts";
import type { FileServerRun } from "../file-server.ts";
import { FileServers, type PlaceState } from "../file-servers.ts";

/** The fake server as a program. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));

const MACHINE = ids.thing("this-device", MachineV1);
const SUB = "7" as ConversationKey;

/** The case's folder, with the home and the working folders in it. */
let folder: string;
let home: string | undefined;
/** Where each start of the fake server leaves a file named by its process id. */
let pids: string;
let work: Location;
/** Where each conversation works now. */
let locations: Record<ConversationKey, Location>;
/** Whether the machine gives no environment now (Work withdrawn). */
let withdrawn: boolean;
/** The programs started, as the environments plugin starts them without a daemon; replaced after a loss. */
let programs: NodeProcesses;
/** Watchers running now. */
let watching: number;
let files: FileServers;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "p4-mcp-files-")));
	home = process.env.HOME;
	// The environment resolves `~` with Node's `homedir()`, which reads `HOME`.
	process.env.HOME = join(folder, "home");
	pids = join(folder, "pids");
	await mkdir(pids);
	await mkdir(join(folder, "home/.pi/p4"), { recursive: true });
	work = await workIn("work");
	locations = { [ROOT_CONVERSATION]: work };
	withdrawn = false;
	programs = new NodeProcesses();
	watching = 0;
	files = new FileServers();
	files.attach({
		location: async (key: ConversationKey) => locations[key],
		env: async (location: Location) =>
			withdrawn ? undefined : counted(new NodeExecutionEnv({ cwd: location.folder })),
	} as unknown as OpenHarness);
	const starter: MachineProcessStarter = { start: (env, options) => programs.start(env.cwd, options) };
	files.attachStarter(() => starter);
	files.want({ machineFile: true, projectFile: false });
});

afterEach(async () => {
	await files.close();
	programs.close();
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	await rm(folder, { recursive: true, force: true });
});

/** A working folder `name` below the case's folder; its location. */
async function workIn(name: string): Promise<Location> {
	await mkdir(join(folder, name), { recursive: true });
	return { machine: MACHINE, folder: ids.folder(join(folder, name)) };
}

/** `env` with its running watchers counted. */
function counted(env: ExecutionEnv): ExecutionEnv {
	const watch = env.watch.bind(env);
	return Object.assign(env, {
		watch: async (...args: Parameters<ExecutionEnv["watch"]>) => {
			const started = await watch(...args);
			if (!started.ok) return started;
			watching++;
			const stop = started.value.stop.bind(started.value);
			let stopped = false;
			return {
				ok: true,
				value: Object.assign(started.value, {
					stop: async (ctx: Context) => {
						if (!stopped) watching--;
						stopped = true;
						await stop(ctx);
					},
				}),
			};
		},
	});
}

/** The fake server's entry: run by `node` with `more` arguments, leaving its process id's file. */
function fake(more: readonly string[] = [], extra: object = {}): object {
	return { command: process.execPath, args: [PROGRAM, "--pids", pids, ...more], ...extra };
}

/** Writes the machine's file with `servers`. */
async function machineFile(servers: Record<string, object>): Promise<void> {
	await writeFile(join(folder, "home/.pi/p4/mcp.json"), JSON.stringify({ mcpServers: servers }));
}

/** Writes the project's file at `location` with `servers`. */
async function projectFile(location: Location, servers: Record<string, object>): Promise<void> {
	await mkdir(join(location.folder, ".pi"), { recursive: true });
	await writeFile(join(location.folder, ".pi/mcp.json"), JSON.stringify({ mcpServers: servers }));
}

/** The process ids of the fake servers started so far. */
async function started(): Promise<number[]> {
	return (await readdir(pids)).map(Number);
}

/** The process ids of the fake servers still running. */
async function alive(): Promise<number[]> {
	return (await started()).filter((pid) => {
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

/** The server named `name` at `location`, once it is connected. */
function connected(name: string, location: Location = work): Promise<FileServerRun> {
	return eventually(
		() => files.runsAt(location).find((run) => run.server.name === name),
		(run) => run?.status.kind === "connected",
	) as Promise<FileServerRun>;
}

/** The text of `called`, a `CallToolResult`. */
function textOf(called: unknown): string {
	return (called as { content: { text: string }[] }).content.map(({ text }) => text).join("");
}

/** What the place at `location` shows, once `done` says so. */
function placeState(location: Location, done: (state: PlaceState) => boolean): Promise<PlaceState> {
	return eventually(
		() => files.places().find((place) => place.location.folder === location.folder)!.state,
		(state) => state !== undefined && done(state),
	);
}

describe("a server of the machine's mcp.json", () => {
	it("starts at the location, answers a call, and lists its tools", async () => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		await files.ready(context);
		const run = await connected("fake");
		assert.deepEqual(
			run.listing?.tools.map(({ name }) => name),
			["echo"],
		);
		assert.equal(textOf(await run.call("echo", { text: "hi" }, context)), "hi");
		assert.equal((await running(1)).length, 1);
	});

	it("is ready while a server slow to start still connects, which lists its tools once it answers", async () => {
		const hold = join(folder, "hold");
		await machineFile({ slow: fake(["--hold", hold]) });
		files.sync(locations);
		await files.ready(context);
		const [run] = files.runsAt(work);
		assert.equal(run?.status.kind, "connecting");
		assert.equal(run.listing, undefined);
		await writeFile(hold, "");
		const slow = await connected("slow");
		assert.deepEqual(
			slow.listing?.tools.map(({ name }) => name),
			["echo"],
		);
	});

	it("runs in the location's folder, or its cwd; with the file's variables and the machine's own", async () => {
		await mkdir(join(work.folder, "sub"));
		process.env.P4_MCP_INHERITED = "from the machine";
		try {
			await machineFile({
				here: fake(),
				below: fake([], { cwd: "sub", env: { GIVEN: "from the file", P4_MCP_INHERITED: `\${P4_MCP_INHERITED}` } }),
			});
			files.sync(locations);
			const here = await connected("here");
			const below = await connected("below");
			assert.equal(textOf(await here.call("where", {}, context)), work.folder);
			assert.equal(textOf(await below.call("where", {}, context)), join(work.folder, "sub"));
			assert.equal(textOf(await below.call("variable", { text: "GIVEN" }, context)), "from the file");
			assert.equal(textOf(await below.call("variable", { text: "P4_MCP_INHERITED" }, context)), "from the machine");
		} finally {
			delete process.env.P4_MCP_INHERITED;
		}
	});

	it("restarts when its entry changes, and keeps running when another one does", async () => {
		await machineFile({ fake: fake(), other: fake() });
		files.sync(locations);
		await connected("fake");
		const other = await connected("other");
		const [first, second] = await running(2);
		await machineFile({ fake: fake(["--changed"]), other: fake() });
		const after = await eventually(
			alive,
			(now) => now.length === 2 && !(now.includes(first!) && now.includes(second!)),
		);
		assert.equal(
			files.runsAt(work).find((run) => run.server.name === "other"),
			other,
			"the other run kept",
		);
		assert.equal(after.length, 2, "one program per server");
	});

	it("stops when the file is removed, or its entry disabled", async () => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		await connected("fake");
		await machineFile({ fake: fake([], { enabled: false }) });
		await running(0);
		assert.deepEqual(files.runsAt(work), []);
		await machineFile({ fake: fake() });
		await connected("fake");
		await rm(join(folder, "home/.pi/p4/mcp.json"));
		await running(0);
		assert.deepEqual(files.runsAt(work), []);
	});

	it("shows an entry the file refused, with its reason, and a file that isn't JSON", async () => {
		await machineFile({ fake: fake(), web: { url: "https://example.com/mcp" } });
		files.sync(locations);
		await connected("fake");
		const state = await placeState(work, (now) => now.kind === "read");
		assert.equal(state.kind, "read");
		const [read] = state.kind === "read" ? state.files : [];
		assert.equal(read?.source, "machine");
		assert.deepEqual(
			read?.problems.map(({ server }) => server),
			["web"],
		);
		assert.match(read?.problems[0]?.reason ?? "", /aren't loaded from mcp.json yet; add https:\/\/example.com\/mcp/);
		await writeFile(join(folder, "home/.pi/p4/mcp.json"), "{ not json");
		const broken = await placeState(
			work,
			(now) => now.kind === "read" && now.files[0]?.problems[0]?.reason.startsWith("not JSON") === true,
		);
		assert.equal(broken.kind, "read");
		await running(0);
	});
});

describe("the project's mcp.json", () => {
	it("runs its servers only with its switch on, and can turn a machine's server off", async () => {
		await machineFile({ fake: fake() });
		await projectFile(work, { local: fake(), fake: { enabled: false } });
		files.sync(locations);
		await connected("fake");
		await files.ready(context);
		assert.deepEqual(
			files.runsAt(work).map((run) => run.server.name),
			["fake"],
			"the project's file is off by default",
		);
		const off = await placeState(work, (now) => now.kind === "read");
		assert.deepEqual(
			off.kind === "read" ? off.files.map(({ source, off }) => [source, off]) : [],
			[
				["machine", false],
				["project", true],
			],
			"the project's file shown there, unread",
		);
		files.want({ machineFile: true, projectFile: true });
		await connected("local");
		await running(1);
		assert.deepEqual(
			files.runsAt(work).map((run) => run.server.name),
			["local"],
		);
	});
});

describe("a place's servers", () => {
	it("stop when the location is left, and start anew when it is back, never twice at once", async () => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		await connected("fake");
		const [first] = await running(1);
		files.sync({});
		await running(0);
		files.sync(locations);
		await connected("fake");
		const [second] = await running(1);
		assert.notEqual(second, first);
	});

	it("run once per location: a subagent's own folder adds its servers, its leaving stops them", async () => {
		await machineFile({ fake: fake() });
		const other = await workIn("other");
		files.sync({ ...locations, [SUB]: other });
		await connected("fake");
		await connected("fake", other);
		await running(2);
		files.sync(locations);
		await running(1);
		assert.deepEqual(files.runsAt(other), []);
	});

	it("start a program that ended again after a pause, its failure shown meanwhile", async () => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		const run = await connected("fake");
		const [first] = await running(1);
		await run.call("quit", {}, context);
		const failed = await eventually(
			() => run.status,
			(status) => status.kind !== "connected",
		);
		assert.notEqual(failed.kind, "connected");
		await eventually(
			() => run.status,
			(status) => status.kind === "connected",
		);
		const [second] = await running(1);
		assert.notEqual(second, first, "a new program");
	});

	it("show a program's error output when it fails at its start, and try it again", async () => {
		await machineFile({ fake: fake(["--fail"]) });
		files.sync(locations);
		const run = await eventually(
			() => files.runsAt(work)[0],
			(found) => found?.status.kind === "failed",
		);
		assert.equal(run?.status.kind, "failed");
		assert.match(run?.status.kind === "failed" ? run.status.problem.details : "", /fake: no configuration/);
		await assert.rejects(run!.call("echo", {}, context), /not connected: [\s\S]*fake: no configuration/);
		await eventually(started, (all) => all.length >= 2);
		await running(0);
	});

	it("start again when the machine's programs were lost (their end rejects)", async () => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		const run = await connected("fake");
		const [first] = await running(1);
		const lost = programs;
		programs = new NodeProcesses();
		lost.close();
		await eventually(
			() => run.status,
			(status) => status.kind !== "connected",
		);
		await eventually(
			() => run.status,
			(status) => status.kind === "connected",
		);
		const [second] = await running(1);
		assert.notEqual(second, first);
	});

	it("stop when the machine no longer lets the agents work there, and start when it does again", async () => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		await connected("fake");
		withdrawn = true;
		files.refresh();
		await placeState(work, (state) => state.kind === "noMachine");
		await running(0);
		assert.equal(watching, 0, "the place's watcher stopped");
		withdrawn = false;
		files.refresh();
		await connected("fake");
		await running(1);
	});

	it("stop when no MCP files thing is held", async () => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		await connected("fake");
		files.want(undefined);
		await placeState(work, (state) => state.kind === "off");
		await running(0);
		files.want({ machineFile: true, projectFile: false });
		await connected("fake");
	});

	it("kill a program that ignores its input's end and SIGTERM at the stop", async () => {
		await machineFile({ slow: fake(["--stuck"]) });
		files.sync(locations);
		await eventually(started, (all) => all.length >= 1);
		files.sync({});
		await running(0);
	});

	it("leave no program, no watcher and no listener after the close", async () => {
		await machineFile({ fake: fake(), other: fake() });
		const stop = files.onTools(() => {});
		files.sync(locations);
		await connected("fake");
		await connected("other");
		stop();
		await files.close();
		assert.deepEqual(await alive(), []);
		assert.equal(watching, 0);
		assert.equal(files.listening, 0);
		assert.deepEqual(files.runs(), []);
	});
});
