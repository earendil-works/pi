// The session's settings applied to its conversations (`settings.ts`, target §9): a new top-level conversation starts on
// the session's model, a subagent keeps its owner's copy; a conversation's own choice is followed when it changes; a
// login whose provider isn't composed yet, or settings not known yet, leave the conversation pending until they are;
// a conversation works at its own location, else its owner's, else the session's.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { defineDoc, defineTask, Harness, MemoryStorage, type Storage } from "@earendil-works/pi-durable";
import { openNodeJsonlStorage } from "@earendil-works/pi-durable/storage/jsonl/node";
import { ConversationSettings } from "../settings.ts";

/** The test's login `login-1` gives provider `faux~1` with model `m1`. */
const faux = fauxProvider({ provider: "faux~1", models: [{ id: "m1", reasoning: true }] });
const CHOICE: ModelChoice = { login: "login-1", model: "m1", thinking: "high" };
const MACHINE = { machine: "this-device", folder: "/work" };

/** The harness's stored starts, read as the store has them (`settings.ts` keeps its definition to itself). */
const STARTS = defineDoc<{ conversations: number[] }>({
	kind: "harness.starts",
	version: 1,
	scope: "session",
	initial: () => ({ conversations: [] }),
	checkpointWhen: () => true,
});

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

/** Settings the test changes, providers it composes, and a Durable harness on them (on `storage`, a fresh one else). */
async function opened(initial: SessionSettings | undefined | null, storage: Storage = new MemoryStorage()) {
	const state = { settings: initial, providers: new Map<string, string>(), models: createModels() as Models };
	const settings = new ConversationSettings(
		{
			settings: () => state.settings,
			models: () => state.models,
			providerOf: (login) => state.providers.get(login),
			durable: () => durable!,
		},
		context,
	);
	durable = await Harness.open(
		storage,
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
		await early.settings.follow();
		assert.deepEqual((await early.model(ROOT_CONVERSATION_ID)).model, { provider: "faux~1", modelId: "m1" });
		await early.durable.close(context);
		const unknown = await opened(undefined);
		unknown.compose();
		await unknown.durable.root(context);
		unknown.state.settings = settingsOf(CHOICE);
		await unknown.settings.follow();
		assert.deepEqual((await unknown.model(ROOT_CONVERSATION_ID)).model, { provider: "faux~1", modelId: "m1" });
	});

	it("leaves a subagent its owner's copy of the agent, and a fork its parent's", async () => {
		const t = await opened(settingsOf(CHOICE));
		t.compose();
		const root = await t.durable.root(context);
		await root.configure({ thinkingLevel: "low" }, context);
		const child = await t.durable.commit(async (tx) => {
			const taskId = await tx.createTask(OWNER, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
			});
			return (await tx.createConversation({ ownership: { kind: "task", taskId } })).id;
		}, context);
		assert.equal((await t.model(child)).thinking, "low");
		await root.submit({ type: "input", content: "hi" }, context);
		const [entry] = (await root.entries({}, 1, undefined, context)).items;
		const fork = await root.fork(entry!.id, { ownership: { kind: "ownerless" } }, context);
		assert.equal((await t.model(fork.id)).thinking, "low");
	});

	it("leaves a conversation without a model when nothing gives settings or the session chose none", async () => {
		const t = await opened(null);
		t.compose();
		await t.durable.root(context);
		await t.settings.follow();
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
		await t.settings.follow();
		assert.deepEqual(await t.model(ROOT_CONVERSATION_ID), {
			model: { provider: "faux~1", modelId: "m1" },
			thinking: "low",
		});
		// A change made in Durable stays while the entry is the same object.
		await root.configure({ thinkingLevel: "high" }, context);
		t.state.settings = settingsOf(CHOICE, new Map([["1", entry]]));
		await t.settings.follow();
		assert.equal((await t.model(ROOT_CONVERSATION_ID)).thinking, "high");
		t.state.settings = settingsOf(null, new Map([["1", { model: null }]]));
		await t.settings.follow();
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

describe("the drain", () => {
	it("applies follows in order: a newer entry asked for during a commit wins", async () => {
		const t = await opened(settingsOf(null));
		t.compose();
		await t.durable.root(context);
		const child = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const pick = (thinking: "low" | "high") => ({ model: { ...CHOICE, thinking } });
		t.state.settings = settingsOf(
			null,
			new Map([
				["1", pick("low")],
				[String(child.id), pick("low")],
			]),
		);
		const first = t.settings.follow();
		t.state.settings = settingsOf(null, new Map([[String(child.id), pick("high")]]));
		const second = t.settings.follow();
		await Promise.all([first, second]);
		assert.equal((await t.model(child.id)).thinking, "high");
	});

	it("applies an entry again after its commit failed", async () => {
		const t = await opened(settingsOf(null));
		t.compose();
		await t.durable.root(context);
		const real = t.durable;
		let fail = true;
		const failing = new ConversationSettings(
			{
				settings: () => t.state.settings,
				models: () => t.state.models,
				providerOf: (login) => t.state.providers.get(login),
				// The settings commit and read stored starts only.
				durable: () =>
					({
						snapshot: real.snapshot.bind(real),
						commit: (...args: Parameters<Harness["commit"]>) => {
							if (!fail) return real.commit(...args);
							fail = false;
							return Promise.reject(new Error("transient"));
						},
					}) as unknown as Harness,
			},
			context,
		);
		t.state.settings = settingsOf(null, new Map([["1", { model: CHOICE }]]));
		await assert.rejects(failing.follow(), /transient/);
		await failing.follow();
		assert.equal((await t.model(ROOT_CONVERSATION_ID)).model?.modelId, "m1");
	});

	it("drops an own choice waiting for its provider once its entry goes", async () => {
		const t = await opened(settingsOf(null));
		await t.durable.root(context);
		t.state.settings = settingsOf(null, new Map([["1", { model: CHOICE }]]));
		await t.settings.follow();
		t.state.settings = settingsOf(null);
		await t.settings.follow();
		t.compose();
		await t.settings.follow();
		assert.equal((await t.model(ROOT_CONVERSATION_ID)).model, undefined);
	});

	it("configures an own choice once its login's provider composes", async () => {
		const t = await opened(settingsOf(null));
		await t.durable.root(context);
		t.state.settings = settingsOf(null, new Map([["1", { model: CHOICE }]]));
		await t.settings.follow();
		assert.equal((await t.model(ROOT_CONVERSATION_ID)).model, undefined);
		t.compose();
		await t.settings.follow();
		assert.deepEqual((await t.model(ROOT_CONVERSATION_ID)).model, { provider: "faux~1", modelId: "m1" });
	});

	it("reads the stored starts again only when the settings or the models changed", async () => {
		const t = await opened(settingsOf(CHOICE));
		await t.durable.root(context);
		const real = t.durable;
		let reads = 0;
		const counting = new ConversationSettings(
			{
				settings: () => t.state.settings,
				models: () => t.state.models,
				providerOf: (login) => t.state.providers.get(login),
				// The settings commit and read stored starts only.
				durable: () =>
					({
						commit: real.commit.bind(real),
						snapshot: (...args: Parameters<Harness["snapshot"]>) => {
							reads++;
							return real.snapshot(...args);
						},
					}) as unknown as Harness,
			},
			context,
		);
		await counting.follow();
		await counting.follow();
		assert.equal(reads, 1);
		t.compose();
		await counting.follow();
		assert.deepEqual((await t.model(ROOT_CONVERSATION_ID)).model, { provider: "faux~1", modelId: "m1" });
	});

	it("walks nothing for the same conversations, session model and models", async () => {
		let reads = 0;
		class Counted<K, V> extends Map<K, V> {
			override *[Symbol.iterator](): MapIterator<[K, V]> {
				for (const row of super[Symbol.iterator]()) {
					reads++;
					yield row;
				}
			}
		}
		const conversations = new Counted(Array.from({ length: 512 }, (_, i) => [String(i + 2), { location: null }]));
		const t = await opened({ model: null, location: null, conversations });
		await t.durable.root(context);
		await t.settings.follow();
		reads = 0;
		t.state.settings = { model: null, location: MACHINE, conversations };
		await t.settings.follow();
		assert.equal(reads, 0);
	});
});

describe("a stored start", () => {
	it("survives a restart while its login gives no provider, and is configured once one does", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-harness-starts-"));
		try {
			const before = await opened(settingsOf(CHOICE), await openNodeJsonlStorage(dir, context));
			await before.durable.root(context);
			assert.equal((await before.model(ROOT_CONVERSATION_ID)).model, undefined);
			await before.durable.close(context);
			const after = await opened(settingsOf(CHOICE), await openNodeJsonlStorage(dir, context));
			after.compose();
			await after.durable.root(context);
			await after.settings.follow();
			assert.deepEqual((await after.model(ROOT_CONVERSATION_ID)).model, { provider: "faux~1", modelId: "m1" });
		} finally {
			await durable?.close(context);
			durable = undefined;
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("is not stored by a creation that rolls back", async () => {
		const t = await opened(settingsOf(CHOICE));
		await t.durable.root(context);
		await t.durable.commit(async (tx) => {
			(await tx.doc(STARTS)).conversations.length = 0;
		}, context);
		await assert.rejects(
			t.durable.commit(async (tx) => {
				await tx.createConversation({ ownership: { kind: "ownerless" } });
				throw new Error("rolled back");
			}, context),
			/rolled back/,
		);
		assert.deepEqual((await t.durable.snapshot(STARTS, context))?.conversations, []);
	});
});
