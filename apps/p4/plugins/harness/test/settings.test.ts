// The session's settings in Durable (`settings.ts`, target §9): a new top-level conversation is made with the session's
// model as it is then, by name (its model-provider thing's id is its provider's), also before the provider is there; a
// subagent keeps its owner's copy, a fork its parent's; a conversation's own choices (model and thinking level,
// compaction) are written into its agent when they change; a changed session model reaches new conversations only;
// the root made before the first settings takes the session's model from them; a conversation works at its own
// location, else its owner's, else the session's.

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

/** The test's model-provider thing `provider-1` gives a provider under its id, with models `m1` and `m2`. */
const faux = fauxProvider({ provider: "provider-1", models: [{ id: "m1" }, { id: "m2" }] });
const CHOICE: ModelChoice = { provider: "provider-1", model: "m1", thinking: "high" };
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

/** Settings the test changes, the models (empty until `compose`), and a Durable harness on them. */
async function opened(initial: SessionSettings | undefined | null) {
	const state = { settings: initial, models: createModels() as Models };
	const settings = new ConversationSettings({
		settings: () => state.settings,
		models: () => state.models,
		durable: () => durable!,
	});
	durable = await Harness.open(
		new MemoryStorage(),
		{ models: () => state.models, registry: createRegistry(), conversationCreated: settings.created },
		context,
	);
	/** Composes the model provider's provider. */
	const compose = () => {
		const models = createModels();
		models.setProvider(faux.provider);
		state.models = models;
	};
	const agent = async (id: ConversationId) => {
		const found = await (await durable!.conversation(id, context))!.agent(context);
		return { model: found.model, thinking: found.thinkingLevel, compaction: found.compaction };
	};
	return { state, settings, compose, agent, durable };
}

/** Settings naming `model` for new top-level conversations, `conversations` of their own. */
const settingsOf = (model: ModelChoice | null, conversations: SessionSettings["conversations"] = new Map()) => ({
	model,
	location: MACHINE,
	conversations,
});

/** A subagent's conversation: owned by a task of the root conversation (the scheduler is paused: it never runs). */
async function subagentOf(harness: Harness): Promise<ConversationId> {
	return await harness.commit(async (tx) => {
		const taskId = await tx.createTask(OWNER, null, {
			ownership: { kind: "conversation" },
			conversationId: ROOT_CONVERSATION_ID,
		});
		return (await tx.createConversation({ ownership: { kind: "task", taskId } })).id;
	}, context);
}

describe("a new conversation", () => {
	it("is made with the session's model once the models have it, by name, its thinking level as chosen", async () => {
		const t = await opened(settingsOf(CHOICE));
		t.compose();
		const made = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		// pi-ai clamps the level to the model at each request: written as chosen.
		assert.deepEqual(await t.agent(made.id), {
			model: { provider: "provider-1", modelId: "m1" },
			thinking: "high",
			compaction: undefined,
		});
	});

	it("waits, unconfigured, while the models don't have the session's model, and takes it once they do", async () => {
		// Astra's must 2 (review round 4, D387): a model written before its provider offered it failed `no_model`.
		const t = await opened(settingsOf(CHOICE));
		const made = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		await t.settings.follow(context);
		assert.equal((await t.agent(made.id)).model, undefined);
		t.compose();
		await t.settings.follow(context);
		assert.deepEqual((await t.agent(made.id)).model, { provider: "provider-1", modelId: "m1" });
	});

	it("leaves a subagent its owner's copy of the agent, and a fork its parent's", async () => {
		const t = await opened(settingsOf(CHOICE));
		t.compose();
		const root = await t.durable.root(context);
		await root.configure({ model: { provider: "provider-1", modelId: "other" } }, context);
		const child = await subagentOf(t.durable);
		assert.equal((await t.agent(child)).model?.modelId, "other");
		await root.submit({ type: "input", content: "hi" }, context);
		const [entry] = (await root.entries({}, 1, undefined, context)).items;
		const fork = await root.fork(entry!.id, { ownership: { kind: "ownerless" } }, context);
		assert.equal((await t.agent(fork.id)).model?.modelId, "other");
	});

	it("is made without a model when nothing gives settings or the session chose none", async () => {
		for (const settings of [null, undefined, settingsOf(null)]) {
			const t = await opened(settings);
			t.compose();
			await t.durable.root(context);
			assert.equal((await t.agent(ROOT_CONVERSATION_ID)).model, undefined);
			await t.durable.close(context);
			durable = undefined;
		}
	});
});

describe("the session's model", () => {
	it("reaches the conversations made after it changes, never the ones made before that have a model", async () => {
		const t = await opened(settingsOf(CHOICE));
		t.compose();
		await t.durable.root(context);
		t.state.settings = settingsOf({ ...CHOICE, model: "m2" });
		await t.settings.follow(context);
		const later = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		assert.deepEqual(
			[(await t.agent(ROOT_CONVERSATION_ID)).model?.modelId, (await t.agent(later.id)).model?.modelId],
			["m1", "m2"],
		);
	});

	it("is given to a root without a model whenever it changes: the first settings, none then one, a contributor added", async () => {
		// Opus's B1, B2 and Astra's backlog 1 (review round 4): only the first settings reached the model-less root.
		for (const first of [undefined, null, settingsOf(null)]) {
			const t = await opened(first);
			t.compose();
			await t.durable.root(context);
			await t.settings.follow(context);
			assert.equal((await t.agent(ROOT_CONVERSATION_ID)).model, undefined);
			t.state.settings = settingsOf(CHOICE);
			await t.settings.follow(context);
			assert.deepEqual((await t.agent(ROOT_CONVERSATION_ID)).model, { provider: "provider-1", modelId: "m1" });
			await t.durable.close(context);
			durable = undefined;
		}
		const kept = await opened(undefined);
		kept.compose();
		const root = await kept.durable.root(context);
		await root.configure({ model: { provider: "provider-1", modelId: "own" } }, context);
		kept.state.settings = settingsOf(CHOICE);
		await kept.settings.follow(context);
		assert.equal((await kept.agent(ROOT_CONVERSATION_ID)).model?.modelId, "own");
	});
});

describe("a conversation's own choice", () => {
	it("is written into its agent when it changes, and only then: model, thinking level, compaction", async () => {
		const t = await opened(settingsOf(null));
		t.compose();
		await t.durable.root(context);
		const child = await subagentOf(t.durable);
		const compaction = { reserveTokens: 1000, keepRecentTokens: 2000 };
		const entry = { model: { ...CHOICE, model: "m2", thinking: "low" as const }, compaction };
		t.state.settings = settingsOf(null, new Map([[String(child), entry]]));
		await t.settings.follow(context);
		assert.deepEqual(await t.agent(child), {
			model: { provider: "provider-1", modelId: "m2" },
			thinking: "low",
			compaction,
		});
		// A change made in Durable stays while the entry is the same object (nothing written for it)...
		const owned = (await t.durable.conversation(child, context))!;
		await owned.configure({ thinkingLevel: "high" }, context);
		t.state.settings = settingsOf(null, new Map([[String(child), entry]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).thinking, "high");
		// And while a new entry carries the same choices (its location moved): only what changed is written.
		const moved = { ...entry, location: { machine: "this-device", folder: "/moved" } };
		t.state.settings = settingsOf(null, new Map([[String(child), moved]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).thinking, "high");
		// An entry without a model of its own, or gone, leaves the agent's model.
		t.state.settings = settingsOf(null, new Map([[String(child), { model: null }]]));
		await t.settings.follow(context);
		t.state.settings = settingsOf(null);
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).model?.modelId, "m2");
	});

	it("returns a conversation to the run settings when its own compaction goes", async () => {
		// Opus's S1 (review round 4): a compaction once set stayed for good.
		const t = await opened(settingsOf(null));
		const root = await t.durable.root(context);
		const compaction = { reserveTokens: 1000, keepRecentTokens: 2000 };
		t.state.settings = settingsOf(null, new Map([["1", { compaction }]]));
		await t.settings.follow(context);
		assert.deepEqual((await t.agent(root.id)).compaction, compaction);
		t.state.settings = settingsOf(null, new Map([["1", { location: null }]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(root.id)).compaction, undefined);
	});

	it("waits while the models don't have its model, keeping the agent's, and is written once they do", async () => {
		const t = await opened(settingsOf(null));
		const root = await t.durable.root(context);
		await root.configure({ model: { provider: "provider-1", modelId: "m1" } }, context);
		t.state.settings = settingsOf(null, new Map([["1", { model: { ...CHOICE, model: "m2" } }]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(root.id)).model?.modelId, "m1");
		t.compose();
		await t.settings.follow(context);
		assert.equal((await t.agent(root.id)).model?.modelId, "m2");
	});

	it("is applied, for the startup's wait, once the follower wrote what the settings and models allow", async () => {
		const t = await opened(undefined);
		await t.durable.root(context);
		let applied = false;
		const waiting = t.settings.applied(context).then(() => {
			applied = true;
		});
		await t.settings.follow(context);
		await settled();
		assert.equal(applied, false, "settings not known yet");
		t.state.settings = settingsOf(CHOICE);
		await settled();
		assert.equal(applied, false, "settings known, not followed yet");
		await t.settings.follow(context);
		await waiting;
		// A choice the models don't offer doesn't hold it up; one they do, not written yet, does.
		t.compose();
		const again = t.settings.applied(context);
		let done = false;
		void again.then(() => {
			done = true;
		});
		await settled();
		assert.equal(done, false);
		await t.settings.follow(context);
		await again;
	});

	it("walks nothing for the same conversations map", async () => {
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
		await t.settings.follow(context);
		reads = 0;
		t.state.settings = { model: null, location: MACHINE, conversations };
		await t.settings.follow(context);
		assert.equal(reads, 0);
	});
});

describe("a conversation's location", () => {
	it("is its own, else its owner conversation's, else the session's; null: nowhere", async () => {
		const t = await opened(settingsOf(null));
		await t.durable.root(context);
		const child = await subagentOf(t.durable);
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

/** Lets pending microtasks and one macrotask turn run. */
const settled = () => new Promise((resolve) => setImmediate(resolve));
