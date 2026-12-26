// The gate on a real server with real session workers (`testServer`) and the test model, whose script calls bash:
// a command the rules allow runs at once; one they ask about waits until the owner answers on its card or in their
// Inbox (yes: it runs; no or a decline: it is refused), also across a server restart, and runs once the rules allow it
// while it waits, its question withdrawn; one they deny never runs and raises nothing. A call a person was asked about
// never runs because the rules are gone: disabled, deleted, kept out of a closed session. An agent can't delete rules.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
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
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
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
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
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

it("keeps a session's own rules from its agent, which is Editor there", async () => {
	const session = await sessionScripting(
		callAnswer("codemode", {
			code: `const rows = await tools.pi__things__workspace__things({ kind: "acme__approvals__rules" });
const { thing } = rows.find((row) => row.from === "here");
return await tools.pi__things__workspace__remove({ thing });`,
		}),
	);
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		await makeThing(
			things,
			RulesKind,
			{ workspace: session, name: "Strict", input: { rules: "otherwise deny" }, by },
			ctx,
		);
	});
	assert.match(lastToolResult(await send(session)), /needs Admin of agents at/);
	await as(owner, async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: session, kind: RulesKind.name, from: "" });
		const { rows } = await until(list.list, (now) => now.rows.length === 2, within("both rules", ctx));
		assert.ok(
			rows.some((row) => row.from === null),
			"the session's own is still there",
		);
	});
});

/** What takes the rules from a session while its call waits, as the owner does it. */
const AWAY: Readonly<Record<string, (session: SessionId, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>>> = {
	disabled: async (session, ctx) =>
		(await ctx.get(Workspace, { workspace: session })).hideThing!({ thing: rules, shown: false }, ctx),
	deleted: async (_session, ctx) =>
		(await ctx.get(Workspace, { workspace: home })).removeThing!({ thing: rules }, ctx),
	"kept out of a closed session": async (session, ctx) => {
		const place = await ctx.get(Workspace, { workspace: session });
		// What the call needs stays: the machine, the coding tools and the model.
		for (const kind of [ThisDevice.name, CodingToolsKind.name, ModelProvider.name]) {
			const { list } = await ctx.get(ThingsList, { workspace: session, kind, from: "" });
			const { rows } = await until(list, (now) => now.rows.length > 0, within(kind, ctx));
			for (const { thing } of rows) await place.hideThing!({ thing, shown: true }, ctx);
		}
		await place.setShowsThings!({ shown: false }, ctx);
	},
};

for (const [how, take] of Object.entries(AWAY))
	for (const restarts of how.startsWith("kept") ? [false, true] : [false])
		it(`keeps a call it asked about waiting once the rules are ${how}${restarts ? ", across a restart" : ""}: only a yes runs it`, async () => {
			for (const allow of [true, false]) {
				if (!allow && how === "deleted") await rulesAgain();
				const file = `${allow ? "yes" : "no"}.txt`;
				const session = await sessionCalling(`touch ${file}`);
				send(session).catch(() => {});
				const request = await asked();
				await as(owner, (ctx) => take(session, ctx));
				if (restarts) t = await t.restart(context);
				// Longer than the worker takes to hear of it and to run the call.
				await as(owner, (ctx) => mainOf(session, ctx));
				await sleep(restarts ? 4000 : 1500);
				assert.equal(existsSync(join(folder, file)), false, "not run without an answer");
				assert.equal(await inboxCount(), 1, "still asked");
				await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow } }, ctx));
				const view = await answerIn(session);
				assert.equal(existsSync(join(folder, file)), allow);
				if (!allow) assert.match(lastToolResult(view), /declined to run this command/);
			}
		});

it("decides a waiting call by the rules once they are back", async () => {
	const session = await sessionCalling("touch back.txt");
	const answered = send(session);
	await asked();
	const show = (shown: boolean) =>
		as(owner, async (ctx) =>
			(await ctx.get(Workspace, { workspace: session })).hideThing!({ thing: rules, shown }, ctx),
		);
	await show(false);
	await sleep(1000);
	assert.equal(existsSync(join(folder, "back.txt")), false);
	await as(owner, async (ctx) => {
		const edit = withTicks(await ctx.get(RulesKind.contract, { workspace: home, thing: rules }), "edit")!;
		await edit.setRules({ rules: "allow touch *\n" }, ctx);
	});
	await show(true);
	await answered;
	assert.ok(existsSync(join(folder, "back.txt")));
	assert.equal(await inboxCount(), 0, "its question withdrawn");
});

it("lets every command run where there are no rules", async () => {
	await as(owner, async (ctx) => (await ctx.get(Workspace, { workspace: home })).removeThing!({ thing: rules }, ctx));
	await send(await sessionCalling("rm -f nothing && touch free.txt"));
	assert.ok(existsSync(join(folder, "free.txt")));
	assert.equal(await inboxCount(), 0);
});

/** Home's rules made again, for a second session after the first ones were deleted. */
async function rulesAgain(): Promise<void> {
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const input = { rules: RULES };
		rules = (await makeThing(things, RulesKind, { workspace: home, name: "Bash rules", input, by }, ctx)).thing;
	});
}

/** A session in Home whose model calls bash with `command`, then answers "Done.". */
function sessionCalling(command: string): Promise<SessionId> {
	return sessionScripting(callAnswer("bash", { command }));
}

/** A session in Home whose model gives `first`, then answers "Done.". */
async function sessionScripting(first: ReturnType<typeof callAnswer>): Promise<SessionId> {
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: [first, "Done."] }, context);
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
