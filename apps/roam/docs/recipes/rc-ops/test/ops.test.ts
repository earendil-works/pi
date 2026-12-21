// Driving Pi Roam from outside a kind, on a real server (`testServer`) with the test model provider: server code sets a
// place up (a project, a document, a session); each person acts through their own reference
// over a link signed in as them (a role given and removed, a role on one thing, invite, move and remove, archive and
// restore, a session's input and transcript); a secret kept for a thing; the backup given a target.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type CallerKey,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	INVITE_PATH,
	idOf,
	MovePreview,
	type PiRoamPrincipal,
	type SessionId,
	type ThingOrWorkspaceId,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { callerKey, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { setUpHome, startSession } from "../setup.ts";

let t: TestServer;
/** The folder the projects work in (the sessions start there). */
let folder: FolderPath;
let owner: PagePerson;
let ann: PagePerson;
let home: WorkspaceId;
let document: DocumentId;
let session: SessionId;
/** The caller key of `session`'s agents (their worker's principal). */
let agents: CallerKey;

// Every case gets its own server, and its own place on it.
beforeEach(async () => {
	folder = ids.folder(await mkdtemp(join(tmpdir(), "pi-roam-recipe-ops-")));
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	// People come from sign-ins; a test makes them with `person` and names the machine's owner with `owner`.
	owner = await machineOwner(t, context);
	ann = await person(t, { name: "Ann" }, context);
	({ home, document } = await asServer(async (ctx) =>
		setUpHome(await ctx.get(Things, {}), { owner: owner.person, folder }, ctx),
	));
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: ["Hello, Ann."] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	session = await asServer(async (ctx) =>
		startSession(await ctx.get(Things, {}), { workspace: home, name: "Errands", owner: owner.person, model }, ctx),
	);
	agents = callerKey({ kind: "worker", session });
});

afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

/** Runs `fn` as trusted server code. */
function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

/** Runs `fn` as `who`, over a link signed in as them: what their page or a script of theirs does. */
async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}

/** The ticks a principal (its `callerKey`) has on `thing` in `workspace` now; none: not let in. */
function ticksOf(
	workspace: WorkspaceId,
	thing: ThingOrWorkspaceId,
	callerKey: CallerKey,
): Promise<readonly string[] | undefined> {
	return asServer(
		async (ctx) => (await (await ctx.get(Things, {})).answerOf({ workspace, thing, callerKey }, ctx))?.ticks,
	);
}

describe("a place from server code", () => {
	it("makes Home for the owner with a document its sessions' agents write", async () => {
		assert.deepEqual(await ticksOf(home, document, callerKey(owner)), ["read", "write"]);
		// It comes down into the session: its own agents, Editors there, get at most Participant on it (enough to write).
		assert.deepEqual(await ticksOf(session, document, agents), ["read", "write"]);
	});
});

describe("people", () => {
	const ANN = () => ({ kind: "person", person: ann.person }) as const;

	it("gives Ann a role in Home, and removes it", async () => {
		await as(owner, async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
			await share.setRole({ party: ANN(), role: "editor" }, ctx);
		});
		assert.deepEqual(await ticksOf(home, document, callerKey(ann)), ["read", "write"]);
		await as(owner, async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
			await share.unsetRole({ party: ANN() }, ctx);
		});
		assert.equal(await ticksOf(home, document, callerKey(ann)), undefined);
	});

	it("gives Ann a role on the document alone", async () => {
		await as(owner, async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
			await share.setRole({ party: ANN(), role: "viewer", thing: document }, ctx);
		});
		assert.deepEqual(await ticksOf(home, document, callerKey(ann)), ["read"]);
	});

	it("invites by a link whose secret is only in its fragment", async () => {
		const { url } = await as(owner, async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
			return share.invite({ note: "for Bo", role: "editor", uses: 1 }, ctx);
		});
		assert.match(url, new RegExp(`^${INVITE_PATH}#.+`)); // the sign-in plugin's invite page
	});
});

describe("move, remove and archive", () => {
	let work: WorkspaceId;
	beforeEach(async () => {
		work = await asServer(async (ctx) => {
			const by = { kind: "person", person: owner.person } as const;
			return (
				await makeWorkspace(
					await ctx.get(Things, {}),
					Project,
					{ workspace: home, name: "Work", input: { folder }, by },
					ctx,
				)
			).workspace;
		});
	});

	it("moves a thing below in one commit, and deletes it", async () => {
		const { thing: list } = await as(owner, async (ctx) => {
			const make = withTicks(await ctx.get(Workspace, { workspace: home }), "make")!;
			return make.makeThing({ kind: DocumentKind.name, name: "To do", input: {} }, ctx);
		});
		await as(owner, async (ctx) => {
			const move = withTicks(await ctx.get(Workspace, { workspace: work }), "move")!; // Move here and at `from`
			await move.moveThing({ thing: list, from: home }, ctx); // gone from Home, living in Work
			await move.removeThing({ thing: list }, ctx); // removing is deleting: every thing lives in one place
		});
		assert.equal(await ticksOf(work, list, callerKey(owner)), undefined);
	});

	it("moves Work under another workspace, after a report of what stops coming down", async () => {
		const away = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: owner.person } as const;
			const pi = await things.pi({}, ctx);
			return (await makeWorkspace(things, Project, { workspace: pi, name: "Away", input: { folder }, by }, ctx))
				.workspace;
		});
		const parent = await as(owner, async (ctx) => {
			// The report, live while held (Move on the parent); nothing written.
			const preview = await ctx.get(MovePreview, { parent: home, workspace: work, to: away });
			// What comes down from Home now and won't below Away: the document and the model provider.
			assert.deepEqual(preview.report.value.things.map(({ name }) => name).sort(), ["Faux", "Groceries"]);
			const move = withTicks(await ctx.get(Workspace, { workspace: home }), "move")!; // Move on the parent, and at `to`
			await move.moveWorkspace({ workspace: work, to: away }, ctx); // one commit, with everything below it
			const info = (await ctx.get(Workspace, { workspace: work })).info.value;
			return info.present ? info.parent : undefined;
		});
		assert.equal(parent, away);
	});

	it("archives Work with everything in it, and restores it", async () => {
		const archive = (archived: boolean) =>
			as(owner, async (ctx) => {
				const move = withTicks(await ctx.get(Workspace, { workspace: home }), "move")!; // Move on the parent
				return move.archiveWorkspace({ workspace: work, archived }, ctx);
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
			const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
			// A Participant sends to the agents in the sessions there.
			await share.setRole({ party: { kind: "person", person: ann.person }, role: "participant" }, ctx);
		});
		const answer = await as(ann, async (ctx) => {
			// The session's main conversation is its agent thing's `main` (A: the one thing of its kind living in it).
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
			const feed = await ctx.get(AgentConversation, { session, conversation: main });
			// A new id per input: a retry with the same id is taken once.
			await withTicks(feed, "send")!.submit({ parts: ["Hi!"], whenBusy: "steer", requestId: uuidv7() }, ctx);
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
			const token = await secrets.put({ thing: document, value: new TextEncoder().encode("sk-123") }, ctx);
			// Keep `token` in your plugin's store, never the value; read it back only for as long as the callback runs.
			const value = await withSecret(
				secrets,
				{ thing: document, token },
				(bytes) => new TextDecoder().decode(bytes),
				ctx,
			);
			assert.equal(value, "sk-123");
			await secrets.remove({ thing: document, token }, ctx);
			await assert.rejects(secrets.get({ thing: document, token }, ctx));
		});
	});
});

describe("the backup", () => {
	it("is given a folder on this device as its target by the owner", async () => {
		const folder = await mkdtemp(join(tmpdir(), "pi-roam-recipe-backup-"));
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
