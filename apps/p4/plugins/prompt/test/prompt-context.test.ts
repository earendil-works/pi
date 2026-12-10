// `PromptContext` (`prompt-context-object.ts`) end to end: a real server and the session's real worker, the session
// working on This device in a folder of the case's own, the server's machine's home in it too. Pins: its `agentsFiles`
// lists the session's AGENTS.md files in prompt order (the global file first, the working folder's last); a file
// created later shows up and a file removed goes, without a request to the model; turning a switch off removes its
// files; the server's home shown as `~`; a move of the conversation to another
// folder shows that folder's files; a nearer AGENTS.md files thing made above the session gives its files and its id; a
// person without access to the session is refused. On a worker of the test's own (`harnessWorld`, the object served
// over loads the test holds): releasing the last hold ends the follow, its change listener removed.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Host,
	type KindName,
	type MachineId,
	type P4Principal,
	type Reference,
	SessionWorkspace,
	sessionOf,
	ThisDevice,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { makeThing, OneThing, Things } from "@earendil-works/p4/v1/server";
import {
	ids,
	ROOT_CONVERSATION as MAIN,
	owner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { NodeExecutionEnv } from "@earendil-works/p4/v1/worker";
import { eventually, within } from "../../../test/until.ts";
import { Project } from "../../coding/contract.ts";
import { harnessWorld, holdingOf, ModelProviderKind, PROVIDER, SETTINGS } from "../../harness/test/world.ts";
import { AgentKind } from "../../sessions/contract.ts";
import { AgentStore } from "../../sessions/store.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { BY } from "../../things/test/kind-server.ts";
import { type AgentsFilesId, AgentsFilesKind } from "../contract.ts";
import { AgentsLoads } from "../loads.ts";
import { type AgentsFilesRead, PromptContext } from "../prompt-context.ts";
import { servePromptContext } from "../prompt-context-object.ts";

/** One case's world: the server, Pi, the session, the owner's client and the folders. */
type World = {
	readonly t: TestServer;
	readonly pi: WorkspaceId;
	readonly project: WorkspaceId;
	/** This device: where the session works. */
	readonly machine: MachineId;
	readonly session: ReturnType<typeof sessionOf>;
	readonly anna: PagePerson;
	readonly client: Host<P4Principal>;
	/** The server's machine's global file, as shown: its home as `~`. */
	readonly global: string;
	/** The working folder. */
	readonly work: string;
	readonly folder: string;
};

let w: World | undefined;
/** `HOME` before the case, put back after it. */
let home: string | undefined;

beforeEach(async () => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "p4-prompt-context-")));
	home = process.env.HOME;
	// The server's machine's global file is read with Node's `homedir()`, which reads `HOME` (the worker inherits it).
	process.env.HOME = join(folder, "home");
	await mkdir(join(folder, "home/.pi/p4"), { recursive: true });
	const work = join(folder, "work");
	await mkdir(work);
	await writeFile(join(folder, "home/.pi/p4/AGENTS.md"), "Answer briefly.");
	const global = "~/.pi/p4/AGENTS.md";
	await writeFile(join(work, "AGENTS.md"), "Use npm.");
	const t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const { pi, project, machine, session } = await t.host.root(async (ctx) => {
		const store = await ctx.get(ThingsStore, {});
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing is a machine.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		const make = (kind: KindName, workspace: WorkspaceId, name: string, input: object) =>
			store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
		const project = await make(Project.name, pi, "webshop", { folder: work });
		const location = { machine, folder: work };
		const session = sessionOf(await make(SessionWorkspace.name, project, "Fix", { location }));
		return { pi, project, machine, session };
	}, context);
	const anna = await owner(t, context);
	w = { t, pi, project, machine, session, anna, client: await t.client(anna, context), global, work, folder };
});

afterEach(async () => {
	try {
		await w?.t.close(context);
	} finally {
		if (home === undefined) delete process.env.HOME;
		else process.env.HOME = home;
		if (w !== undefined) await rm(w.folder, { recursive: true, force: true });
		w = undefined;
	}
});

/** The session's main conversation's prompt context, held by `client`. */
function held(client: Host<P4Principal>): Reference<typeof PromptContext> {
	// A hold, not a get: the first hold starts the session's worker, whose start under load outlasts a get's deadline.
	return client.hold(PromptContext, { session: w!.session, conversation: MAIN }, context);
}

/** Waits until the context's files are read and `done` takes their paths; those paths. */
async function paths(
	ref: Reference<typeof PromptContext>,
	done: (paths: readonly string[]) => boolean,
	what: string,
): Promise<readonly string[]> {
	await until(ref.state, (state) => state.kind === "live", within("the prompt context live", context));
	const read = withTicks(ref, "read")!;
	const files = (await until(
		read.agentsFiles,
		(value) => value.kind === "read" && done(value.files),
		within(what, context),
	)) as Extract<AgentsFilesRead, { kind: "read" }>;
	return files.files;
}

/** Waits until the context's files are read and `done` takes the read; that read. */
async function readOf(
	ref: Reference<typeof PromptContext>,
	done: (read: Extract<AgentsFilesRead, { kind: "read" }>) => boolean,
	what: string,
): Promise<Extract<AgentsFilesRead, { kind: "read" }>> {
	await until(ref.state, (state) => state.kind === "live", within("the prompt context live", context));
	return (await until(
		withTicks(ref, "read")!.agentsFiles,
		(value) => value.kind === "read" && done(value),
		within(what, context),
	)) as Extract<AgentsFilesRead, { kind: "read" }>;
}

/** Pi's AGENTS.md files thing (the seeded one). */
async function pisAgentsFiles(): Promise<AgentsFilesId> {
	return w!.t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: AgentsFilesKind.name });
		// The seeded thing of the AGENTS.md files kind.
		return (await until(one.thing, (thing) => thing !== "", within("Pi's AGENTS.md files", ctx))) as AgentsFilesId;
	}, context);
}

describe("the prompt context's AGENTS.md files", () => {
	it("lists the session's files in the order the agent gets them", async () => {
		const workFile = join(w!.work, "AGENTS.md");
		const found = await paths(held(w!.client), (list) => list.includes(workFile), "the working folder's file");
		assert.equal(found[0], w!.global, "the global file first");
		assert.equal(found.at(-1), workFile, "the working folder's file last");
		assert.equal(found.filter((path) => path === w!.global).length, 1, "the global file once");
		assert.deepEqual(w!.t.errors, []);
	});

	it("shows the server's home as ~ in the global file's path", async () => {
		const workFile = join(w!.work, "AGENTS.md");
		const read = await readOf(
			held(w!.client),
			(value) => value.files.includes(workFile),
			"the working folder's file",
		);
		assert.equal(read.files[0], "~/.pi/p4/AGENTS.md", "the global file with ~");
		assert.equal(read.files.at(-1), workFile, "the working folder's file as it is");
		assert.deepEqual(w!.t.errors, []);
	});

	it("shows a file created later", async () => {
		const ref = held(w!.client);
		await paths(ref, (list) => list.includes(join(w!.work, "AGENTS.md")), "the first read");
		// A file in a folder above the working one: created after the first read, with no request to the model.
		await writeFile(join(w!.folder, "CLAUDE.md"), "Be kind.");
		const found = await paths(ref, (list) => list.includes(join(w!.folder, "CLAUDE.md")), "the new file");
		assert.ok(found.indexOf(join(w!.folder, "CLAUDE.md")) < found.indexOf(join(w!.work, "AGENTS.md")));
		assert.deepEqual(w!.t.errors, []);
	});

	it("drops a file that was removed", async () => {
		const ref = held(w!.client);
		const workFile = join(w!.work, "AGENTS.md");
		await paths(ref, (list) => list.includes(workFile), "the first read");
		await unlink(workFile);
		const found = await paths(ref, (list) => !list.includes(workFile), "the file gone");
		assert.equal(found[0], w!.global, "the global file stays");
		assert.deepEqual(w!.t.errors, []);
	});

	it("drops the working folder's files when their switch is turned off", async () => {
		const ref = held(w!.client);
		const workFile = join(w!.work, "AGENTS.md");
		await paths(ref, (list) => list.includes(workFile), "the first read");
		const thing = await pisAgentsFiles();
		await w!.t.host.root(
			async (ctx) => {
				const edit = withTicks(await ctx.get(AgentsFilesKind.contract, { workspace: w!.pi, thing }), "edit")!;
				await edit.set({ workingFolder: false }, ctx);
			},
			context,
			{ principal: w!.anna },
		);
		const found = await paths(ref, (list) => !list.includes(workFile), "the working folder's file gone");
		assert.deepEqual(found, [w!.global], "only the global file left");
		assert.deepEqual(w!.t.errors, []);
	});

	it("follows the conversation to another folder", async () => {
		const ref = held(w!.client);
		await paths(ref, (list) => list.includes(join(w!.work, "AGENTS.md")), "the first read");
		const other = join(w!.folder, "other");
		await mkdir(other);
		await writeFile(join(other, "AGENTS.md"), "Use yarn.");
		const store = await w!.t.host.get(AgentStore, {}, context);
		const agentThing = (await store.agents.ofSession.page({ session: w!.session }, 1, context)).items[0]!.agentThing;
		await w!.t.host.root(
			async (ctx) => {
				const agent = await ctx.get(AgentKind.contract, { workspace: w!.session, thing: agentThing });
				const location = { machine: w!.machine, folder: ids.folder(other) };
				await withTicks(agent, "configure")!.moveLocation({ conversation: MAIN, location }, ctx);
			},
			context,
			{ principal: w!.anna },
		);
		const found = await paths(ref, (list) => list.includes(join(other, "AGENTS.md")), "the other folder's file");
		assert.ok(!found.includes(join(w!.work, "AGENTS.md")), "the first folder's file gone");
		assert.deepEqual(w!.t.errors, []);
	});

	it("follows a nearer AGENTS.md files thing made above the session", async () => {
		const ref = held(w!.client);
		const pis = await pisAgentsFiles();
		const workFile = join(w!.work, "AGENTS.md");
		const first = await readOf(ref, (read) => read.files.includes(workFile), "the first read");
		assert.equal(first.thing, pis, "Pi's thing gives the files");
		const nearer = await w!.t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						AgentsFilesKind,
						{
							workspace: w!.project,
							name: "Project's AGENTS.md files",
							input: { workingFolder: false },
							by: { kind: "person", person: w!.anna.person },
						},
						ctx,
					)
				).thing,
			context,
		);
		const read = await readOf(ref, (value) => value.thing === nearer, "the nearer thing's files");
		assert.deepEqual(read.files, [w!.global], "only the global file: the nearer thing's switch is off");
		assert.deepEqual(w!.t.errors, []);
	});

	it("refuses a person who has no access to the session", async () => {
		const leo = await person(w!.t, { name: "Leo" }, context);
		const ref = held(await w!.t.client(leo, context));
		const state = await until(ref.state, (value) => value.kind === "failed", within("Leo refused", context));
		assert.ok(state.kind === "failed" && state.cause.kind === "denied", "denied");
	});
});

describe("the prompt context's follow", () => {
	it("ends when its last holder lets go: no change listener is left", async () => {
		const loads = new AgentsLoads(new NodeExecutionEnv({ cwd: "/" }));
		const world = await harnessWorld(context, {
			settings: SETTINGS,
			facets: [{ name: "test.prompt-context", facet: defineFacet((host) => servePromptContext(host, loads)) }],
		});
		try {
			world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
			const ref = world.host.hold(PromptContext, { session: world.session, conversation: MAIN }, context);
			await until(ref.state, (state) => state.kind === "live", within("the prompt context live", context));
			await until(
				withTicks(ref, "read")!.agentsFiles,
				(value) => value.kind === "read",
				within("the first read", context),
			);
			assert.equal(loads.listening, 1, "one follow while held");
			ref.release();
			await eventually(
				() => loads.listening,
				(count) => count === 0,
			);
			assert.deepEqual(world.errors, []);
		} finally {
			await world.close(context);
			await loads.close();
		}
	});
});
