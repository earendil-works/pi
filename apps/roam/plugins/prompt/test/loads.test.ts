// The worker's AGENTS.md loads per location (`loads.ts`), over This device's real environments in a temporary folder (a
// home of its own there), with a stand-in for the open harness (where each conversation works, and the environment at a
// location): a second request reads no file; an edit is read at the first request after the watcher reported it; a
// CLAUDE.md created in a folder above after the first read is read at the next request; a move warms the new folder
// (read before any request) and stops the old one's watcher; a subagent's own folder adds a load and its leaving
// removes it; a watcher outlives the environment that started it without keeping it; where the environment can't
// watch, every request reads; closing stops every watcher and keeps no load;
// the server's global file is watched once for every load, an edit of it read by each at its next request; a request
// with no environment (Work withdrawn) gets only the server's file, the folder's watcher stopping, and its next request
// with one watches and reads again; a read another caller joined finishes for it when the caller that started it
// leaves; a read under way answers when its load closes; a request after the loads closed reads once and watches
// nothing. Their readiness (#13494: a session's first request went out without its files): it waits for the harness
// registry and takes the locations as they are now. The AGENTS.md sections over the loads (`projectContextSections`, keyed by the files' paths): a file created
// in a middle folder adds its section, announced before any request (the load reads again on the watcher's report),
// between its folders', and leaves the others as they were; two conversations in
// different folders each get only their own files; a file removed from every location drops its section; a file on
// another machine is keyed by the machine's name, as the agents hold it, and its path.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { awaitWithContext, type Context, BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type Location,
} from "@earendil-works/pi-roam/v1/harness";
import { ids, ROOT_CONVERSATION, within } from "@earendil-works/pi-roam/v1/testing";
import { type ExecutionEnv, NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import type { HeldThing, OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { collected, eventually } from "../../../test/until.ts";
import type { AgentsFilesKind, AgentsFilesSwitches } from "../contract.ts";
import { AgentsLoads } from "../loads.ts";
import { projectContextSections } from "../project-context.ts";
import { Box } from "./box.ts";
import { harnessStandIn, type Locations, stillPending } from "./harness-stand-in.ts";

const ON: AgentsFilesSwitches = { serverGlobal: true, machineGlobal: true, workingFolder: true };
const MACHINE = ids.thing("this-device", Machine);
const MAIN = conversationId(ROOT_CONVERSATION);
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
/** Whether the machine is another one than the server's (its environments then have an id of their own). */
let remote: boolean;
let loads: AgentsLoads;
/** `locations` as the open harness has them: read at each use. */
const NOW = {
	get value() {
		return locations;
	},
};
/** The open harness, its conversations working at `locations`. */
let harnesses: Box<OpenHarness | undefined>;
/** When set, a read of a location's file waits: `hit` once one waits, until `release`. */
let gate: { readonly hit: PromiseWithResolvers<void>; readonly release: PromiseWithResolvers<void> } | undefined;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-agents-loads-")));
	home = process.env.HOME;
	// The environment resolves `~` with Node's `homedir()`, which reads `HOME`.
	process.env.HOME = join(folder, "home");
	reads = new Map();
	watching = new Map();
	cannotWatch = false;
	locations = {};
	withdrawn = false;
	remote = false;
	gate = undefined;
	loads = new AgentsLoads(counted(new NodeExecutionEnv({ cwd: "/" }), "server"));
	harnesses = new Box<OpenHarness | undefined>(harnessStandIn(NOW, envAt));
	loads.attach(harnesses);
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
		readTextFile: async (path: string, ctx: Context) => {
			reads.set(name, (reads.get(name) ?? 0) + 1);
			const held = gate;
			if (held !== undefined && name !== "server") {
				held.hit.resolve();
				await held.release.promise;
			}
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
	if (withdrawn) return undefined;
	const env = counted(new NodeExecutionEnv({ cwd: location.folder }), location.folder);
	return remote ? Object.assign(env, { id: "gpu-env" }) : env;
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
	return (await loads.files(conversation, env, ON, context)).map(({ tagged }) => tagged).join("\n\n");
}

/** The reads of the folder `location` names. */
const readsOf = (location: Location) => reads.get(location.folder) ?? 0;

describe("the AGENTS.md loads", () => {
	it("read nothing on a second request with nothing changed", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		assert.match((await request()) ?? "", /Use npm\./);
		const before = readsOf(work);
		assert.match((await request()) ?? "", /Use npm\./);
		assert.equal(readsOf(work), before, "no file read on the second request");
	});

	it("keep watching without keeping the environment that started the watch", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		const refs: WeakRef<ExecutionEnv>[] = [];
		const env = async () => {
			const env = new NodeExecutionEnv({ cwd: work.folder });
			refs.push(new WeakRef(env));
			return env;
		};
		harnesses.set(harnessStandIn(NOW, env));
		loads.sync();
		await loads.ready(context);
		assert.ok(refs.length > 0);
		assert.ok(await collected(refs), "the folder's watcher lets go of its environment");
		await writeFile(join(work.folder, "AGENTS.md"), "Use pnpm.");
		await eventually(request, (text) => text.includes("Use pnpm."));
	});

	it("read an edit at the first request after the watcher reported it", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await request();
		await writeFile(join(work.folder, "AGENTS.md"), "Use pnpm.");
		await eventually(request, (text) => text?.includes("Use pnpm.") === true);
	});

	it("read a CLAUDE.md created after the first read at the next request", async () => {
		const work = await workIn("work/webshop", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await request();
		await writeFile(join(folder, "work", "CLAUDE.md"), "Run the tests.");
		await eventually(request, (text) => text.includes("Run the tests."));
	});

	it("warm the folder a move goes to and stop watching the one it leaves", async () => {
		const old = await workIn("old", "Old rules.");
		const moved = await workIn("moved", "New rules.");
		locations = { [ROOT_CONVERSATION]: old };
		loads.sync();
		await request();
		assert.equal(watching.get(old.folder), 1);
		locations = { [ROOT_CONVERSATION]: moved };
		loads.sync();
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
		locations = { [ROOT_CONVERSATION]: work, [SUB]: own };
		loads.sync();
		await eventually(
			() => watching.get(own.folder),
			(count) => count === 1,
		);
		assert.match((await request(conversationId(SUB))) ?? "", /Sub rules\./);
		assert.equal(watching.get("server"), 1, "the server's global file watched once for both loads");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await eventually(
			() => watching.get(own.folder),
			(count) => count === 0,
		);
	});

	it("watch the server's global file once for every load, each reading its edit at its next request", async () => {
		const work = await workIn("work", "Main rules.");
		const own = await workIn("sub", "Sub rules.");
		locations = { [ROOT_CONVERSATION]: work, [SUB]: own };
		loads.sync();
		await request();
		await request(conversationId(SUB));
		assert.equal(watching.get("server"), 1, "one watcher of the server's file");
		// Read by each load at its next request (here the locations' own watchers see the folder too: one machine).
		await mkdir(join(folder, "home", ".config", "pi"), { recursive: true });
		await writeFile(join(folder, "home", ".config", "pi", "AGENTS.md"), "Global rules.");
		await eventually(request, (text) => text.includes("Global rules."));
		await eventually(
			() => request(conversationId(SUB)),
			(text) => text.includes("Global rules."),
		);
	});

	it("read at every request where the environment can't watch", async () => {
		cannotWatch = true;
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await request();
		const before = readsOf(work);
		await request();
		assert.ok(readsOf(work) > before, "a request reads again without a watcher");
	});

	it("stop every watcher and keep no load once closed", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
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
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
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

	it("finish a read another request joined when the request that started it leaves", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await loads.ready(context);
		// Other switches than the warming read's: the first request reads now, the second joins its read.
		const switches = { ...ON, machineGlobal: false };
		gate = { hit: Promise.withResolvers(), release: Promise.withResolvers() };
		const leaving = withCancel(context);
		const started = loads.files(MAIN, await envAt(work), switches, leaving.context);
		await gate.hit.promise;
		const joined = loads.files(MAIN, await envAt(work), switches, context);
		leaving.cancel(new Error("the first request stopped"));
		await assert.rejects(started);
		gate.release.resolve();
		const files = await joined;
		assert.match(files.map(({ tagged }) => tagged).join("\n"), /Use npm\./, "the joined read finished");
	});

	it("answer a read under way when its location's load closes", async () => {
		const work = await workIn("work", "Use npm.");
		const moved = await workIn("moved", "Use yarn.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await loads.ready(context);
		gate = { hit: Promise.withResolvers(), release: Promise.withResolvers() };
		// Other switches than the warming read's: this request reads now, and waits in its read.
		const started = loads.files(MAIN, await envAt(work), { ...ON, machineGlobal: false }, context);
		await gate.hit.promise;
		// The conversation moves: the old folder's load closes while its read is under way.
		locations = { [ROOT_CONVERSATION]: moved };
		loads.sync();
		gate.release.resolve();
		const files = await started;
		assert.match(files.map(({ tagged }) => tagged).join("\n"), /Use npm\./, "the read answered");
	});

	it("read once and watch nothing for a request after they closed", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		await loads.close();
		assert.match(await request(), /Use npm\./);
		assert.equal(watching.get(work.folder) ?? 0, 0, "no watcher started");
	});
});

// #13494: the first request of a session went out without what its place gives.
describe("the AGENTS.md loads' readiness (#13494)", () => {
	it("waits for the harness registry", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		const early = new AgentsLoads(counted(new NodeExecutionEnv({ cwd: "/" }), "server"));
		try {
			const ready = early.ready(context);
			assert.ok(await stillPending(ready), "the registry waited for");
			early.attach(harnesses);
			await ready;
			assert.ok(early.keys.includes(join(work.folder, "AGENTS.md")), "the registry waited for");
		} finally {
			await early.close();
		}
	});

	it("reads the files of the locations as they are now, before a sync hears of them", async () => {
		loads.sync();
		await loads.ready(context);
		assert.deepEqual(ownKeys(), [], "no location known yet");
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		await loads.ready(context);
		assert.deepEqual(ownKeys(), [join(work.folder, "AGENTS.md")], "the current location's file");
	});

	it("opens nothing for a change heard late, once the locations changed again", async () => {
		const [old, work] = [await workIn("old", "Old rules."), await workIn("work", "Use npm.")];
		const now = new Box<Locations>({});
		const asked = new Set<string>();
		const env = async (location: Location) => {
			asked.add(location.folder);
			return envAt(location);
		};
		harnesses.set(harnessStandIn(now, env));
		// The worker's follower, told of each change a turn after it.
		const watch = await now.watch(context);
		const told = Promise.withResolvers<void>();
		let calls = 0;
		watch.start(async () => {
			loads.sync();
			if (++calls === 2) told.resolve();
		});
		now.set({ [ROOT_CONVERSATION]: old });
		now.set({ [ROOT_CONVERSATION]: work });
		await loads.ready(context);
		// A sync asks for a load's environment before it returns.
		await told.promise;
		assert.deepEqual([...asked], [work.folder], "the earlier location never opened");
		assert.deepEqual(ownKeys(), [join(work.folder, "AGENTS.md")]);
	});

	it("closes every load once no harness is open", async () => {
		const work = await workIn("work", "Use npm.");
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await loads.ready(context);
		harnesses.set(undefined);
		loads.sync();
		assert.deepEqual(ownKeys(), []);
		await eventually(
			() => watching.get(work.folder),
			(count) => count === 0,
		);
	});
});

/**
 * The AGENTS.md files thing the agents hold, every switch on: a stand-in (the sections read only its grant and its
 * switches' values), as a real reference needs a server.
 */
const NEAREST = {
	ref: {
		granted: new Set(["read"]),
		serverGlobal: { value: true },
		machineGlobal: { value: true },
		workingFolder: { value: true },
	},
} as unknown as HeldThing<typeof AgentsFilesKind>;

/** The sections the part gives now, rendered for a request of `conversation`: each shown one's text by its key. */
async function sectionsFor(conversation = MAIN): Promise<ReadonlyMap<string, string>> {
	const at = locations[conversationKey(conversation)];
	const input = { conversationId: conversation, env: at === undefined ? undefined : await envAt(at) } as never;
	const shown = new Map<string, string>();
	for (const section of projectContextSections(NEAREST, loads, loads.keys)) {
		const text = await section.render(input, context);
		if (text !== undefined) shown.set(section.key, text);
	}
	return shown;
}

/** The file `path` (below the test's folder) as its section shows it, keyed by its full path. */
function fileSection(path: string, text: string): [string, string] {
	const full = join(folder, path);
	return [full, `<project_instructions path="${full}">\n${text}\n</project_instructions>`];
}

/** The keys the loads know of files in the test's folder (the walk up to `/` may find others above it). */
const ownKeys = () => loads.keys.filter((key) => key.includes(folder));

/** Resolves once the loads' keys pass `done`: at once, or when `onKeys` announces them, waiting under `ctx`. */
async function keysWhen(done: (keys: readonly string[]) => boolean, ctx: Context): Promise<void> {
	const passed = Promise.withResolvers<void>();
	const stop = loads.onKeys(() => {
		if (done(loads.keys)) passed.resolve();
	});
	try {
		if (!done(loads.keys)) await awaitWithContext(passed.promise, ctx);
	} finally {
		stop();
	}
}

describe("the AGENTS.md sections over the loads", () => {
	it("add a section for a file created in a middle folder before the next request, between its folders', leaving the others as they were", async () => {
		await workIn("work", "Use npm.");
		const deep = await workIn("work/app/web", "Use pnpm.");
		locations = { [ROOT_CONVERSATION]: deep };
		loads.sync();
		await loads.ready(context);
		const before = await sectionsFor();
		const [top, bottom] = [
			fileSection("work/AGENTS.md", "Use npm."),
			fileSection("work/app/web/AGENTS.md", "Use pnpm."),
		];
		assert.deepEqual(ownKeys(), [top[0], bottom[0]]);
		let told = 0;
		loads.onKeys(() => told++);
		const middle = fileSection("work/app/AGENTS.md", "Use yarn.");
		await writeFile(middle[0], "Use yarn.");
		// No request in between: the load reads again on the watcher's report, so the key is there before the next one.
		await keysWhen((keys) => keys.includes(middle[0]), within("the new key announced without a request", context));
		const after = await sectionsFor();
		assert.deepEqual(ownKeys(), [top[0], middle[0], bottom[0]], "the new key between its folders'");
		assert.equal(told, 1, "the change told once");
		assert.equal(after.get(middle[0]), middle[1]);
		for (const [key, text] of before) assert.equal(after.get(key), text, `${key} as it was`);
	});

	it("give two conversations in different folders each only their own files", async () => {
		const main = await workIn("work/main", "Main rules.");
		const own = await workIn("work/sub", "Sub rules.");
		locations = { [ROOT_CONVERSATION]: main, [SUB]: own };
		loads.sync();
		await loads.ready(context);
		const [mains, subs] = [
			fileSection("work/main/AGENTS.md", "Main rules."),
			fileSection("work/sub/AGENTS.md", "Sub rules."),
		];
		assert.deepEqual(new Set(ownKeys()), new Set([mains[0], subs[0]]), "a section for each conversation's file");
		const forMain = await sectionsFor();
		const forSub = await sectionsFor(conversationId(SUB));
		assert.deepEqual([forMain.get(mains[0]), forMain.has(subs[0])], [mains[1], false], "the main conversation's own");
		assert.deepEqual([forSub.get(subs[0]), forSub.has(mains[0])], [subs[1], false], "the subagent's own");
	});

	it("drop the section of a file once it is removed from every location", async () => {
		await workIn("work", "Shared rules.");
		const main = await workIn("work/main", "Main rules.");
		const own = await workIn("work/sub", "Sub rules.");
		locations = { [ROOT_CONVERSATION]: main, [SUB]: own };
		loads.sync();
		await loads.ready(context);
		const shared = join(folder, "work/AGENTS.md");
		assert.ok(ownKeys().includes(shared));
		await rm(shared);
		await eventually(sectionsFor, (shown) => !shown.has(shared));
		await eventually(
			() => sectionsFor(conversationId(SUB)),
			(shown) => !shown.has(shared),
		);
		assert.ok(!ownKeys().includes(shared), "the file's section gone once no location has it");
		assert.ok(
			(await sectionsFor()).has(join(folder, "work/main/AGENTS.md")),
			"the main conversation's own file stays",
		);
	});

	it("key a file on another machine by the machine's name and its path", async () => {
		remote = true;
		await mkdir(join(folder, "home", ".config", "pi"), { recursive: true });
		await writeFile(join(folder, "home", ".config", "pi", "AGENTS.md"), "Global rules.");
		const work = await workIn("work", "Use npm.");
		// The agents hold the machine they work on, named by people "gpu"; its home has the server's path.
		const machine = { thing: MACHINE, implements: Machine.name, ref: { name: { value: "gpu" } } };
		loads.attachHolding({ value: { things: new Map([[Machine.name, [machine]]]) } } as never);
		locations = { [ROOT_CONVERSATION]: work };
		loads.sync();
		await loads.ready(context);
		const global = join(folder, "home", ".config", "pi", "AGENTS.md");
		assert.deepEqual(
			ownKeys(),
			[global, `gpu:${global}`, `gpu:${join(work.folder, "AGENTS.md")}`],
			"the server's file by its path, the machine's by its name and path",
		);
	});
});
