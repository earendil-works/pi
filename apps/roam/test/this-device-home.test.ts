// This device's folders in its own spelling, end to end on Pi Roam's real server and a real worker, on whatever system
// runs it (`/home/…` here, `C:\Users\…` on Windows, where it is the check that Pi Roam works there): a session that
// names no folder works in a new scratch folder on This device as the machine spells it; one made at a folder typed
// another way (`C:/…/sub/` on Windows) works at the folder as the machine spells it, the same `===` folder a move there
// names; a session made in a folder below it has its agent's tools work there (a relative `read` finds the file); Files
// at the home lists, reads and completes what is there, every path as the machine spells it.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	appendedPath,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	pathParts,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files, FolderListing } from "@earendil-works/pi-roam/v1/files";
import type { LocationInput, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, scratchRootOf } from "@earendil-works/pi-roam/v1/server/environments";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";

/** This machine's system, as its paths are spelled. */
const SYSTEM = process.platform === "win32" ? "windows" : "posix";

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
/** This device's thing. */
let device: MachineId;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = (await thingsStore(t.host, context)).pi;
	device = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		return (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
	}, context);
});

afterEach(() => t?.close(context));

/** Makes a session in Pi as the owner, with `input` (a model, a folder), as the start screen's make does. */
function made({ model, location }: { model?: ModelChoice; location?: LocationInput }): Promise<SessionId> {
	return t.host.root(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = {
			...(model === undefined ? {} : { model }),
			...(location === undefined ? {} : { location: { kind: "folder", location } as const }),
		};
		const session = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "S", input, by },
			ctx,
		);
		return sessionOf(session.workspace);
	}, context);
}

/** Runs `fn` as the owner, over a link signed in as them, as their page does. */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}

/** Session `session`'s agent thing, held as the owner in `ctx`. */
async function agentOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
	return ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
}

/** This device's scratch root, as its host spells it. */
async function scratchRoot(): Promise<string> {
	const keep = (await t.host.registry(MachineConnections, context)).value;
	const host = await keep.reach(device, ThisDevice.name, context);
	assert.ok(host !== undefined, "This device reached");
	return scratchRootOf(host);
}

describe("a session on This device", () => {
	it("that names no folder works in a new scratch folder on This device, spelled as the machine spells it", async () => {
		assert.equal(pathParts(t.home)?.rules.system, SYSTEM, `the home ${t.home} in this system's spelling`);
		const session = await made({});
		const location = await asOwner(async (ctx) => {
			const agent = await agentOf(session, ctx);
			return until(agent.location, (at) => at !== undefined, within("the session's location", ctx));
		});
		assert.deepEqual(location, { machine: device, folder: appendedPath(await scratchRoot(), session) });
	});

	it("at a folder typed another way works where the machine spells it, the same folder a move there names", async () => {
		const placed = join(t.home, "WebShop");
		await mkdir(placed);
		// Typed as a person or an agent may: on Windows with `/`, another case and a trailing `/` (`C:/…/webshop/`);
		// elsewhere, where case is the name, with a `.` and a trailing `/`.
		const typed = SYSTEM === "windows" ? `${t.home.replaceAll("\\", "/")}/webshop/` : `${t.home}/./WebShop/`;
		const session = await made({ location: { machine: device, folder: typed } });
		const location = await asOwner(async (ctx) => {
			const agent = await agentOf(session, ctx);
			return until(agent.location, (at) => at !== undefined && at !== null, within("the session's location", ctx));
		});
		assert.deepEqual(location, { machine: device, folder: placed }, "stored as the machine spells it");
		const moved = await asOwner(async (ctx) => {
			const agent = await agentOf(session, ctx);
			return withTicks(agent, "configure")!.moveLocation({ location: { machine: device, folder: typed } }, ctx);
		});
		assert.equal(moved?.folder, location?.folder, "the same folder, `===`");
	});

	it("made in a folder below the home has its agent's tools work there: a relative read finds the file", async () => {
		const folder = join(t.home, "webshop") as FolderPath;
		await mkdir(folder);
		await writeFile(join(folder, "note.txt"), "hello from the webshop");
		const script = [callAnswer("read", { path: "note.txt" }), "Read it."];
		const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const session = await made({ model, location: { machine: device, folder } });
		const entries = await asOwner(async (ctx) => {
			const agent = await agentOf(session, ctx);
			const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
			const feed = await ctx.get(AgentConversation, { session, conversation: main });
			await withTicks(feed, "send")!.submit(
				{ parts: ["Read the note."], whenBusy: "steer", requestId: uuidv7() },
				ctx,
			);
			const read = withTicks(feed, "read")!;
			// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
			const of = (view: unknown) => ((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[];
			const said = (all: readonly EntryRecord[]) => texts(all, "assistant").includes("Read it.");
			return of(await until(read.view, (view) => said(of(view)), within("the agent's answer", ctx)));
		});
		assert.deepEqual(texts(entries, "toolResult"), ["hello from the webshop"]);
	});
});

describe("Files at This device's home", () => {
	it("lists, reads and completes what is there, every path as the machine spells it", async () => {
		await mkdir(join(t.home, "src"));
		await writeFile(join(t.home, "src", "app.ts"), "export {};\n");
		await asOwner(async (ctx) => {
			const files = await ctx.get(Files, { workspace: pi, machine: device });
			assert.deepEqual(await until(files.home, (home) => home !== undefined, within("the home", ctx)), {
				kind: "found",
				home: t.home,
				scratch: await scratchRoot(),
			});
			const src = join(t.home, "src");
			const listing = await ctx.get(FolderListing, {
				workspace: pi,
				machine: device,
				path: t.home,
				folders: false,
				hidden: true,
				screen: "s1",
			});
			const listed = await until(listing.entries, (rows) => rows !== undefined, within("the listing", ctx));
			const read = await until(listing.status, (status) => status?.kind === "read", within("the read", ctx));
			assert.deepEqual(read, { kind: "read", count: 1 });
			assert.deepEqual(
				listed.rows.map(({ name, path, kind }) => [name, path, kind]),
				[["src", src, "directory"]],
			);
			const app = join(src, "app.ts");
			assert.deepEqual(await files.read({ path: app }, ctx), { kind: "text", text: "export {};\n", size: 11 });
			assert.equal((await files.info({ path: app }, ctx)).kind, "file");
			const completed = await files.complete({ folder: src, prefix: "ap" }, ctx);
			assert.deepEqual(completed.entries, [{ name: "app.ts", kind: "file" }]);
			// Astra B, round 1: a folder typed in another spelling completes as the machine's (on Windows and macOS its
			// case too: `C:/…/SRC/`), so the chips' paths and keys are one folder's.
			const typed = [`${t.home}/./src//`, ...(process.platform === "linux" ? [] : [`${t.home}/SRC/`])];
			for (const folder of typed)
				assert.equal((await files.complete({ folder, prefix: "ap" }, ctx)).folder, src, folder);
		});
	});
});

/** The texts of `entries`' messages of `role` (an assistant's answers, the tool results), in order. */
function texts(entries: readonly EntryRecord[], role: "assistant" | "toolResult"): string[] {
	return entries.flatMap((entry) => {
		const message = entry.model?.[0];
		if (message?.role !== role) return [];
		const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
		return text === "" ? [] : [text];
	});
}
