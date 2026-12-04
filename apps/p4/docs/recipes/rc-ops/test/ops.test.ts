// Driving p4 from outside a kind, on a real server (`testServer`) with the test model provider: server code sets a
// place up (a plain workspace, a notebook, a session); each person acts through their own reference over a link signed
// in as them (put in, invite, take out, ticks, link and move, archive and restore, a session's input and transcript);
// a secret kept for a thing; the backup given a target.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	AgentConversation,
	BackupKind,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	FileVaultKind,
	MAIN_CONVERSATION,
	NotesKind,
	type P4Principal,
	Plain,
	ThisDevice,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { callerKey, makeWorkspace, OneThing, Secrets, Things, withSecret } from "@earendil-works/p4/v1/server";
import { TEST_MODEL_PROVIDER, type TestServer, testModelProvider, testServer } from "@earendil-works/p4/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/web";
import { ThingsStore } from "../../../../plugins/things/contract.server.ts";
import { within } from "../../../../test/until.ts";
import { setUpHome, startSession } from "../setup.ts";

/** A person, as a link signs in. */
type Person = Extract<P4Principal, { kind: "person" }>;

/** Who the test's own people are made by. */
const BY = { kind: "plugin", plugin: "test" } as const;

let t: TestServer;
let owner: Person;
let ann: Person;
let home: string;
let notebook: string;
let session: string;
/** The caller key of `session`'s agents (their worker's principal). */
let agents: string;

// Every case gets its own server, and its own place on it.
beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	// People come from sign-ins. The built-in plugins' tests make them in the things plugin's own store (internal, no
	// contract); a third-party test has no public way to make a person yet.
	const store = await t.host.get(ThingsStore, {}, context);
	const machineOwner = await store.machineOwner({}, context);
	owner = { kind: "person", id: machineOwner.person, name: machineOwner.name };
	ann = { kind: "person", id: await store.createPerson({ name: "Ann", madeBy: BY }, context), name: "Ann" };
	({ home, notebook } = await asServer(async (ctx) => setUpHome(await ctx.get(Things, {}), owner.id, ctx)));
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: ["Hello, Ann."] }, context);
	const model = { provider, model: "faux-1", thinking: "off" } as const;
	session = await asServer(async (ctx) =>
		startSession(await ctx.get(Things, {}), { workspace: home, name: "Errands", owner: owner.id, model }, ctx),
	);
	agents = callerKey({ kind: "worker", session });
});

afterEach(() => t?.close(context));

/** Runs `fn` as trusted server code. */
function asServer<T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

/** Runs `fn` as `person`, over a link signed in as them: what their page or a script of theirs does. */
async function as<T>(person: Person, fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return (await t.client(person, context)).root(fn, context);
}

/** The ticks `caller` (a principal's `callerKey`) has on `thing` in `workspace` now; none: not let in. */
function ticksOf(workspace: string, thing: string, caller: string): Promise<readonly string[] | undefined> {
	return asServer(
		async (ctx) => (await (await ctx.get(Things, {})).answerOf({ workspace, thing, caller }, ctx))?.ticks,
	);
}

describe("a place from server code", () => {
	it("makes Home for the owner with a notebook the agents only read", async () => {
		assert.deepEqual(await ticksOf(home, notebook, callerKey(owner)), ["read", "write"]);
		assert.deepEqual(await ticksOf(session, notebook, agents), ["read"]); // it comes down into the session
	});
});

describe("people", () => {
	it("puts Ann in, and takes her out", async () => {
		const ANN = { kind: "person", person: ann.id } as const;
		await as(owner, async (ctx) => {
			const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
			await manage.putIn({ party: ANN }, ctx);
		});
		assert.deepEqual(await ticksOf(home, notebook, callerKey(ann)), ["read", "write"]);
		await as(owner, async (ctx) => {
			const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
			await manage.takeOut({ party: ANN }, ctx);
		});
		assert.equal(await ticksOf(home, notebook, callerKey(ann)), undefined);
	});

	it("invites by a link whose secret is only in its fragment", async () => {
		const { url } = await as(owner, async (ctx) => {
			const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
			return manage.invite({ note: "for Bo", role: "member", uses: "one" }, ctx);
		});
		assert.match(url, /^\/_p4\/sign-in\/invite\/#.+/);
	});
});

describe("ticks", () => {
	it("gives the agents Write on the notebook, and takes it back", async () => {
		const setWrite = (value: "given" | "none") =>
			as(owner, async (ctx) => {
				const ticks = withTicks(await ctx.get(Workspace, { workspace: home }), "manageTicks")!;
				await ticks.setTick({ thing: notebook, party: { kind: "agents" }, tick: "write", value }, ctx);
			});
		await setWrite("given");
		assert.deepEqual(await ticksOf(session, notebook, agents), ["read", "write"]);
		await setWrite("none");
		assert.deepEqual(await ticksOf(session, notebook, agents), ["read"]);
	});
});

describe("link, unlink and move", () => {
	let work: string;
	beforeEach(async () => {
		work = await asServer(async (ctx) => {
			const by = { kind: "person", person: owner.id } as const;
			return (
				await makeWorkspace(await ctx.get(Things, {}), Plain, { workspace: home, name: "Work", input: {}, by }, ctx)
			).workspace;
		});
	});

	it("links a thing from above here too, then unlinks that link", async () => {
		const unlinked = await as(owner, async (ctx) => {
			const link = withTicks(await ctx.get(Workspace, { workspace: work }), "link")!;
			await link.linkThing({ thing: notebook }, ctx); // linked in Home, above: now here too
			return link.unlinkThing({ thing: notebook }, ctx); // Home's link stays: only this one goes
		});
		assert.deepEqual(unlinked, { kind: "removed" });
		assert.deepEqual(await ticksOf(home, notebook, callerKey(owner)), ["read", "write"]);
	});

	it("moves a thing below in one commit, and deletes it with its last link", async () => {
		const { thing: list } = await as(owner, async (ctx) => {
			const make = withTicks(await ctx.get(Workspace, { workspace: home }), "make")!;
			return make.makeThing({ kind: NotesKind.name, name: "To do", input: {} }, ctx);
		});
		const unlinked = await as(owner, async (ctx) => {
			const link = withTicks(await ctx.get(Workspace, { workspace: work }), "link")!;
			await link.moveThing({ thing: list, from: home }, ctx); // gone from Home, linked in Work
			return link.unlinkThing({ thing: list }, ctx); // its last link: the thing is deleted
		});
		assert.deepEqual(unlinked, { kind: "deleted" });
	});

	it("moves Work under another workspace, after a report of what stops coming down", async () => {
		const away = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: owner.id } as const;
			const pi = await things.pi({}, ctx);
			return (await makeWorkspace(things, Plain, { workspace: pi, name: "Away", input: {}, by }, ctx)).workspace;
		});
		const parent = await as(owner, async (ctx) => {
			const link = withTicks(await ctx.get(Workspace, { workspace: home }), "link")!; // Link on the parent, and at `to`
			const report = await link.moveReport({ workspace: work, to: away }, ctx); // nothing written
			// What comes down from Home now and won't below Away: the notebook and the model provider.
			assert.deepEqual(report.things.map(({ name }) => name).sort(), ["Faux", "Groceries"]);
			await link.moveWorkspace({ workspace: work, to: away }, ctx); // one commit, with everything below it
			const info = (await ctx.get(Workspace, { workspace: work })).info.value;
			return info.present ? info.parent : undefined;
		});
		assert.equal(parent, away);
	});

	it("archives Work with everything in it, and restores it", async () => {
		const archive = (archived: boolean) =>
			as(owner, async (ctx) => {
				const link = withTicks(await ctx.get(Workspace, { workspace: home }), "link")!; // Link on the parent
				return link.archiveWorkspace({ workspace: work, archived }, ctx);
			});
		const archivedNow = () =>
			asServer(
				async (ctx) => (await (await ctx.get(Things, {})).archivedOf({ workspaces: [work] }, ctx))[0]?.archived,
			);
		await archive(true);
		assert.equal(await archivedNow(), true);
		await archive(false);
		assert.equal(await archivedNow(), false);
	});
});

describe("a session", () => {
	it("takes Ann's input and answers; she reads the answer in its transcript", async () => {
		await as(owner, async (ctx) => {
			const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
			await manage.putIn({ party: { kind: "person", person: ann.id } }, ctx); // Ann gets Send there by default
		});
		const answer = await as(ann, async (ctx) => {
			const feed = await ctx.get(AgentConversation, { session, conversation: MAIN_CONVERSATION });
			// A random id per input: a retry with the same id is taken once.
			await withTicks(feed, "send")!.submit({ text: "Hi!", requestId: randomUUID() }, ctx);
			const read = withTicks(feed, "read")!;
			// The feed's `view` and entries are Durable's shapes, sent as `unknown()` (no schema): typed here as Durable's.
			await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx));
			const { items } = await read.entries({ limit: 20, order: "descending" }, ctx);
			return textOf((items as EntryRecord[]).find((entry) => entry.kind === "pi.assistant"));
		});
		assert.equal(answer, "Hello, Ann.");
	});
});

/** Whether a conversation's window holds an answer. */
function answered(view: ConversationView | null): boolean {
	return view?.entries.some((entry) => entry.kind === "pi.assistant") ?? false;
}

/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord | undefined): string | undefined {
	const message = entry?.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

describe("a secret", () => {
	it("keeps a value for a thing: read in a callback, gone once removed", async () => {
		await asServer(async (ctx) => {
			// Pi's file vault, a `one` thing, is made when its kind registers: a put before it is refused.
			const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
			await until(vault, (id) => id !== "", within("the file vault", ctx));
			const secrets = await ctx.get(Secrets, {});
			const { token } = await secrets.put({ thing: notebook, value: new TextEncoder().encode("sk-123") }, ctx);
			// Keep `token` in your plugin's store, never the value; read it back only for as long as the callback runs.
			const value = await withSecret(
				secrets,
				{ thing: notebook, token },
				(bytes) => new TextDecoder().decode(bytes),
				ctx,
			);
			assert.equal(value, "sk-123");
			await secrets.remove({ thing: notebook, token }, ctx);
			await assert.rejects(secrets.get({ thing: notebook, token }, ctx));
		});
	});
});

describe("the backup", () => {
	it("is given a folder on this device as its target by the owner", async () => {
		const folder = await mkdtemp(join(tmpdir(), "p4-recipe-backup-"));
		try {
			const [pi, machine, backup] = await asServer(async (ctx) => [
				await (await ctx.get(Things, {})).pi({}, ctx),
				await until(
					(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
					(id) => id !== "",
					within("This device", ctx),
				),
				await until(
					(await ctx.get(OneThing, { kind: BackupKind.name })).thing,
					(id) => id !== "",
					within("the backup", ctx),
				),
			]);
			const target = await as(owner, async (ctx) => {
				const manage = withTicks(await ctx.get(BackupKind.contract, { workspace: pi, thing: backup }), "manage")!;
				await manage.setTarget({ type: "folder", settings: { machine, path: folder } }, ctx); // opened once, or refused
				return until(manage.target, (chosen) => chosen !== null, within("the target", ctx));
			});
			assert.deepEqual([target?.type, target?.settings], ["folder", { machine, path: folder }]);
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	});
});
