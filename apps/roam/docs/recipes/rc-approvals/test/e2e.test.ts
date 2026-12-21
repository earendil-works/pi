// The gate on a real server with real session workers (`testServer`) and the test model, whose script calls bash:
// a command the rules allow runs at once; one they ask about waits until the owner answers on its card or in their
// Inbox (yes: it runs; no or a decline: it is refused), also across a server restart, and runs once the rules allow it
// while it waits, its question withdrawn; one they deny never runs and raises nothing.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { RulesKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const RULES = "allow echo *\nask touch *\ndeny rm *\notherwise ask\n";

let t: TestServer;
let folder: FolderPath;
let owner: PagePerson;
let home: WorkspaceId;
let rules: ThingId;

beforeEach(async () => {
	folder = ids.folder(await mkdtemp(join(tmpdir(), "approvals-e2e-")));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	home = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi = await things.pi({}, ctx);
		const { workspace } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Home", input: { folder }, by },
			ctx,
		);
		// The rules for every session in Home.
		const made = await makeThing(
			things,
			RulesKind,
			{ workspace, name: "Bash rules", input: { rules: RULES }, by },
			ctx,
		);
		rules = made.thing;
		return workspace;
	});
});

afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

it("runs a command the rules allow without asking", async () => {
	const session = await sessionCalling("echo hello > allowed.txt");
	await send(session);
	assert.ok(existsSync(join(folder, "allowed.txt")));
	assert.equal(await inboxCount(), 0);
});

it("runs a command the rules ask about once the owner says yes", async () => {
	const session = await sessionCalling("touch approved.txt");
	const answered = send(session);
	const request = await asked();
	assert.equal(existsSync(join(folder, "approved.txt")), false, "parked until answered");
	assert.equal(await cardIn(session), request, "its card in the conversation, under the parked call");
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	const view = await answered;
	assert.ok(existsSync(join(folder, "approved.txt")));
	// `notice: false`: the parked call learned the answer itself; no status entry starts another turn.
	assert.ok(!view.entries.some((entry) => entry.kind === "pi.things.request-status"), "no status entry");
});

it("refuses a command the rules ask about once the owner declines", async () => {
	const session = await sessionCalling("touch declined.txt");
	const answered = send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	const view = await answered;
	assert.equal(existsSync(join(folder, "declined.txt")), false);
	assert.match(lastToolResult(view), /declined to run this command/);
});

it("refuses a command the owner answers no", async () => {
	const session = await sessionCalling("touch refused.txt");
	const answered = send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: false } }, ctx));
	const view = await answered;
	assert.equal(existsSync(join(folder, "refused.txt")), false);
	assert.match(lastToolResult(view), /declined to run this command/);
});

it("runs a parked command once the rules allow it, and withdraws the question it no longer needs", async () => {
	const session = await sessionCalling("touch relaxed.txt");
	const answered = send(session);
	await asked();
	await as(owner, async (ctx) => {
		const edit = withTicks(await ctx.get(RulesKind.contract, { workspace: home, thing: rules }), "edit")!;
		await edit.setRules({ rules: "allow touch *\notherwise ask\n" }, ctx);
	});
	await answered;
	assert.ok(existsSync(join(folder, "relaxed.txt")));
	assert.equal(await inboxCount(), 0, "no one is asked about a command the rules decided");
});

it("runs a parked command answered after the server restarted", async () => {
	const session = await sessionCalling("touch after-restart.txt");
	// The answer is awaited after the restart: the server it waited on stops.
	send(session).catch(() => {});
	const request = await asked();
	t = await t.restart(context);
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
	await answerIn(session);
	assert.ok(existsSync(join(folder, "after-restart.txt")));
});

it("refuses a command the rules deny, asking nobody", async () => {
	const session = await sessionCalling("rm -f anything");
	const view = await send(session);
	assert.match(lastToolResult(view), /The bash rules refuse this command \(deny rm \*\)/);
	assert.equal(await inboxCount(), 0);
});

/** A session in Home whose model calls bash with `command`, then answers "Done.". */
async function sessionCalling(command: string): Promise<SessionId> {
	const provider = await testModelProvider(
		t,
		{ workspace: home, by: owner, script: [callAnswer("bash", { command }), "Done."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: home, name: "Errands", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
}

/** Sends the owner's input to `session` and waits for the agent's answer; the conversation's window then. */
async function send(session: SessionId): Promise<ConversationView> {
	await as(owner, async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return answerIn(session);
}

/** Waits for the agent's answer in `session`'s main conversation; the conversation's window then. */
function answerIn(session: SessionId): Promise<ConversationView> {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		return (await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx)))!;
	}) as Promise<ConversationView>;
}

/** `session`'s main conversation, as the caller of `ctx` holds it. */
async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The request of the card placed in `session`'s main conversation: waits for it. */
function cardIn(session: SessionId) {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const card = (view: unknown) =>
			(view as ConversationView | null)?.entries.find((entry) => entry.kind === "pi.things.request");
		const view = await until(read.view, (now) => card(now) !== undefined, within("the request's card", ctx));
		return (card(view)?.data as { request: string }).request;
	});
}

/** The approval request the owner is asked to answer: waits for it in their Inbox. */
function asked() {
	return as(owner, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) return row.request;
				await until(inbox.revision, (now) => now !== revision, within("the approval request", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
}

/** How many requests the owner may answer now. */
function inboxCount() {
	return as(owner, async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
}

/** Whether a conversation's window holds the agent's final answer. */
function answered(view: ConversationView | null): boolean {
	return view?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === "Done.") ?? false;
}

/** The text of the window's last tool result. */
function lastToolResult(view: ConversationView): string {
	const results = view.entries.filter((entry) => entry.kind === "pi.tool-result");
	const message = (results.at(-1) as EntryRecord | undefined)?.model?.[0];
	if (message?.role !== "toolResult") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}
