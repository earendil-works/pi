// The servers of `mcp.json` files per location (`file-servers.ts`, `file-server.ts`), over This device's real
// environments in a temporary folder (a home of its own there) and real programs (the fake MCP server, started as the
// environments plugin starts them on This device: `test/this-device.ts`), with a stand-in for the open harness (where
// each conversation works, and the environment at a location, none once Work is withdrawn). Each start of the fake
// server leaves a file named by its process id, so a case counts the programs alive. Lifecycle: the machine file's
// server starts at a location and answers a call, in the location's folder or its `cwd`, with the file's variables and
// the machine's inherited one; readiness waits for a server slow to start at most a second, its tools coming once it
// lists them; an edit of its entry restarts it (one program alive after), an edit of another entry leaves it running;
// the watcher keeps working without keeping its environment; the file removed, or its entry disabled, stops the server;
// the project's file runs only with its switch on (shown as there
// but unread while it is off), and can turn a machine's server off; the location left stops its servers, a location
// again starts them anew, never twice at once; a program that ends is started again after a pause, its failure shown
// meanwhile; a program that fails at its start shows its error output, a call to it refused with that output, and is
// tried again; the machine's programs lost (their end rejects, as a lost daemon connection does) start again; Work
// withdrawn stops every server, Work back starts them; no MCP files thing held stops them; a program that ignores its
// input's end and SIGTERM is killed at the stop; the close leaves no program, no watcher and no listener. What a place
// shows: an entry the file refused, with its reason; a file that isn't JSON. A server by URL speaks through the machine
// part's fetch at the location's environment, also pi-env http's on a daemon connection, as a remote machine's; it
// doesn't run while a Settings server has its key; one answering 401 asks for a sign-in and starts over once one is
// kept for its key; none starts before the Settings servers' keys are known, and a key given twice counts once. A read
// made stale while it ran (its switch turned off) is dropped, never reused. A switch turned off (or the hold lost)
// withdraws a place's servers at once, before any await: none listed, a call refused, also one waiting out a connect
// or a tool's call waiting for its first listing; an attempt still finding its environment starts no program, nor does
// a place that read under switches that went off while it found its environment. A lock on Pi's MCP files gating
// it while a read is under way (the worker's hold lost): the held read, released, starts nothing; in force with the
// machine file off, only the project's servers run.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MachineV1, plainFetch } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
	Connection,
	connectionFetch,
	type ExecutionEnv,
	NodeExecutionEnv,
	piEnvDaemons,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ThisDevicePrograms, thisDevicePrograms } from "../../../test/this-device.ts";
import { collected, eventually } from "../../../test/until.ts";
import type { FileServerRun } from "../file-server.ts";
import { type AuthSink, FileServers, fileKey, type PlaceState } from "../file-servers.ts";
import { fileTools } from "../file-tools.ts";
import { McpFilesKind } from "../files-kind.ts";
import { FIRST_PAUSE_MS } from "../mcp-session.ts";
import { httpMcp } from "./http-server.ts";

/** The MCP files thing the agents hold. */
const FILES = ids.thing("files", McpFilesKind);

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
/** This device's programs, as the environments plugin starts them (renewed for a loss). */
let programs: ThisDevicePrograms;
/** Watchers running now. */
let watching: number;
let files: FileServers;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-files-")));
	home = process.env.HOME;
	// The environment resolves `~` with Node's `homedir()`, which reads `HOME`.
	process.env.HOME = join(folder, "home");
	pids = join(folder, "pids");
	await mkdir(pids);
	await mkdir(join(folder, "home/.config/pi"), { recursive: true });
	work = await workIn("work");
	locations = { [ROOT_CONVERSATION]: work };
	withdrawn = false;
	programs = await thisDevicePrograms(context);
	watching = 0;
	holdReads = undefined;
	readsHeld = 0;
	holdEnvs = undefined;
	envs = 0;
	files = new FileServers();
	files.attach({
		location: async (key: ConversationKey) => locations[key],
		env: async (location: Location) => {
			envs++;
			const held = holdEnvs;
			if (held !== undefined && envs > held.after) await held.gate;
			return withdrawn ? undefined : counted(new NodeExecutionEnv({ cwd: location.folder }));
		},
	} as unknown as OpenHarness);
	files.attachStarter(() => programs.starter);
	files.want({ thing: FILES, switches: { machineFile: true, projectFile: false }, signIns: {} });
});

afterEach(async () => {
	await files.close();
	await programs.close(context);
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	await rm(folder, { recursive: true, force: true });
});

/** A working folder `name` below the case's folder; its location. */
async function workIn(name: string): Promise<Location> {
	await mkdir(join(folder, name), { recursive: true });
	return { machine: MACHINE, folder: ids.folder(join(folder, name)) };
}

/** While set, a file's read answers only once it settles, with the text read before (a slow machine). */
let holdReads: Promise<void> | undefined;

/** How many reads waited on `holdReads`. */
let readsHeld = 0;

/** While set, the environments asked after the first `after` answer only once `gate` settles. */
let holdEnvs: { readonly after: number; readonly gate: Promise<void> } | undefined;

/** How many environments were asked for. */
let envs = 0;

/** `env` with its running watchers counted, and its reads held while `holdReads` is set. */
function counted(env: ExecutionEnv): ExecutionEnv {
	const watch = env.watch.bind(env);
	const readTextFile = env.readTextFile.bind(env);
	return Object.assign(env, {
		readTextFile: async (...args: Parameters<ExecutionEnv["readTextFile"]>) => {
			const read = await readTextFile(...args);
			const held = holdReads;
			if (held !== undefined) {
				readsHeld++;
				await held;
			}
			return read;
		},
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
	await writeFile(join(folder, "home/.config/pi/mcp.json"), JSON.stringify({ mcpServers: servers }));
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
	it("stops when its switch goes off during a read already under way: the stale read is dropped", async () => {
		await machineFile({ fake: fake() });
		await projectFile(work, { local: fake() });
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: true }, signIns: {} });
		files.sync(locations);
		await connected("fake");
		await connected("local");
		const gate = Promise.withResolvers<void>();
		holdReads = gate.promise;
		// A read begins with the project's file on, and waits.
		files.refresh();
		await eventually(
			async () => readsHeld,
			(held) => held > 0,
		);
		holdReads = undefined;
		// Turned off during that read: what it read is stale (no file changed, so no watcher tells it again).
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: false }, signIns: {} });
		gate.resolve();
		await eventually(
			async () => files.runsAt(work).map((run) => run.server.name),
			(names) => names.length === 1 && names[0] === "fake",
		);
		await running(1);
	});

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

	// FileServers.ready's real one-second wait for the first connect.
	it("is ready while a server slow to start still connects, which lists its tools once it answers (slow)", async () => {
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
		process.env.PI_ROAM_MCP_INHERITED = "from the machine";
		try {
			await machineFile({
				here: fake(),
				below: fake([], {
					cwd: "sub",
					env: { GIVEN: "from the file", PI_ROAM_MCP_INHERITED: `\${PI_ROAM_MCP_INHERITED}` },
				}),
			});
			files.sync(locations);
			const here = await connected("here");
			const below = await connected("below");
			assert.equal(textOf(await here.call("where", {}, context)), work.folder);
			assert.equal(textOf(await below.call("where", {}, context)), join(work.folder, "sub"));
			assert.equal(textOf(await below.call("variable", { text: "GIVEN" }, context)), "from the file");
			assert.equal(
				textOf(await below.call("variable", { text: "PI_ROAM_MCP_INHERITED" }, context)),
				"from the machine",
			);
		} finally {
			delete process.env.PI_ROAM_MCP_INHERITED;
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
		await rm(join(folder, "home/.config/pi/mcp.json"));
		await running(0);
		assert.deepEqual(files.runsAt(work), []);
	});

	it("shows an entry the file refused, with its reason, and a file that isn't JSON", async () => {
		await machineFile({ fake: fake(), web: { url: "https://example.com/mcp", headers: { Authorization: "x" } } });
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
		assert.match(
			read?.problems[0]?.reason ?? "",
			/"headers" is refused: a file doesn't choose where a credential goes/,
		);
		await writeFile(join(folder, "home/.config/pi/mcp.json"), "{ not json");
		const broken = await placeState(
			work,
			(now) => now.kind === "read" && now.files[0]?.problems[0]?.reason === "not valid JSON",
		);
		assert.equal(broken.kind, "read");
		await running(0);
	});
});

describe("a switch turned off", () => {
	it("withdraws the place's servers at once: none listed, a call refused, the others started again", async () => {
		await machineFile({ fake: fake() });
		await projectFile(work, { local: fake() });
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: true }, signIns: {} });
		files.sync(locations);
		const fakeRun = await connected("fake");
		const local = await connected("local");
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: false }, signIns: {} });
		// No await since: nothing of the place answers any more.
		assert.deepEqual(files.runsAt(work), []);
		await assert.rejects(local.call("echo", { text: "hi" }, context), /is not connected/);
		await assert.rejects(fakeRun.call("echo", { text: "hi" }, context), /is not connected/);
		const again = await connected("fake");
		assert.notEqual(again, fakeRun, "the machine's server started anew");
		await running(1);
		assert.deepEqual(
			files.runsAt(work).map((run) => run.server.name),
			["fake"],
		);
	});

	it("refuses a call waiting out a connect", async () => {
		await machineFile({ slow: fake(["--hold", join(folder, "hold")]) });
		files.sync(locations);
		const run = await eventually(
			async () => files.runsAt(work)[0],
			(found) => found?.status.kind === "connecting",
		);
		const waiting = run!.call("echo", { text: "hi" }, context);
		files.want({ thing: FILES, switches: { machineFile: false, projectFile: false }, signIns: {} });
		await assert.rejects(waiting, /is not connected/);
		// The call was refused with the server still held. Let the program read EOF and exit on its own.
		await writeFile(join(folder, "hold"), "");
		await running(0);
	});

	it("refuses a tool's call waiting for its server's first listing", async () => {
		// One name at two locations: the tool is listed by work's server, the subagent's still starts.
		const other = await workIn("other");
		locations = { [ROOT_CONVERSATION]: work, [SUB]: other };
		await projectFile(work, { srv: fake() });
		await projectFile(other, { srv: fake(["--hold", join(folder, "hold")]) });
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: true }, signIns: {} });
		files.sync(locations);
		await connected("srv");
		const starting = (await eventually(
			async () => files.runsAt(other)[0],
			(run) => run?.status.kind === "connecting",
		))!;
		// Told once the call waits for that server's first attempt.
		const waits = Promise.withResolvers<void>();
		const settled = starting.settled.bind(starting);
		starting.settled = (ctx) => {
			waits.resolve();
			return settled(ctx);
		};
		const echo = fileTools(files, new Set())
			.entries.find((entry) => entry.tool === "echo")!
			.make("srv_echo");
		const call = echo.execute({ text: "hi" }, { conversationId: 7 } as never, context);
		await waits.promise;
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: false }, signIns: {} });
		// The withdrawal stopped the attempt. Its first listing wait ends when the program exits: let it read EOF.
		await Promise.all([
			assert.rejects(call, /no longer runs where this conversation works/),
			writeFile(join(folder, "hold"), ""),
		]);
		await running(0);
	});

	it("starts no program for an attempt still finding its environment", async () => {
		await machineFile({ fake: fake() });
		const gate = Promise.withResolvers<void>();
		// The place's own environment answers; the server's attempt waits for its own.
		holdEnvs = { after: 1, gate: gate.promise };
		files.sync(locations);
		await eventually(
			async () => envs,
			(asked) => asked >= 2,
		);
		files.want({ thing: FILES, switches: { machineFile: false, projectFile: false }, signIns: {} });
		gate.resolve();
		holdEnvs = undefined;
		await placeState(work, (state) => state.kind === "read" && state.files.every((read) => read.off));
		assert.deepEqual(files.runsAt(work), []);
		assert.deepEqual(await started(), [], "no program started");
	});

	it("starts nothing a place read under switches that went off while it found its environment", async () => {
		await projectFile(work, { local: fake() });
		files.want({ thing: FILES, switches: { machineFile: false, projectFile: true }, signIns: {} });
		const gate = Promise.withResolvers<void>();
		holdEnvs = { after: 0, gate: gate.promise };
		files.sync(locations);
		await eventually(
			async () => envs,
			(asked) => asked >= 1,
		);
		files.want({ thing: FILES, switches: { machineFile: false, projectFile: false }, signIns: {} });
		gate.resolve();
		holdEnvs = undefined;
		await placeState(work, (state) => state.kind === "read" && state.files.every((read) => read.off));
		assert.deepEqual(files.runsAt(work), []);
		assert.deepEqual(await started(), [], "no program started");
	});
});

describe("a lock on Pi's MCP files", () => {
	it("drops a read held across its gate: released, it starts nothing; in force with the machine file off, only the project's run", async () => {
		await machineFile({ fake: fake() });
		await projectFile(work, { local: fake() });
		const gate = Promise.withResolvers<void>();
		holdReads = gate.promise;
		files.sync(locations);
		await eventually(
			async () => readsHeld,
			(held) => held > 0,
		);
		holdReads = undefined;
		// The lock requested: Pi's MCP files gated, the worker's hold on them lost while the read waits.
		files.want(undefined);
		gate.resolve();
		await placeState(work, (state) => state.kind === "off");
		// In force: the machine's file locked off, the project's on.
		files.want({ thing: FILES, switches: { machineFile: false, projectFile: true }, signIns: {} });
		await connected("local");
		assert.deepEqual(
			files.runsAt(work).map((run) => run.server.name),
			["local"],
			"the machine's server never started",
		);
		await running(1);
		assert.equal((await started()).length, 1, "one program started in all");
	});
});

describe("a server by URL", () => {
	it("speaks through the machine part's fetch at the location's environment, and lists its tools", async () => {
		const http = await httpMcp();
		const sent: string[] = [];
		files.attachFetcher(() => ({
			fetch: (env) => async (input, init) => {
				sent.push(env.cwd);
				return fetch(input, init);
			},
		}));
		try {
			files.take([]);
			await machineFile({ web: { url: http.url } });
			files.sync(locations);
			const run = await connected("web");
			assert.ok((run.listing?.tools ?? []).some(({ name }) => name === "echo"));
			assert.ok(sent.length > 0 && sent.every((cwd) => cwd === work.folder), sent.join(", "));
		} finally {
			await http.close();
		}
	});

	it("lists its tools and answers a call through pi-env http on a daemon connection, as a remote machine sends them", async () => {
		const daemon = piEnvDaemons().local;
		assert.ok(daemon !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
		const http = await httpMcp();
		const connection = new Connection({ command: [daemon] });
		const machine = connectionFetch(connection);
		files.attachFetcher(() => ({ fetch: () => machine.fetch }));
		try {
			files.take([]);
			await machineFile({ web: { url: http.url } });
			files.sync(locations);
			const run = await connected("web");
			assert.deepEqual(await run.call("echo", { text: "through the daemon" }, context), {
				content: [{ type: "text", text: "through the daemon" }],
			});
		} finally {
			await files.close();
			machine.close();
			connection.close();
			await http.close();
		}
	});

	it("doesn't run while its key is taken by a Settings server, and runs again once it isn't", async () => {
		const http = await httpMcp();
		files.attachFetcher(() => ({ fetch: () => plainFetch }));
		try {
			files.take([]);
			await machineFile({ web: { url: http.url } });
			files.sync(locations);
			const run = await connected("web");
			const key = fileKey(run.server, work);
			assert.ok(key !== undefined);
			files.take([key]);
			await placeState(work, (state) => state.kind === "read" && state.replaced.some(({ name }) => name === "web"));
			assert.deepEqual(files.runsAt(work), []);
			files.take([]);
			await connected("web");
		} finally {
			await http.close();
		}
	});

	it("starts none before the Settings servers' keys are known: none reached, no token asked", async () => {
		const http = await httpMcp();
		let asked = 0;
		files.attachFetcher(() => ({ fetch: () => plainFetch }));
		files.attachAuth({
			token: async () => {
				asked++;
				return { kind: "signIn" };
			},
			unauthorized: async () => ({ kind: "signIn" }),
		} as unknown as AuthSink);
		try {
			await machineFile({ fake: fake(), web: { url: http.url } });
			files.sync(locations);
			await connected("fake");
			await placeState(work, (state) => state.kind === "read");
			assert.deepEqual(
				files.runsAt(work).map((run) => run.server.name),
				["fake"],
				"the program runs, the server by URL waits",
			);
			assert.equal(http.connects(), 0, "never reached");
			assert.equal(asked, 0, "no token asked");
			files.take([]);
			await connected("web");
		} finally {
			await http.close();
		}
	});

	it("counts a key given twice once: the set [A, A] no longer replaces B", async () => {
		const http = await httpMcp();
		files.attachFetcher(() => ({ fetch: () => plainFetch }));
		try {
			files.take([]);
			await machineFile({ a: { url: `${http.url}?a` }, b: { url: `${http.url}?b` } });
			files.sync(locations);
			const a = fileKey((await connected("a")).server, work)!;
			const b = fileKey((await connected("b")).server, work)!;
			files.take([a, b]);
			await placeState(work, (state) => state.kind === "read" && state.replaced.length === 2);
			files.take([a, a]);
			await connected("b");
			assert.deepEqual(
				files.runsAt(work).map((run) => run.server.name),
				["b"],
			);
		} finally {
			await http.close();
		}
	});

	it("asks for a sign-in when the server answers 401, and starts over once one is kept for its key", async () => {
		const http = await httpMcp();
		http.requireBearer("t-1");
		let token: string | undefined;
		files.attachFetcher(() => ({ fetch: () => plainFetch }));
		files.attachAuth({
			token: async () => (token === undefined ? { kind: "signIn" } : { kind: "token", token }),
			unauthorized: async () => ({ kind: "signIn" }),
		} as unknown as AuthSink);
		try {
			files.take([]);
			await machineFile({ web: { url: http.url } });
			files.sync(locations);
			const asking = await eventually(
				async () => files.runsAt(work)[0],
				(run) => run?.status.kind === "signIn",
			);
			assert.equal(asking?.status.kind === "signIn" ? asking.status.problem.message.key : "", "signInNeeded");
			token = "t-1";
			const key = fileKey(asking!.server, work)!;
			files.want({ thing: FILES, switches: { machineFile: true, projectFile: false }, signIns: { [key]: "r1" } });
			await connected("web");
			assert.ok(http.authorizations().includes("Bearer t-1"));
		} finally {
			await http.close();
		}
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
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: true }, signIns: {} });
		await connected("local");
		await running(1);
		assert.deepEqual(
			files.runsAt(work).map((run) => run.server.name),
			["local"],
		);
	});
});

/** FileServerRun announces failure synchronously just before arming the retry timer. */
function beforeRetry(test: TestContext): Promise<FileServerRun> {
	const failed = Promise.withResolvers<FileServerRun>();
	const stop = files.onStatus(() => {
		const run = files.runsAt(work)[0];
		if (run?.status.kind !== "failed") return;
		stop();
		test.mock.timers.enable({ apis: ["setTimeout"] });
		failed.resolve(run);
	});
	return failed.promise;
}

/** Let the pause pass, back on real time before the next start. */
function retry(test: TestContext): void {
	test.mock.timers.tick(FIRST_PAUSE_MS);
	test.mock.timers.reset();
}

describe("a place's servers", () => {
	it("keep watching without keeping the environment that started the watch", async () => {
		const refs: WeakRef<ExecutionEnv>[] = [];
		files.attach({
			env: async () => {
				const env = new NodeExecutionEnv({ cwd: work.folder });
				refs.push(new WeakRef(env));
				return env;
			},
		} as unknown as OpenHarness);
		files.sync(locations);
		await files.ready(context);
		assert.ok(refs.length > 0);
		assert.ok(await collected(refs), "the MCP files watcher lets go of its environment");
		await machineFile({ fake: fake() });
		await connected("fake");
	});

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

	// The real first retry pause (one second); the other retries advance just this timer.
	it("start a program that ended again after a pause, its failure shown meanwhile (slow)", async () => {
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

	it("show a program's error output when it fails at its start, and try it again", async (test) => {
		await machineFile({ fake: fake(["--fail"]) });
		const failure = beforeRetry(test);
		files.sync(locations);
		const run = await failure;
		assert.equal(run.status.kind, "failed");
		assert.match(run.status.kind === "failed" ? run.status.problem.details : "", /fake: no configuration/);
		await assert.rejects(run.call("echo", {}, context), /not connected: [\s\S]*fake: no configuration/);
		retry(test);
		await eventually(started, (all) => all.length >= 2);
		await running(0);
	});

	it("start again when the machine's programs were lost (their end rejects)", async (test) => {
		await machineFile({ fake: fake() });
		files.sync(locations);
		const run = await connected("fake");
		const [first] = await running(1);
		const failure = beforeRetry(test);
		await programs.reload(context);
		assert.ok((await failure) === run);
		assert.equal(run.status.kind, "failed");
		retry(test);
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
		files.want({ thing: FILES, switches: { machineFile: true, projectFile: false }, signIns: {} });
		await connected("fake");
	});

	// PipeTransport's real two-second grace after closing stdin.
	it("kill a program that ignores its input's end and SIGTERM at the stop (slow)", async () => {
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
