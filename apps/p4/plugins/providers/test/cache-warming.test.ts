// Prompt cache warming on a session's worker (`cache-warming.ts`), over a stand-in harness and `Models` on mocked
// timers: a response of a warming provider's request arms a refresh before its cache entry expires (5 minutes: at
// 4 min 30 s; 1 hour: at 54 min), which repeats the request with a one-token cap and without its auth, adds its spend
// to the conversation's usage and arms the next; none for a provider not warming, a failed response, or another
// plugin's request; a refresh is no longer sent once warming is turned off, a request is in flight, the context no
// longer starts with the request (a reset, a compaction), the conversation idles where it isn't top-level or past
// half an hour, or the refresh doesn't pay off; `close` ends every run (a refresh in flight aborted) and starts none
// after, telling the host nothing. A run keeps the worker
// alive while armed.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { type Api, BACKGROUND_CONTEXT as context, type Model } from "@earendil-works/p4/v1";
import {
	type AssistantMessage,
	type AssistantMessageEventStream,
	type ConversationId,
	type GenerationHooks,
	type Harness,
	type HookApi,
	type Message,
	type Models,
	ROOT_CONVERSATION_ID,
	type SimpleStreamOptions,
	type Usage,
	type UsageState,
} from "@earendil-works/p4/v1/worker";
import { CacheWarming, type SentRequest } from "../cache-warming.ts";
import type { ProviderId } from "../contract.ts";

/** The model provider's id, as `Models` knows it. */
const P = "P" as ProviderId;

/** A model with Anthropic's prices and prompt cache tiers (5 minutes, 1 hour). */
const MODEL = {
	id: "m",
	name: "m",
	api: "anthropic-messages",
	provider: P,
	baseUrl: "https://example.invalid",
	reasoning: false,
	input: ["text"],
	cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
	contextWindow: 1_000_000,
	maxTokens: 64_000,
	promptCache: { short: 300, long: 3600 },
} as Model<Api>;

/** The conversation: the session's main one. */
const C: ConversationId = ROOT_CONVERSATION_ID;

/** The request's messages. */
const SENT: readonly Message[] = [{ role: "user", content: "hi", timestamp: 1 }];

/** A usage of `cacheRead` tokens read from the cache (a prompt large enough for idle warming to pay off). */
function usage(cacheRead: number): Usage {
	return {
		input: 0,
		output: 1,
		cacheRead,
		cacheWrite: 0,
		totalTokens: cacheRead + 1,
		cost: { input: 0, output: 0, cacheRead: 0.15, cacheWrite: 0, total: 0.15 },
	};
}

/** A response, ended `stopReason`. */
function response(stopReason: AssistantMessage["stopReason"] = "stop"): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text: "ok" }],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "m",
		usage: usage(500_000),
		stopReason,
		timestamp: 2,
	};
}

/** What a case changes and reads: the stand-ins' state, the refreshes sent, the usage recorded, the busy count. */
type World = {
	warm: boolean;
	/** `LiveDoc` as the harness has it. */
	live: { generation?: object; run?: object };
	/** The conversation's owner (`undefined`: top-level). */
	owner: string | undefined;
	context: readonly Message[];
	readonly refreshes: { model: Model<Api>; messages: readonly Message[]; options: SimpleStreamOptions }[];
	readonly usage: UsageState;
	busy: number;
	readonly warming: CacheWarming;
	readonly models: Models;
};

let w: World;

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
	const state = {
		warm: true,
		live: {},
		owner: undefined,
		context: SENT,
		refreshes: [],
		usage: { models: {}, tools: {} },
		busy: 0,
	} as Omit<World, "warming" | "models">;
	const tx = {
		conversation: async () => ({ owner: state.owner }),
		doc: async () => state.usage,
	};
	const harness = {
		snapshot: async () => state.live,
		commit: async (change: (t: typeof tx) => unknown) => change(tx),
		conversation: async () => ({
			agent: async () => ({ model: { provider: P, modelId: "m" } }),
			context: async () => ({ messages: state.context }),
		}),
	} as unknown as Harness;
	const models = {
		completeSimple: async (model: Model<Api>, context: { messages: Message[] }, options: SimpleStreamOptions) => {
			state.refreshes.push({ model, messages: context.messages, options });
			return { ...response(), usage: usage(500_000) };
		},
	} as unknown as Models;
	const warming = new CacheWarming({
		warm: (provider) => provider === P && state.warm,
		harness: () => harness,
		busy: (delta) => {
			state.busy += delta;
		},
	});
	w = Object.assign(state, { warming, models }) as World;
});

afterEach(() => {
	w.warming.close();
	mock.timers.reset();
});

/** The request `options` a held provider of `P` sent, answered `message`, then Durable's hook for it. */
async function answered(message: AssistantMessage, options: SimpleStreamOptions = {}, provider = P): Promise<void> {
	const request: SentRequest = { provider, model: MODEL, messages: SENT, options };
	w.warming.sent({ result: async () => message } as unknown as AssistantMessageEventStream, request);
	await settled();
	await responded(message);
}

/** Durable's `afterResponse` hook for `message`, in conversation `C`. */
async function responded(message: AssistantMessage): Promise<void> {
	const handlers = w.warming.hooks![0]!.handlers as Partial<GenerationHooks>;
	await handlers.afterResponse!(message, { conversationId: C, models: w.models } as unknown as HookApi, context);
}

/** Lets the refresh's awaits run. */
async function settled(): Promise<void> {
	for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Moves the clock `ms` on and lets what came due run. */
async function after(ms: number): Promise<void> {
	mock.timers.tick(ms);
	await settled();
}

/** Five minutes' refresh delay: 90% of the lifetime (and at least ten seconds before it ends). */
const SHORT_DELAY = 270_000;

describe("warming a conversation's cache entry", () => {
	it("repeats the request before its entry expires, one token, without its auth; adds the spend; arms the next", async () => {
		await answered(response(), {
			cacheRetention: "short",
			sessionId: "s",
			apiKey: "secret",
			headers: { authorization: "secret" },
			env: { KEY: "secret" },
			signal: new AbortController().signal,
		});
		assert.equal(w.busy, 1, "an armed run keeps the worker alive");
		await after(SHORT_DELAY - 1);
		assert.equal(w.refreshes.length, 0);
		await after(1);
		assert.equal(w.refreshes.length, 1);
		const [{ model, messages, options }] = w.refreshes as [World["refreshes"][number]];
		assert.equal(model, MODEL);
		assert.deepEqual(messages, SENT);
		assert.equal(options.maxTokens, 1);
		assert.equal(options.sessionId, "s");
		assert.equal(options.cacheRetention, "short");
		for (const auth of ["apiKey", "headers", "env"] as const) {
			assert.equal(options[auth], undefined, `the refresh asks for its own auth: no ${auth} repeated`);
		}
		assert.equal(w.usage.models["anthropic/m"]?.cacheRead, 500_000, "the refresh's spend recorded");
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 2, "the next one armed");
	});

	it("refreshes an hour's entry at 54 minutes while the run is under way", async () => {
		w.live = { run: {} };
		await answered(response(), { cacheRetention: "long" });
		await after(3_240_000 - 1);
		assert.equal(w.refreshes.length, 0);
		await after(1);
		assert.equal(w.refreshes.length, 1);
	});

	it("warms nothing for a provider not warming, a failed response, or another plugin's request", async () => {
		w.warm = false;
		await answered(response());
		w.warm = true;
		await answered(response("error"));
		await responded(response());
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 0);
		assert.equal(w.busy, 0);
	});

	for (const [why, change] of [
		[
			"warming is turned off",
			() => {
				w.warm = false;
			},
		],
		[
			"a request is in flight",
			() => {
				w.live = { generation: {} };
			},
		],
		[
			"the context starts differently (a reset, a compaction)",
			() => {
				w.context = [];
			},
		],
		[
			"it idles where it isn't top-level (a subagent's)",
			() => {
				w.owner = "task";
			},
		],
	] as const) {
		it(`sends no refresh once ${why}, and the run ends`, async () => {
			await answered(response());
			change();
			await after(SHORT_DELAY);
			assert.equal(w.refreshes.length, 0, `a refresh sent although ${why}`);
			assert.equal(w.busy, 0);
		});
	}

	it("stops idling after half an hour", async () => {
		await answered(response());
		await after(30 * 60_000);
		const sent = w.refreshes.length;
		assert.ok(sent > 0);
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, sent);
		assert.equal(w.busy, 0);
	});

	it("sends none that doesn't pay off: a small prompt while idle", async () => {
		await answered({ ...response(), usage: usage(1000) });
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 0);
	});

	it("close aborts a refresh in flight without publishing to the host (its busy count is gone)", async () => {
		const signals: AbortSignal[] = [];
		w.models.completeSimple = (async (_model: Model<Api>, _context: unknown, options: SimpleStreamOptions) => {
			signals.push(options.signal!);
			return new Promise((_resolve, reject) =>
				options.signal!.addEventListener("abort", () => reject(new Error("aborted"))),
			);
		}) as Models["completeSimple"];
		await answered(response());
		await after(SHORT_DELAY);
		assert.equal(signals.length, 1, "the refresh is in flight");
		w.warming.close();
		await settled();
		assert.equal(signals[0]!.aborted, true);
		assert.equal(w.busy, 1, "nothing published at or after the close");
	});

	it("replaces the conversation's run with the next response's; close ends every run and starts none", async () => {
		await answered(response());
		await after(SHORT_DELAY / 2);
		await answered(response());
		assert.equal(w.busy, 1, "one run per conversation");
		await after(SHORT_DELAY / 2);
		assert.equal(w.refreshes.length, 0, "the first run's refresh went with it");
		w.warming.close();
		assert.equal(w.busy, 1, "close tells the host nothing: its busy count went with the worker facet's object");
		await answered(response());
		assert.equal(w.busy, 1, "a response after the close starts none");
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 0);
	});
});
