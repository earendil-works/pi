// The session's settings in Durable (`settings.ts`, target §9): a new top-level conversation is made with the session's
// model as it is then, by name (its model-provider thing's id is its provider's), once the models have it; a subagent
// keeps its owner's copy, a fork its parent's; a conversation's own choices (model and thinking level, compaction) are
// written into its agent when they change, a model once the models have it, each follow from the settings and models
// it started with; a compaction cleared while the worker was down is written at its first follow; a changed session
// model reaches new conversations only, and a root without a model; a conversation works at its own location, else its
// owner's, else the session's; where each conversation works now (`locationsOf`); an extension the registry replaced
// since the last selection and follow is let go (GC).

import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { defineExtension, defineTask, defineTool, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
	AgentDoc,
	type ConversationId,
	createModels,
	createRegistry,
	fauxProvider,
	type Models,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { obj } from "@earendil-works/pi-schema";
import { collected } from "../../../test/until.ts";
import { conversationKey, type ModelChoice } from "../contract.ts";
import type { KnownSettings } from "../contract.worker.ts";
import { ConversationSettings, locationsOf } from "../settings.ts";

/** The test's model-provider thing `provider-1` gives a provider under its id, with models `m1` and `m2`. */
const faux = fauxProvider({ provider: "provider-1", models: [{ id: "m1" }, { id: "m2" }] });
const CHOICE: ModelChoice = {
	provider: ids.thing("provider-1", ModelProvider),
	model: ids.model("m1"),
	thinking: "high",
};
const MACHINE = { machine: ids.thing("this-device", Machine), folder: ids.folder("/work") };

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

/** A stand-in for the harness's code-mode extension (its name is what an allowlist's change unselects). */
const CODEMODE = defineExtension({ name: "test.codemode" });

/** Settings the test changes, the models (empty until `compose`), and a Durable harness on them. */
async function opened(initial: KnownSettings | undefined | null) {
	const state = { settings: initial, models: createModels() as Models };
	const registry = createRegistry();
	const settings = new ConversationSettings({
		settings: () => state.settings,
		models: () => state.models,
		installed: () => registry.snapshot(),
		codemode: () => CODEMODE,
		registry,
		durable: () => durable!,
	});
	durable = await Harness.open(
		new MemoryStorage(),
		{ models: () => state.models, registry, conversationCreated: settings.created },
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
	/** The names of the tools conversation `id` may call now (Durable's enabled tools, after its filter). */
	const enabled = async (id: ConversationId) =>
		(await (await durable!.conversation(id, context))!.agent(context)).callable.map(({ name }) => name).sort();
	return { state, settings, compose, agent, enabled, registry, durable };
}

/** Settings naming `model` for new top-level conversations, `conversations` of their own. */
const settingsOf = (
	model: ModelChoice | null,
	conversations: KnownSettings["conversations"] = new Map(),
): KnownSettings => ({
	known: true,
	ended: false,
	main: ids.conversation("1"),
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
		// The held provider clamps the level to the model as it sends a request: written as chosen.
		assert.deepEqual(await t.agent(made.id), {
			model: { provider: "provider-1", modelId: "m1" },
			thinking: "high",
			compaction: undefined,
		});
	});

	it("waits, unconfigured, while the models don't have the session's model, and takes it once they do", async () => {
		// Astra's must 2 (review round 4): a model written before its provider offered it failed `no_model`.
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
		t.state.settings = settingsOf({ ...CHOICE, model: ids.model("m2") });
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
	it("is written into its agent from its entry, which a direct change in Durable doesn't outlast: model, thinking level, compaction", async () => {
		const t = await opened(settingsOf(null));
		t.compose();
		await t.durable.root(context);
		const child = await subagentOf(t.durable);
		const compaction = { reserveTokens: 1000, keepRecentTokens: 2000 };
		const entry = { model: { ...CHOICE, model: ids.model("m2"), thinking: "low" as const }, compaction };
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), entry]]));
		await t.settings.follow(context);
		assert.deepEqual(await t.agent(child), {
			model: { provider: "provider-1", modelId: "m2" },
			thinking: "low",
			compaction,
		});
		// A change made in Durable stays while the entries and the models are those of the last follow (nothing walked)...
		const owned = (await t.durable.conversation(child, context))!;
		await owned.configure({ thinkingLevel: "high" }, context);
		t.state.settings = {
			...t.state.settings,
			location: { machine: ids.thing("this-device", Machine), folder: ids.folder("/elsewhere") },
		};
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).thinking, "high");
		// ...and goes once the entry is walked again: the conversation follows its entry (its location moved here).
		const moved = {
			...entry,
			location: { machine: ids.thing("this-device", Machine), folder: ids.folder("/moved") },
		};
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), moved]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).thinking, "low");
		// An entry without a model of its own, or gone, leaves the agent's model.
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), { model: null }]]));
		await t.settings.follow(context);
		t.state.settings = settingsOf(null);
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).model?.modelId, "m2");
	});

	it("is its owner's agent's model while its entry's is null", async () => {
		const t = await opened(settingsOf(null));
		t.compose();
		const root = await t.durable.root(context);
		const child = await subagentOf(t.durable);
		await root.configure({ model: { provider: "provider-1", modelId: "m2" }, thinkingLevel: "low" }, context);
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), { model: null }]]));
		await t.settings.follow(context);
		const { model, thinking } = await t.agent(child);
		assert.deepEqual([model?.modelId, thinking], ["m2", "low"], "the owner's model for a null row");
	});

	it("returns a conversation to the run settings when its own compaction is cleared (null); an absent one leaves it", async () => {
		// Opus's S1 (review round 4): a compaction once set stayed for good. The row clears it with an explicit `null`.
		const t = await opened(settingsOf(null));
		const root = await t.durable.root(context);
		const compaction = { reserveTokens: 1000, keepRecentTokens: 2000 };
		t.state.settings = settingsOf(null, new Map([[ROOT_CONVERSATION, { compaction }]]));
		await t.settings.follow(context);
		assert.deepEqual((await t.agent(root.id)).compaction, compaction);
		t.state.settings = settingsOf(null, new Map([[ROOT_CONVERSATION, { location: null }]]));
		await t.settings.follow(context);
		assert.deepEqual((await t.agent(root.id)).compaction, compaction);
		t.state.settings = settingsOf(null, new Map([[ROOT_CONVERSATION, { location: null, compaction: null }]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(root.id)).compaction, undefined);
	});

	it("waits while the models don't have its model, keeping the agent's, and is written once they do", async () => {
		const t = await opened(settingsOf(null));
		const root = await t.durable.root(context);
		await root.configure({ model: { provider: "provider-1", modelId: "m1" } }, context);
		t.state.settings = settingsOf(
			null,
			new Map([[ROOT_CONVERSATION, { model: { ...CHOICE, model: ids.model("m2") } }]]),
		);
		await t.settings.follow(context);
		assert.equal((await t.agent(root.id)).model?.modelId, "m1");
		t.compose();
		await t.settings.follow(context);
		assert.equal((await t.agent(root.id)).model?.modelId, "m2");
	});

	it("keeps the model a new conversation waits for when its first entry carries no model (a location only)", async () => {
		// Astra's must 3 (review round 5): a move dropped the model the conversation was made with.
		const t = await opened(settingsOf(CHOICE));
		await t.durable.root(context);
		await t.settings.follow(context);
		const made = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const moved = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const entry = { location: MACHINE };
		t.state.settings = settingsOf(
			CHOICE,
			new Map([
				[conversationKey(made.id), entry],
				[conversationKey(moved.id), entry],
			]),
		);
		await t.settings.follow(context);
		// An entry gone that had no model leaves the waiting model too.
		t.state.settings = settingsOf(CHOICE, new Map([[conversationKey(made.id), entry]]));
		await t.settings.follow(context);
		t.compose();
		await t.settings.follow(context);
		assert.equal((await t.agent(made.id)).model?.modelId, "m1");
		assert.equal((await t.agent(moved.id)).model?.modelId, "m1");
	});

	it("applies a compaction cleared while the worker was down; an absent one leaves a subagent's inherited one", async () => {
		// Astra's must 4 (review round 5): at a worker's first follow, the clear it never saw was ignored.
		const t = await opened(undefined);
		const root = await t.durable.root(context);
		const compaction = { reserveTokens: 512, keepRecentTokens: 1000 };
		// What the last worker wrote: the root's own compaction, copied into its subagent.
		await root.configure({ compaction }, context);
		const child = await subagentOf(t.durable);
		assert.deepEqual((await t.agent(child)).compaction, compaction);
		t.state.settings = settingsOf(
			null,
			new Map([
				[ROOT_CONVERSATION, { compaction: null }],
				[conversationKey(child), { location: MACHINE }],
			]),
		);
		await t.settings.follow(context);
		assert.equal((await t.agent(root.id)).compaction, undefined);
		assert.deepEqual((await t.agent(child)).compaction, compaction);
	});

	for (const offered of [false, true])
		it(`stops writing once its settings or models are superseded: a choice withdrawn ${offered ? "after" : "before"} it was offered is never written`, async () => {
			// Astra's must 2 of review round 5 (withdrawn before offered) and must 1 of round 6 (withdrawn after, with its
			// definition): a follow held up behind another write wrote what a newer row and newer models no longer had.
			const t = await opened(settingsOf(null));
			if (offered) t.compose();
			const root = await t.durable.root(context);
			await root.configure({ model: { provider: "provider-1", modelId: "m1" } }, context);
			const other = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
			const compaction = { reserveTokens: 512, keepRecentTokens: 1000 };
			t.state.settings = settingsOf(
				null,
				new Map([
					[ROOT_CONVERSATION, { model: { ...CHOICE, model: ids.model("m2") } }],
					[conversationKey(other.id), { compaction }],
				]),
			);
			// The follow's first write (the other conversation's compaction) waits behind another commit until released.
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const commit = t.durable.commit.bind(t.durable);
			let gate = true;
			mock.method(t.durable, "commit", async (...args: Parameters<Harness["commit"]>) => {
				if (gate) {
					gate = false;
					entered.resolve();
					await release.promise;
				}
				return commit(...args);
			});
			try {
				const following = t.settings.follow(context);
				await entered.promise;
				// A newer row without the root's choice, and newer models: with it (it arrives) or without (withdrawn).
				t.state.settings = settingsOf(null, new Map([[conversationKey(other.id), { compaction }]]));
				if (offered) t.state.models = createModels();
				else t.compose();
				release.resolve();
				await following;
				assert.equal((await t.agent(root.id)).model?.modelId, "m1");
				assert.equal((await t.agent(other.id)).compaction, undefined, "the stopped follow wrote nothing");
				// The next follow reconciles from the new pair: the other conversation's compaction, no root model.
				await t.settings.follow(context);
				assert.equal((await t.agent(root.id)).model?.modelId, "m1");
				assert.deepEqual((await t.agent(other.id)).compaction, compaction);
			} finally {
				mock.restoreAll();
			}
		});

	it("clears a live conversation's compaction when its entry's field goes from absent to null", async () => {
		// Astra's must 2 (review round 6): a live subagent's clear waited for a restart.
		const t = await opened(settingsOf(null));
		const root = await t.durable.root(context);
		const compaction = { reserveTokens: 512, keepRecentTokens: 1000 };
		await root.configure({ compaction }, context);
		const child = await subagentOf(t.durable);
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), { location: MACHINE }]]));
		await t.settings.follow(context);
		assert.deepEqual((await t.agent(child)).compaction, compaction, "an absent field leaves the inherited one");
		// Also beside an own model that is written.
		t.compose();
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), { location: MACHINE, model: CHOICE }]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).model?.modelId, "m1");
		assert.deepEqual((await t.agent(child)).compaction, compaction, "an absent field beside a model");
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), { location: MACHINE, compaction: null }]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).compaction, undefined);
		// The entry is what it follows: a compaction set in Durable meanwhile is cleared again when the entry is walked.
		const owned = (await t.durable.conversation(child, context))!;
		await owned.configure({ compaction }, context);
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), { location: null, compaction: null }]]));
		await t.settings.follow(context);
		assert.equal((await t.agent(child)).compaction, undefined);
	});

	for (const reverted of [null, { reserveTokens: 512, keepRecentTokens: 1000 }])
		it(`reconciles from what Durable holds: a superseded pass writes nothing, a row reverting to ${reverted === null ? "null" : "an earlier compaction"} wins`, async () => {
			// Astra's must 2 (review round 7): a pass stopped part-way left a written compaction the next pass, diffing
			// against the row it remembered, never undid.
			const t = await opened(settingsOf(null, new Map([[ROOT_CONVERSATION, { compaction: reverted }]])));
			const root = await t.durable.root(context);
			await t.settings.follow(context);
			const other = await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
			const at = (reserveTokens: number) => ({ reserveTokens, keepRecentTokens: 1000 });
			// A pass for 600 held up behind another commit, a newer row (back, and 700) published meanwhile.
			t.state.settings = settingsOf(
				null,
				new Map([
					[ROOT_CONVERSATION, { compaction: at(600) }],
					[conversationKey(other.id), { compaction: at(600) }],
				]),
			);
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const commit = t.durable.commit.bind(t.durable);
			let gate = true;
			mock.method(t.durable, "commit", async (...args: Parameters<Harness["commit"]>) => {
				if (gate) {
					gate = false;
					entered.resolve();
					await release.promise;
				}
				return commit(...args);
			});
			try {
				const following = t.settings.follow(context);
				await entered.promise;
				const back = settingsOf(
					null,
					new Map([
						[ROOT_CONVERSATION, { compaction: reverted === null ? null : { ...reverted } }],
						[conversationKey(other.id), { compaction: at(700) }],
					]),
				);
				t.state.settings = back;
				release.resolve();
				await following;
				assert.deepEqual(
					(await t.agent(root.id)).compaction,
					reverted ?? undefined,
					"the stopped pass wrote nothing",
				);
				assert.equal((await t.agent(other.id)).compaction, undefined);
				await t.settings.follow(context);
				assert.deepEqual((await t.agent(other.id)).compaction, at(700));
				// A pass that committed (600 everywhere), then the row back: the agent's 600 is what the next pass sees.
				t.state.settings = settingsOf(null, new Map([[ROOT_CONVERSATION, { compaction: at(600) }]]));
				await t.settings.follow(context);
				assert.deepEqual((await t.agent(root.id)).compaction, at(600));
				t.state.settings = back;
				await t.settings.follow(context);
				assert.deepEqual((await t.agent(root.id)).compaction, reverted ?? undefined);
			} finally {
				mock.restoreAll();
			}
		});

	it("is applied only once the pass under way committed, also for a waiter that came after it started", async () => {
		// Astra's must 1 (review round 7): a submit after the pass's first write began ran on the old model.
		const t = await opened(settingsOf(null));
		t.compose();
		const root = await t.durable.root(context);
		await root.configure({ model: { provider: "provider-1", modelId: "m1" } }, context);
		await t.settings.follow(context);
		t.state.settings = settingsOf(
			null,
			new Map([[ROOT_CONVERSATION, { model: { ...CHOICE, model: ids.model("m2") } }]]),
		);
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const commit = t.durable.commit.bind(t.durable);
		mock.method(t.durable, "commit", async (...args: Parameters<Harness["commit"]>) => {
			entered.resolve();
			await release.promise;
			return commit(...args);
		});
		try {
			const following = t.settings.follow(context);
			await entered.promise;
			let applied = false;
			const waiting = t.settings.applied(context).then(() => {
				applied = true;
			});
			await settled();
			assert.equal(applied, false);
			release.resolve();
			await following;
			await waiting;
			assert.equal((await t.agent(root.id)).model?.modelId, "m2");
		} finally {
			mock.restoreAll();
		}
	});

	it("records no agent document change for a pass with nothing to change", async () => {
		// Durable records nothing for an equal value assigned (`configure`): a pass writes only what differs.
		const compaction = { reserveTokens: 512, keepRecentTokens: 1000 };
		const entry = () => ({ model: { ...CHOICE, model: ids.model("m2") }, compaction: { ...compaction } });
		const t = await opened(settingsOf(CHOICE, new Map([[ROOT_CONVERSATION, entry()]])));
		t.compose();
		const root = await t.durable.root(context);
		await t.settings.follow(context);
		let changes = 0;
		await t.durable.observeDoc(
			AgentDoc,
			root.id,
			{
				advance: () => {
					changes++;
				},
				end: () => {},
			},
			context,
		);
		// A new row with new objects of the same choices: the entry is walked, nothing changes.
		t.state.settings = settingsOf(CHOICE, new Map([[ROOT_CONVERSATION, entry()]]));
		await t.settings.follow(context);
		assert.equal(changes, 0);
		t.state.settings = settingsOf(CHOICE, new Map([[ROOT_CONVERSATION, { ...entry(), compaction: null }]]));
		await t.settings.follow(context);
		assert.equal(changes, 1);
	});

	it("is applied, for readiness, without a model lookup while the settings and models it reconciled stay", async () => {
		// Astra's should (review round 6): every readiness check looked up each waiting choice.
		const t = await opened(settingsOf(CHOICE));
		await t.durable.root(context);
		for (let i = 0; i < 128; i++) await t.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		await t.settings.follow(context);
		let lookups = 0;
		const getModel = t.state.models.getModel.bind(t.state.models);
		mock.method(t.state.models, "getModel", (...args: Parameters<Models["getModel"]>) => {
			lookups++;
			return getModel(...args);
		});
		try {
			for (let i = 0; i < 16; i++) await t.settings.applied(context);
			assert.equal(lookups, 0);
		} finally {
			mock.restoreAll();
		}
	});

	it("is applied, for readiness, once the follower reconciled the current settings and models", async () => {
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
		// The session's choice the models don't offer doesn't hold it up; new models, not reconciled yet, do, as do new
		// settings with the same models.
		for (const change of [
			() => t.compose(),
			() => {
				t.state.settings = settingsOf(CHOICE);
			},
		]) {
			change();
			const again = t.settings.applied(context);
			let done = false;
			void again.then(() => {
				done = true;
			});
			await settled();
			assert.equal(done, false);
			await t.settings.follow(context);
			await again;
		}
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
		const conversations = new Counted(
			Array.from({ length: 512 }, (_, i) => [ids.conversation(String(i + 2)), { location: null }]),
		);
		const t = await opened({
			known: true,
			ended: false,
			main: ids.conversation("1"),
			model: null,
			location: null,
			conversations,
		});
		await t.durable.root(context);
		await t.settings.follow(context);
		reads = 0;
		t.state.settings = {
			known: true,
			ended: false,
			main: ids.conversation("1"),
			model: null,
			location: MACHINE,
			conversations,
		};
		await t.settings.follow(context);
		assert.equal(reads, 0);
	});
});

describe("the installed extensions", () => {
	// Hot swap: the settings kept the registry state of their last selection and of their last follow, so an extension
	// replaced since (a plugin's, applied anew) stayed, with that plugin's old code, until the next run or follow.
	it("keeps none the registry replaced since the last selection and follow", async () => {
		const t = await opened(settingsOf(CHOICE));
		t.compose();
		const replaced = (() => {
			const first = defineExtension({ name: "test.applied" });
			t.registry.install(first);
			return new WeakRef(first);
		})();
		assert.equal(t.settings.selection(t.registry.snapshot(), true).length, 1);
		await t.settings.follow(context);
		t.registry.install(defineExtension({ name: "test.applied" }));
		assert.ok(await collected([replaced]), "the replaced extension collected");
	});
});

describe("a conversation's location", () => {
	it("is its own, else its owner conversation's, else the session's; null: nowhere", async () => {
		const t = await opened(settingsOf(null));
		await t.durable.root(context);
		const child = await subagentOf(t.durable);
		assert.deepEqual(await t.settings.location(child, context), MACHINE);
		const own = { machine: ids.thing("this-device", Machine), folder: ids.folder("/own") };
		t.state.settings = settingsOf(null, new Map([[ROOT_CONVERSATION, { location: own }]]));
		assert.deepEqual(await t.settings.location(child, context), own);
		t.state.settings = settingsOf(null, new Map([[conversationKey(child), { location: null }]]));
		assert.equal(await t.settings.location(child, context), undefined);
		t.state.settings = null;
		assert.equal(await t.settings.location(ROOT_CONVERSATION_ID, context), undefined);
	});
});

describe("where each conversation works (`locationsOf`)", () => {
	const OWN = { machine: ids.thing("this-device", Machine), folder: ids.folder("/own") };
	const SUB = conversationKey(7 as ConversationId);

	it("is the main conversation's and each own location as the settings want them; nowhere is left out", () => {
		assert.deepEqual(locationsOf(settingsOf(null)), { [ROOT_CONVERSATION]: MACHINE });
		const own = settingsOf(null, new Map([[SUB, { location: OWN }]]));
		assert.deepEqual(locationsOf(own), { [ROOT_CONVERSATION]: MACHINE, [SUB]: OWN });
		const nowhere = settingsOf(null, new Map([[ROOT_CONVERSATION, { location: null }]]));
		assert.deepEqual(locationsOf(nowhere), {}, "a conversation working nowhere has no location");
		assert.deepEqual(locationsOf(null), {});
	});

	it("is the main conversation's the settings name: the session's location goes to it, the root keeps its own", () => {
		const forked = conversationKey(9 as ConversationId);
		assert.deepEqual(
			locationsOf({ ...settingsOf(null), main: forked }),
			{ [forked]: MACHINE },
			"the session's location goes to the main conversation the settings name",
		);
		const rootOwn = { ...settingsOf(null, new Map([[ROOT_CONVERSATION, { location: OWN }]])), main: forked };
		assert.deepEqual(locationsOf(rootOwn), { [forked]: MACHINE, [ROOT_CONVERSATION]: OWN });
	});
});

/** Lets pending microtasks and one macrotask turn run. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

/** A tool of `name` that answers nothing (the allowlist only names tools). */
const tool = (name: string) =>
	defineTool({ name, description: name, parameters: obj({}), execute: async () => ({ output: [] }) });

/** A code-mode namespace's tool of `name`, as the harness installs it: scripts call it, the model doesn't. */
const member = (name: string) => ({ ...tool(name), callers: ["tools" as const] });

describe("a subagent's tools allowlist (`tool-allowlist.ts`)", () => {
	/**
	 * The subagent tools as the subagents plugin's part gives them, behind code mode: those a subagent keeps (send,
	 * answer, list) and a main agent's one (spawn, `scope: "main"`) that never comes.
	 */
	const SUBAGENTS = defineExtension({
		name: "test.subagents",
		namespace: { name: "pi__subagents__tools", description: "Subagents." },
		tools: [
			{ ...member("pi__subagents__tools__spawn"), scope: "main" as const },
			member("pi__subagents__tools__send"),
			member("pi__subagents__tools__answer"),
			member("pi__subagents__tools__list"),
		],
	});
	/** The subagent tools a subagent given any tool keeps, sorted. */
	const SUBAGENT_TOOLS = ["pi__subagents__tools__answer", "pi__subagents__tools__list", "pi__subagents__tools__send"];
	const SPAWN = "pi__subagents__tools__spawn";

	/** The installed tools: a direct tool, a namespace's two, the subagent tools, code mode's own. */
	const install = (t: Awaited<ReturnType<typeof opened>>) => {
		t.registry.install(defineExtension({ name: "test.direct", tools: [tool("read"), tool("bash")] }));
		t.registry.install(
			defineExtension({
				name: "test.documents",
				namespace: { name: "pi__markdown_documents__document", description: "Documents." },
				tools: [
					member("pi__markdown_documents__document__read"),
					member("pi__markdown_documents__document__write"),
				],
			}),
		);
		t.registry.install(SUBAGENTS);
		t.registry.install(
			defineExtension({
				...CODEMODE,
				tools: [tool("codemode")],
				sections: [{ key: "codemode", render: () => "c" }],
			}),
		);
	};

	it("grants a namespace's tools behind code mode, never a direct tool its extension gives beside them", async () => {
		const t = await opened(settingsOf(null));
		install(t);
		// The context tools' shape: search and read behind code mode, handoff direct, in one extension.
		t.registry.install(
			defineExtension({
				name: "test.context",
				namespace: { name: "pi__context__tools", description: "Context." },
				tools: [member("pi__context__tools__search"), { ...tool("handoff"), callers: ["model" as const] }],
			}),
		);
		await t.durable.root(context);
		const sub = await subagentOf(t.durable);
		const own = (tools: string[]) => settingsOf(null, new Map([[conversationKey(sub), { tools }]]));
		// The tools the model is offered: handoff is the model's alone, never in `callable` (what scripts call).
		const offered = async () =>
			(await (await t.durable.conversation(sub, context))!.agent(context)).tools.map(({ name }) => name).sort();
		t.state.settings = own(["pi__context__tools"]);
		await t.settings.follow(context);
		assert.deepEqual(await t.enabled(sub), ["codemode", "pi__context__tools__search", ...SUBAGENT_TOOLS]);
		assert.ok(!(await offered()).includes("handoff"), "no handoff through the namespace");
		t.state.settings = own(["pi__context__tools", "handoff"]);
		await t.settings.follow(context);
		assert.ok((await offered()).includes("handoff"), "handoff by its own name");
	});

	it('never grants a tool kept to the main conversation (`scope: "main"`), its namespace named or not', async () => {
		const t = await opened(settingsOf(null));
		install(t);
		// The agent to agent tools' shape: a namespace of the main conversation's tools alone.
		t.registry.install(
			defineExtension({
				name: "test.a2a",
				namespace: { name: "pi__agent_to_agent__messages", description: "Agent to agent." },
				tools: [{ ...member("pi__agent_to_agent__messages__send"), scope: "main" as const }],
			}),
		);
		await t.durable.root(context);
		const sub = await subagentOf(t.durable);
		t.state.settings = settingsOf(
			null,
			new Map([
				[conversationKey(sub), { tools: ["pi__agent_to_agent__messages", "pi__agent_to_agent__messages__send"] }],
			]),
		);
		await t.settings.follow(context);
		assert.deepEqual(await t.enabled(sub), ["codemode", ...SUBAGENT_TOOLS], "named");
		t.state.settings = settingsOf(null, new Map([[conversationKey(sub), { tools: null }]]));
		await t.settings.follow(context);
		assert.ok(
			!(await t.enabled(sub)).includes("pi__agent_to_agent__messages__send"),
			"no allowlist: everything but the main conversation's own",
		);
	});

	it("a subagent spawned without tools never gets a main-only tool; the main conversation keeps every tool", async () => {
		const t = await opened(settingsOf(null));
		install(t);
		await t.durable.root(context);
		const sub = await subagentOf(t.durable);
		// The registry's entry as a spawn without `tools` writes it: named, no allowlist key.
		t.state.settings = settingsOf(null, new Map([[conversationKey(sub), { name: "worker" }]]));
		await t.settings.follow(context);
		assert.ok(!(await t.enabled(sub)).includes(SPAWN), "the subagent: no main-only tool");
		assert.ok((await t.enabled(sub)).includes("read"), "the subagent: every other tool");
		assert.ok((await t.enabled(ROOT_CONVERSATION_ID)).includes(SPAWN), "the main conversation: no filter");
	});

	it("enables what it names, a namespace's tools, send, answer and list with code mode; an empty one nothing; null everything but the main conversation's own", async () => {
		const t = await opened(settingsOf(null));
		install(t);
		await t.durable.root(context);
		const sub = await subagentOf(t.durable);
		const own = (tools: string[] | null) => settingsOf(null, new Map([[conversationKey(sub), { tools }]]));
		t.state.settings = own(["read", "pi__markdown_documents__document"]);
		await t.settings.follow(context);
		assert.deepEqual(
			await t.enabled(sub),
			[
				"codemode",
				"pi__markdown_documents__document__read",
				"pi__markdown_documents__document__write",
				...SUBAGENT_TOOLS,
				"read",
			],
			"the allowlist's tools, a namespace's whole, the subagent tools with code mode",
		);
		t.state.settings = own(["pi__subagents__tools"]);
		await t.settings.follow(context);
		assert.deepEqual(
			await t.enabled(sub),
			["codemode", ...SUBAGENT_TOOLS],
			"the subagent tools' namespace named: all of it but the main agent's spawn",
		);
		const sections = async () =>
			(await (await t.durable.conversation(sub, context))!.agent(context)).sections.map(({ key }) => key);
		t.state.settings = own(["read"]);
		await t.settings.follow(context);
		assert.deepEqual(
			await t.enabled(sub),
			["codemode", ...SUBAGENT_TOOLS, "read"],
			"direct tools alone: the subagent tools bring code mode",
		);
		assert.ok((await sections()).includes("codemode"), "and its section");
		t.state.settings = own([]);
		await t.settings.follow(context);
		assert.deepEqual(await t.enabled(sub), [], "none: nothing, no code mode, no messages");
		assert.ok(!(await sections()).includes("codemode"), "nor its section");
		t.state.settings = own(["pi__markdown_documents__document__read"]);
		await t.settings.follow(context);
		assert.deepEqual(
			await t.enabled(sub),
			["codemode", ...SUBAGENT_TOOLS],
			"whole namespaces only: a member's own name grants nothing",
		);
		t.state.settings = own(null);
		await t.settings.follow(context);
		const all = [
			"bash",
			"codemode",
			"pi__markdown_documents__document__read",
			"pi__markdown_documents__document__write",
			...SUBAGENT_TOOLS,
			SPAWN,
			"read",
		];
		assert.deepEqual(
			await t.enabled(sub),
			all.filter((name) => name !== SPAWN),
			"no allowlist: everything the main agent has but its own spawn",
		);
		assert.deepEqual(await t.enabled(ROOT_CONVERSATION_ID), all, "the main conversation untouched");
	});

	it("gives code mode only when named or with a namespace while the subagent tools are not installed", async () => {
		const t = await opened(settingsOf(null));
		install(t);
		// Subagents switched off where the session is: their part gives no tools, the subagents spawned before stay.
		t.registry.uninstall(SUBAGENTS);
		await t.durable.root(context);
		const sub = await subagentOf(t.durable);
		const own = (tools: string[]) => settingsOf(null, new Map([[conversationKey(sub), { tools }]]));
		const sections = async () =>
			(await (await t.durable.conversation(sub, context))!.agent(context)).sections.map(({ key }) => key);
		t.state.settings = own(["read", "codemode"]);
		await t.settings.follow(context);
		assert.deepEqual(await t.enabled(sub), ["codemode", "read"], "code mode named: with its tool");
		assert.ok((await sections()).includes("codemode"), "and its section");
		t.state.settings = own(["pi__markdown_documents__document"]);
		await t.settings.follow(context);
		assert.deepEqual(
			await t.enabled(sub),
			["codemode", "pi__markdown_documents__document__read", "pi__markdown_documents__document__write"],
			"a namespace: code mode with its tools",
		);
		t.state.settings = own(["read"]);
		await t.settings.follow(context);
		assert.deepEqual(await t.enabled(sub), ["read"], "direct tools alone: no code mode");
		assert.ok(!(await sections()).includes("codemode"), "no code mode section either");
		t.state.settings = own([]);
		await t.settings.follow(context);
		assert.deepEqual(await t.enabled(sub), [], "none: nothing, no code mode");
		assert.ok(!(await sections()).includes("codemode"), "no code mode section");
		t.state.settings = own(["pi__markdown_documents__document__read"]);
		await t.settings.follow(context);
		assert.deepEqual(await t.enabled(sub), [], "whole namespaces only: a member's own name grants nothing");
	});

	it("takes a namespace's tools installed later at the next follow", async () => {
		const t = await opened(settingsOf(null));
		install(t);
		await t.durable.root(context);
		const sub = await subagentOf(t.durable);
		t.state.settings = settingsOf(
			null,
			new Map([[conversationKey(sub), { tools: ["pi__markdown_documents__document"] }]]),
		);
		await t.settings.follow(context);
		t.registry.install(
			defineExtension({
				name: "test.documents",
				namespace: { name: "pi__markdown_documents__document", description: "Documents." },
				tools: [
					member("pi__markdown_documents__document__read"),
					member("pi__markdown_documents__document__write"),
					member("pi__markdown_documents__document__edit"),
				],
			}),
		);
		assert.ok(t.settings.allowlists(), "a change of the installed tools makes a follow while there is an allowlist");
		await t.settings.follow(context);
		assert.ok(
			(await t.enabled(sub)).includes("pi__markdown_documents__document__edit"),
			"a tool installed later in its namespace",
		);
	});
});
