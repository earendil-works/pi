// The session's settings applied to its conversations (`settings.ts`, target §9): a new top-level conversation starts on
// the session's model, a subagent keeps its owner's copy; a conversation's own choice is followed when it changes; a
// login whose provider isn't composed yet, or settings not known yet, leave the conversation pending until they are;
// a conversation works at its own location, else its owner's, else the session's.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ModelChoice } from "@earendil-works/p4/v1";
import {
	type ConversationId,
	createModels,
	createRegistry,
	fauxProvider,
	type Models,
	ROOT_CONVERSATION_ID,
	type SessionSettings,
} from "@earendil-works/p4/v1/worker";
import { defineTask, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { ConversationSettings } from "../settings.ts";

/** The test's login `login-1` gives provider `faux~1` with model `m1`. */
const faux = fauxProvider({ provider: "faux~1", models: [{ id: "m1", reasoning: true }] });
const CHOICE: ModelChoice = { login: "login-1", model: "m1", thinking: "high" };
const MACHINE = { machine: "this-device", folder: "/work" };

/** A subagent's owner task (never run here). */
const OWNER = defineTask<null, { phase: "run" }, null>({
	name: "test.owner",
	version: 1,
	initial: () => ({ phase: "run" }),
	phases: { run: async () => {} },
	abort: async () => {},
});

let durable: Harness | undefined;

afterEach(async () => {
	await durable?.close(context);
	durable = undefined;
});

/** Settings the test changes, providers it composes, and a Durable harness on them. */
async function opened(initial: SessionSettings | undefined | null) {
	const state = { settings: initial, providers: new Map<string, string>(), models: createModels() as Models };
	const settings = new ConversationSettings({
		settings: () => state.settings,
		models: () => state.models,
		providerOf: (login) => state.providers.get(login),
		durable: () => durable!,
	});
	durable = await Harness.open(
		new MemoryStorage(),
		{ models: () => state.models, registry: createRegistry(), conversationCreated: settings.created },
		context,
	);
	/** Composes the login's provider. */
	const compose = () => {
		const models = createModels();
		models.setProvider(faux.provider);
		state.models = models;
		state.providers.set("login-1", "faux~1");
	};
	const model = async (id: ConversationId) => {
		const agent = await (await durable!.conversation(id, context))!.agent(context);
		return { model: agent.model, thinking: agent.thinkingLevel };
	};
	return { state, settings, compose, model, durable };
}

/** Settings naming `model` for new top-level conversations, `conversations` of their own. */
const settingsOf = (model: ModelChoice | null, conversations: SessionSettings["conversations"] = new Map()) => ({
	model,
	location: MACHINE,
	conversations,
});

describe("a conversation's start", () => {
	it("starts a top-level conversation on the session's model, its login's provider composed", async () => {
		const t = await opened(settingsOf(CHOICE));
		t.compose();
		await t.durable.root(context);
		assert.deepEqual(await t.model(ROOT_CONVERSATION_ID), {
			model: { provider: "faux~1", modelId: "m1" },
			thinking: "high",
		});
	});

	it("configures a conversation started before its login's provider composed, or before the settings were known", async () => {
		const early = await opened(settingsOf(CHOICE));
		await early.durable.root(context);
		assert.equal((await early.model(ROOT_CONVERSATION_ID)).model, undefined);
		early.compose();
		await early.settings.follow(context);
		assert.deepEqual((await early.model(ROOT_CONVERSATION_ID)).model, { provider: "faux~1", modelId: "m1" });
		await early.durable.close(context);
		const unknown = await opened(undefined);
		unknown.compose();
		await unknown.durable.root(context);
		unknown.state.settings = settingsOf(CHOICE);
		await unknown.settings.follow(context);
		assert.deepEqual((await unknown.model(ROOT_CONVERSATION_ID)).model, { provider: "faux~1", modelId: "m1" });
	});

	it("leaves a conversation without a model when nothing gives settings or the session chose none", async () => {
		const t = await opened(null);
		t.compose();
		await t.durable.root(context);
		await t.settings.follow(context);
		assert.equal((await t.model(ROOT_CONVERSATION_ID)).model, undefined);
	});
});

describe("a conversation's own choice", () => {
	it("is followed when its entry changes, and only then", async () => {
		const t = await opened(settingsOf(null));
		t.compose();
		const root = await t.durable.root(context);
		const entry = { model: { ...CHOICE, thinking: "low" as const } };
		t.state.settings = settingsOf(null, new Map([["1", entry]]));
		await t.settings.follow(context);
		assert.deepEqual(await t.model(ROOT_CONVERSATION_ID), {
			model: { provider: "faux~1", modelId: "m1" },
			thinking: "low",
		});
		// A change made in Durable stays while the entry is the same object.
		await root.configure({ thinkingLevel: "high" }, context);
		t.state.settings = settingsOf(CHOICE, new Map([["1", entry]]));
		await t.settings.follow(context);
		assert.equal((await t.model(ROOT_CONVERSATION_ID)).thinking, "high");
		t.state.settings = settingsOf(null, new Map([["1", { model: null }]]));
		await t.settings.follow(context);
		assert.equal((await t.model(ROOT_CONVERSATION_ID)).model, undefined);
	});
});

describe("a conversation's location", () => {
	it("is its own, else its owner conversation's, else the session's; null: nowhere", async () => {
		const t = await opened(settingsOf(null));
		await t.durable.root(context);
		// A subagent's conversation: owned by a task of the root conversation (the scheduler is paused: it never runs).
		const child = await t.durable.commit(async (tx) => {
			const taskId = await tx.createTask(OWNER, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
			});
			return (await tx.createConversation({ ownership: { kind: "task", taskId } })).id;
		}, context);
		assert.deepEqual(await t.settings.location(child, context), MACHINE);
		const own = { machine: "this-device", folder: "/own" };
		t.state.settings = settingsOf(null, new Map([["1", { location: own }]]));
		assert.deepEqual(await t.settings.location(child, context), own);
		t.state.settings = settingsOf(null, new Map([[String(child), { location: null }]]));
		assert.equal(await t.settings.location(child, context), undefined);
		t.state.settings = null;
		assert.equal(await t.settings.location(ROOT_CONVERSATION_ID, context), undefined);
	});
});
