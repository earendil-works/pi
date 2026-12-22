// A subagent's model on a real server and worker (target §9, "Subagents"): a spawn on a model the session's model
// providers offer but the session never used runs it at the first try (A's row names it, so the worker fetches its
// definition, and the spawn submits once ready); a model they don't offer is refused by A, nothing registered; after a
// restart the new worker defines a subagent's own model again from A's row, and the subagent answers on it; one spawned
// without a model stays on main's model at its spawn once main moved on and the worker restarted.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonObject,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
import type { ConversationView, EntryRecord, LiveState } from "@earendil-works/pi-roam/v1/web";

let t: TestServer;
let owner: PagePerson;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
});

afterEach(() => t?.close(context));

/**
 * A session in Pi on model provider "Main"'s `faux-1`, answering `main(other)` (each request of a conversation answers
 * the entry its count of answers names, the last repeated), and a second model provider, `other`, answering `script`:
 * the session's agents are offered both, and use only "Main"'s.
 */
async function sessionWith(main: (other: ProviderId) => readonly string[], script: readonly string[]) {
	const pi = (await thingsStore(t.host, context)).pi;
	const by = owner;
	const other = await testModelProvider(t, { workspace: pi, by, script, name: "Other" }, context);
	const first = await testModelProvider(t, { workspace: pi, by, script: main(other), name: "Main" }, context);
	const model = { provider: first, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await t.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "Spawner", input: { model }, by: { kind: "person", person: owner.person } },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
	return { session, other };
}

/** Runs `fn` as the owner (the session's maker: its Admin), over a link signed in as them. */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}

/** Session `session`'s agent thing (A), held as the owner in `ctx`. */
async function agentOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
	return ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
}

/** Sends `text` to conversation `conversation` of `session` (its main one when none is named), as the owner. */
async function send(session: SessionId, text: string, conversation?: ConversationKey): Promise<void> {
	await asOwner(async (ctx) => {
		const agent = await agentOf(session, ctx);
		const to = conversation ?? (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		const feed = await ctx.get(AgentConversation, { session, conversation: to });
		await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
}

/** Subagent `name`'s conversation in `session`, once A lists it. */
function subagent(session: SessionId, name: string): Promise<ConversationKey> {
	return asOwner(async (ctx) => {
		const agent = await agentOf(session, ctx);
		const { rows } = await until(
			agent.conversations,
			(list) => list.rows.some((row) => row.name === name),
			within(`subagent ${name}`, ctx),
		);
		return rows.find((row) => row.name === name)!.conversation;
	});
}

/**
 * Conversation `conversation`'s entries once `done` holds for them (its live window: a few entries here); fails as soon
 * as its run failed instead (no entry says so, and nothing more would come).
 */
function entriesOnce(
	session: SessionId,
	conversation: ConversationKey | undefined,
	done: (entries: readonly EntryRecord[]) => boolean,
	what: string,
): Promise<readonly EntryRecord[]> {
	return asOwner(async (ctx) => {
		const agent = await agentOf(session, ctx);
		const key = conversation ?? (await until(agent.main, (main) => main !== null, within("A's main", ctx)))!;
		const read = withTicks(await ctx.get(AgentConversation, { session, conversation: key }), "read")!;
		// The feed's view is Durable's shape, sent as `unknown()`: typed here as Durable's.
		const entries = (view: unknown) => ((view as ConversationView | null)?.entries ?? []) as readonly EntryRecord[];
		const failure = (view: unknown) =>
			((view as ConversationView | null)?.docs["pi.live"] as Readonly<LiveState> | undefined)?.runFailure;
		const view = await until(read.view, (now) => done(entries(now)) || failure(now) !== undefined, within(what, ctx));
		assert.equal(failure(view)?.reason, undefined, `${what}: its run failed`);
		return entries(view);
	});
}

/** The answers in `entries`: each assistant message's model and text. */
function answers(entries: readonly EntryRecord[]): { model: string; text: string }[] {
	return entries.flatMap((entry) => {
		const message = entry.model?.[0];
		if (message?.role !== "assistant") return [];
		const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
		return text === "" ? [] : [{ model: message.model, text }];
	});
}

/** The spawn the main agent's script calls: subagent `name` on `other`'s `model`. */
function spawnOn(name: string, other: ProviderId, model: string): string {
	return spawnWith({ name, task: "Review the diff", model: { provider: other, model, thinking: "off" } });
}

/** A spawn with `args`, as the main agent's script calls it. */
function spawnWith(args: JsonObject): string {
	return callAnswer("codemode", { code: `return await tools.pi__subagents__tools__spawn(${JSON.stringify(args)});` });
}

/** Switches `session`'s main conversation to `model`, as the owner. */
async function switchMain(session: SessionId, model: ModelChoice): Promise<void> {
	await asOwner(async (ctx) => {
		const agent = await agentOf(session, ctx);
		const conversation = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		await withTicks(agent, "configure")!.setModel({ conversation, model }, ctx);
	});
}

describe("a subagent's model", () => {
	it("a model the session's providers offer and the session never used runs at the first try", async () => {
		const { session } = await sessionWith(
			(other) => [spawnOn("reviewer", other, "faux-thinking"), "Spawned.", "Noted."],
			["Reviewed."],
		);
		await send(session, "spawn a reviewer");
		const reviewer = await subagent(session, "reviewer");
		const said = await entriesOnce(session, reviewer, (all) => answers(all).length > 0, "the reviewer's answer");
		assert.deepEqual(answers(said), [{ model: "faux-thinking", text: "Reviewed." }], "on the model asked for");
		const main = await entriesOnce(
			session,
			undefined,
			(all) => answers(all).some(({ text }) => text === "Spawned."),
			"the spawn's turn",
		);
		assert.equal(toolErrors(main).length, 0, "the spawn was not refused");
	});

	it("a model the session's providers don't offer is refused by A: nothing registered", async () => {
		const { session } = await sessionWith(
			(other) => [spawnOn("reviewer", other, "faux-none"), "Refused."],
			["Ran anyway."],
		);
		await send(session, "spawn a reviewer");
		const main = await entriesOnce(
			session,
			undefined,
			(all) => answers(all).some(({ text }) => text === "Refused."),
			"the refused spawn's turn",
		);
		assert.match(toolErrors(main).join(), /model faux-none of .* is not offered to session/);
		const registered = await asOwner(
			async (ctx) => (await until((await agentOf(session, ctx)).settings, () => true, ctx)).rows,
		);
		assert.equal(
			registered.some(({ name }) => name === "reviewer"),
			false,
			"nothing registered",
		);
	});

	it("after a restart, the new worker defines a subagent's own model from A's row: it answers on it", async () => {
		const { session } = await sessionWith(
			(other) => [spawnOn("reviewer", other, "faux-thinking"), "Spawned.", "Noted."],
			["Reviewed.", "Reviewed again."],
		);
		await send(session, "spawn a reviewer");
		const reviewer = await subagent(session, "reviewer");
		await entriesOnce(session, reviewer, (all) => answers(all).length > 0, "the reviewer's first answer");
		t = await t.restart(context);
		await send(session, "Look again.", reviewer);
		const said = await entriesOnce(session, reviewer, (all) => answers(all).length > 1, "the reviewer's next answer");
		assert.deepEqual(
			answers(said).at(-1),
			{ model: "faux-thinking", text: "Reviewed again." },
			"on its own model after the restart",
		);
	});

	// https://github.com/earendil-works/pi/issues/13510
	it("left out is main's at the spawn, kept once main runs on another and the worker restarted", async () => {
		// The subagent makes the spawn's call too (its script is main's), refused.
		const { session, other } = await sessionWith(
			() => [spawnWith({ name: "reviewer", task: "Review the diff" }), "Answered."],
			["On the other model."],
		);
		await send(session, "spawn a reviewer");
		const reviewer = await subagent(session, "reviewer");
		await entriesOnce(session, reviewer, (all) => answers(all).length > 0, "the reviewer's first answer");
		await switchMain(session, { provider: other, model: ids.model("faux-thinking"), thinking: "off" });
		t = await t.restart(context);
		await send(session, "Look again.", reviewer);
		const said = await entriesOnce(session, reviewer, (all) => answers(all).length > 1, "its next answer");
		assert.deepEqual(
			answers(said).map(({ model }) => model),
			["faux-1", "faux-1"],
			"on main's model at the spawn, before and after",
		);
	});
});

/** The texts of the failed tool results in `entries`. */
function toolErrors(entries: readonly EntryRecord[]): string[] {
	return entries.flatMap((entry) => {
		const message = entry.model?.[0];
		if (message?.role !== "toolResult" || !message.isError) return [];
		return [message.content.map((part) => (part.type === "text" ? part.text : "")).join("")];
	});
}
