// The worker's AGENTS.md loads per location (`loads.ts`), over This device's real environments in a temporary
// folder (a home of its own there), with a stand-in for the open harness (where each conversation works, and the
// environment at a location): a second request reads no file; an edit is read at the first request after the watcher
// reported it; a CLAUDE.md created in a folder above after the first read is read at the next request; a move warms
// the new folder (read before any request) and stops the old one's watcher; a subagent's own folder adds a load and its leaving removes it; where the environment can't watch, every request reads; closing stops
// every watcher and keeps no load; the server's global file is watched once for every load, an edit of it read by each
// at its next request; a request with no environment (Work withdrawn) gets only the server's file, the
// folder's watcher stopping, and its next request with one watches and reads again.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	type ConversationKey,
	BACKGROUND_CONTEXT as context,
	conversationId,
	conversationKey,
	type Location,
	MAIN_CONVERSATION,
	MachineV1,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type ExecutionEnv, NodeExecutionEnv, type OpenHarness } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import type { AgentsFilesSwitches } from "../contract.ts";
import { AgentsLoads } from "../loads.ts";

const ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };
const MACHINE = ids.thing("this-device", MachineV1);
const MAIN = conversationId(MAIN_CONVERSATION);
const SUB = conversationKey(conversationId("7" as ConversationKey));

/** The test's folder: the home and the working folders are in it. */
let folder: string;
let home: string | undefined;
/** Reads of files, by the folder an environment works in; watchers started and stopped, by that folder. */
let reads: Map<string, number>;
let watching: Map<string, number>;
/** Whether the environments refuse to watch (`not_supported`). */
let cannotWatch: boolean;
/** Where each conversation works now. */
let locations: Record<ConversationKey, Location>;
/** Whether the machine gives no environment now (Work withdrawn), though the conversations still work there. */
let withdrawn: boolean;
let loads: AgentsLoads;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "p4-agents-loads-")));
	home = process.env.HOME;
	// The environment resolves `~` with Node's `homedir()`, which reads `HOME`.
	process.env.HOME = join(folder, "home");
	reads = new Map();
	watching = new Map();
	cannotWatch = false;
	locations = {};
	withdrawn = false;
	loads = new AgentsLoads(counted(new NodeExecutionEnv({ cwd: "/" }), "server"));
	loads.attach({ location: async (key: ConversationKey) => locations[key], env: envAt } as unknown as OpenHarness);
});

afterEach(async () => {
	await loads.close();
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	await rm(folder, { recursive: true, force: true });
});

/** `env`, its reads and its running watchers counted under `name`, refusing to watch when the test says so. */
function counted(env: ExecutionEnv, name: string): ExecutionEnv {
	const readTextFile = env.readTextFile.bind(env);
	const watch = env.watch.bind(env);
	return Object.assign(env, {
		readTextFile: (path: string, ctx: Context) => {
			reads.set(name, (reads.get(name) ?? 0) + 1);
			return readTextFile(path, ctx);
		},
		watch: async (...args: Parameters<ExecutionEnv["watch"]>) => {
			if (cannotWatch) return { ok: false, error: { code: "not_supported", message: "no watching here" } } as never;
			const started = await watch(...args);
			if (!started.ok) return started;
			watching.set(name, (watching.get(name) ?? 0) + 1);
			const stop = started.value.stop.bind(started.value);
			return {
				ok: true,
				value: Object.assign(started.value, {
					stop: async (ctx: Context) => {
						watching.set(name, (watching.get(name) ?? 0) - 1);
						await stop(ctx);
					},
				}),
			};
		},
	});
}

/** The environment the machine gives at `location` now: a new one each time, as a request gets; none once withdrawn. */
async function envAt(location: Location): Promise<ExecutionEnv | undefined> {
	return withdrawn ? undefined : counted(new NodeExecutionEnv({ cwd: location.folder }), location.folder);
}

/** A working folder `name` below the test's folder with its AGENTS.md saying `text`; its location. */
async function workIn(name: string, text: string): Promise<Location> {
	await mkdir(join(folder, name), { recursive: true });
	await writeFile(join(folder, name, "AGENTS.md"), text);
	return { machine: MACHINE, folder: ids.folder(join(folder, name)) };
}

/** The files (tagged) for a request of `conversation`, joined, with the environment the harness gives it (none: none). */
async function request(conversation = MAIN): Promise<string> {
	const at = locations[conversationKey(conversation)];
	const env = at === undefined ? undefined : await envAt(at);
	return (await loads.files(conversation, env, ON, context)).join("\n\n");
}

/** The reads of the folder `location` names. */
const readsOf = (location: Location) => reads.get(location.folder) ?? 0;

describe("the AGENTS.md loads", () => {
	it("read nothing on a second request with nothing changed", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [MAIN_CONVERSATION]: work };
		loads.sync(locations);
		assert.match((await request()) ?? "", /Use npm\./);
		const before = readsOf(work);
		assert.match((await request()) ?? "", /Use npm\./);
		assert.equal(readsOf(work), before, "no file read on the second request");
	});

	it("read an edit at the first request after the watcher reported it", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [MAIN_CONVERSATION]: work };
		loads.sync(locations);
		await request();
		await writeFile(join(work.folder, "AGENTS.md"), "Use pnpm.");
		await eventually(request, (text) => text?.includes("Use pnpm.") === true);
	});

	it("read a CLAUDE.md created after the first read at the next request", async () => {
		const work = await workIn("work/webshop", "Use npm.");
		locations = { [MAIN_CONVERSATION]: work };
		loads.sync(locations);
		await request();
		await writeFile(join(folder, "work", "CLAUDE.md"), "Run the tests.");
		await eventually(request, (text) => text.includes("Run the tests."));
	});

	it("warm the folder a move goes to and stop watching the one it leaves", async () => {
		const old = await workIn("old", "Old rules.");
		const moved = await workIn("moved", "New rules.");
		locations = { [MAIN_CONVERSATION]: old };
		loads.sync(locations);
		await request();
		assert.equal(watching.get(old.folder), 1);
		locations = { [MAIN_CONVERSATION]: moved };
		loads.sync(locations);
		// Read before any request asks: warmed.
		await eventually(
			() => readsOf(moved),
			(count) => count > 0,
		);
		await eventually(
			() => watching.get(old.folder),
			(count) => count === 0,
		);
		assert.match((await request()) ?? "", /New rules\./);
	});

	it("open a load for a subagent's own folder and close it when it leaves", async () => {
		const work = await workIn("work", "Main rules.");
		const own = await workIn("sub", "Sub rules.");
		locations = { [MAIN_CONVERSATION]: work, [SUB]: own };
		loads.sync(locations);
		await eventually(
			() => watching.get(own.folder),
			(count) => count === 1,
		);
		assert.match((await request(conversationId(SUB))) ?? "", /Sub rules\./);
		assert.equal(watching.get("server"), 1, "the server's global file watched once for both loads");
		locations = { [MAIN_CONVERSATION]: work };
		loads.sync(locations);
		await eventually(
			() => watching.get(own.folder),
			(count) => count === 0,
		);
	});

	it("watch the server's global file once for every load, each reading its edit at its next request", async () => {
		const work = await workIn("work", "Main rules.");
		const own = await workIn("sub", "Sub rules.");
		locations = { [MAIN_CONVERSATION]: work, [SUB]: own };
		loads.sync(locations);
		await request();
		await request(conversationId(SUB));
		assert.equal(watching.get("server"), 1, "one watcher of the server's file");
		// Read by each load at its next request (here the locations' own watchers see the folder too: one machine).
		await mkdir(join(folder, "home", ".pi", "p4"), { recursive: true });
		await writeFile(join(folder, "home", ".pi", "p4", "AGENTS.md"), "Global rules.");
		await eventually(request, (text) => text.includes("Global rules."));
		await eventually(
			() => request(conversationId(SUB)),
			(text) => text.includes("Global rules."),
		);
	});

	it("read at every request where the environment can't watch", async () => {
		cannotWatch = true;
		const work = await workIn("work", "Use npm.");
		locations = { [MAIN_CONVERSATION]: work };
		loads.sync(locations);
		await request();
		const before = readsOf(work);
		await request();
		assert.ok(readsOf(work) > before, "a request reads again without a watcher");
	});

	it("stop every watcher and keep no load once closed", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [MAIN_CONVERSATION]: work };
		loads.sync(locations);
		await request();
		await loads.close();
		assert.deepEqual(
			[...watching.values()].filter((count) => count !== 0),
			[],
			"no watcher left",
		);
		// No harness any more: a request reads through its own environment, keeping nothing.
		assert.match(await request(), /Use npm\./);
		assert.deepEqual(
			[...watching.values()].filter((count) => count !== 0),
			[],
			"no watcher started",
		);
	});

	it("give a request without an environment only the server's file, letting the folder go; bind again when it has one", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [MAIN_CONVERSATION]: work };
		loads.sync(locations);
		await loads.ready(context);
		assert.match(await request(), /Use npm\./);
		// Work withdrawn: the conversation still works there, but the machine gives no environment.
		withdrawn = true;
		assert.doesNotMatch(await request(), /Use npm\./, "no environment: not the folder's file");
		assert.equal(watching.get(work.folder), 0, "the folder's watcher stopped");
		// Back: watched and read again, then a second request reads nothing.
		withdrawn = false;
		assert.match(await request(), /Use npm\./);
		assert.equal(watching.get(work.folder), 1);
		const before = readsOf(work);
		assert.match(await request(), /Use npm\./);
		assert.equal(readsOf(work), before, "no file read on the second request");
	});
});
