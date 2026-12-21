// Prompt cache warming on a session's worker (`cache-warming.ts`), over a stand-in harness and `Models` on mocked
// timers: a response of a warming provider's request arms a refresh before its cache entry expires (5 minutes: at
// 4 min 30 s; 1 hour: at 54 min, past the half hour only while the run goes on), which repeats the request with a
// one-token cap and without its auth, adds its spend to the conversation's usage and arms the next; none for a
// provider not warming, a failed response, another plugin's request, or a prompt whose refresh never pays off; a
// refresh is no longer sent once warming is turned off, a request is in flight (also one starting while the refresh
// is prepared), the context no longer starts with the request (a reset, a compaction, an edit), the conversation idles
// where it isn't top-level or past half an hour, its entry's safe deadline passed (a late timer), or the refresh
// doesn't pay off; a refresh that fails ends the run, one in flight is aborted at the entry's end and by the
// conversation's next request; every answered refresh's spend is recorded once, in the harness it started in; the
// conversation's run ending (Durable's `onRunEnd`) ends a subagent's warming at once and makes a top-level one idle; a
// run never keeps the worker past its hour, or its half hour idle; `reconcile` ends the runs whose provider stopped warming
// or whose harness went; `close` ends every run (a refresh in flight aborted) and starts none after, telling the host
// nothing. A run keeps the worker alive while armed.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { type Api, BACKGROUND_CONTEXT as context, type Model } from "@earendil-works/pi-roam/v1";
import {
	type AssistantMessage,
	type AssistantMessageEventStream,
	CACHE_WARMING_MAX_IDLE_AGE_MS,
	type CompactionHooks,
	type ConversationId,
	createModels,
	fauxAssistantMessage,
	fauxProvider,
	type GenerationHooks,
	type Harness,
	type HookApi,
	type Message,
	type Models,
	ROOT_CONVERSATION_ID,
	type RunEnd,
	type SimpleStreamOptions,
	type Usage,
	type UsageState,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import { collected } from "../../../test/until.ts";
import { CacheWarming, type SentRequest } from "../cache-warming.ts";
import type { ModelProviderV5, ProviderId } from "../contract.ts";
import { heldProvider } from "../held-provider.ts";
import { modelsSource } from "./provider-source.ts";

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

/** `LiveDoc` as a case sets it: a run, a request in flight, compactions. */
type Live = { generation?: object; run?: object; compactions?: object[] };

/** What a case changes and reads: the stand-ins' state, the refreshes sent, the usage recorded, the busy count. */
type World = {
	warm: boolean;
	/** `LiveDoc` as the harness has it. */
	live: Live;
	/** The conversation's owner (`undefined`: top-level). */
	owner: string | undefined;
	context: readonly Message[];
	readonly refreshes: { model: Model<Api>; messages: readonly Message[]; options: SimpleStreamOptions }[];
	readonly usage: UsageState;
	busy: number;
	/** The harness the host gives now (`undefined`: closing). */
	harness: Harness | undefined;
	/** Called during the refresh's reads (after its context is read), as something changing meanwhile. */
	duringReads: () => void;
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
		duringReads: () => {},
	} as Omit<World, "warming" | "models" | "harness">;
	const tx = {
		conversation: async () => ({ owner: state.owner }),
		doc: async () => state.usage,
	};
	const harness = {
		snapshot: async () => state.live,
		commit: async (change: (t: typeof tx) => unknown) => change(tx),
		conversation: async () => ({
			agent: async () => ({ model: { provider: P, modelId: "m" } }),
			context: async () => {
				const messages = state.context;
				state.duringReads();
				return { messages };
			},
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
		harness: () => w.harness,
		models: () => w.models,
		busy: (delta) => {
			state.busy += delta;
		},
	});
	w = Object.assign(state, { warming, models, harness }) as World;
});

afterEach(() => {
	w.warming.close();
	mock.timers.reset();
});

/** The request `options` a held provider of `P` sent, answered `message`, then Durable's hook for it. */
async function answered(
	message: AssistantMessage,
	options: SimpleStreamOptions = {},
	provider = P,
	binding: SentRequest["binding"] = undefined,
): Promise<void> {
	const request: SentRequest = { provider, model: MODEL, messages: SENT, options, binding };
	w.warming.sent({ result: async () => message } as unknown as AssistantMessageEventStream, request);
	await settled();
	await responded(message);
}

/** Durable's `afterResponse` hook for `message`, in conversation `C`. */
async function responded(message: AssistantMessage): Promise<void> {
	const handlers = w.warming.hooks![0]!.handlers as Partial<GenerationHooks>;
	await handlers.afterResponse!(message, { conversationId: C, models: w.models } as unknown as HookApi, context);
}

/** Durable's `beforeRequest` hook for the conversation's next request. */
async function requested(): Promise<void> {
	const handlers = w.warming.hooks![0]!.handlers as Partial<GenerationHooks>;
	await handlers.beforeRequest!(
		{ messages: SENT },
		{ conversationId: C, models: w.models } as unknown as HookApi,
		context,
	);
}

/** An answered run's end. */
const ANSWERED: RunEnd = {
	kind: "answered",
	reason: "answer",
	taskId: 1 as never,
	first: 1 as never,
	answer: 2 as never,
	last: 2 as never,
};

/** Durable's `onRunEnd` hook for the end of the conversation's run (`end`: answered). */
async function ended(end: RunEnd = ANSWERED): Promise<void> {
	const handlers = w.warming.hooks![0]!.handlers as Partial<GenerationHooks>;
	await handlers.onRunEnd!(end, { conversationId: C, models: w.models } as never, context);
	await settled();
}

/** Makes every refresh wait until aborted (answering `aborted`), recording each one's signal. */
function stalled(): AbortSignal[] {
	const signals: AbortSignal[] = [];
	w.models.completeSimple = (async (_model: Model<Api>, _context: unknown, options: SimpleStreamOptions) => {
		signals.push(options.signal!);
		return new Promise((resolve) =>
			options.signal!.addEventListener("abort", () => resolve({ ...response("aborted"), usage: usage(500_000) })),
		);
	}) as Models["completeSimple"];
	return signals;
}

/** Makes every refresh answer `message` (counted in `refreshes`). */
function answering(message: AssistantMessage): void {
	w.models.completeSimple = (async (
		model: Model<Api>,
		context: { messages: Message[] },
		options: SimpleStreamOptions,
	) => {
		w.refreshes.push({ model, messages: context.messages, options });
		return message;
	}) as unknown as Models["completeSimple"];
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

describe("what warming keeps of Durable's hooks", () => {
	it("keeps no hook's api past its call: its agent holds every tool of the turn; a refresh goes through the host's Models", async () => {
		const message = response();
		w.warming.sent({ result: async () => message } as unknown as AssistantMessageEventStream, {
			provider: P,
			model: MODEL,
			messages: SENT,
			options: {},
			binding: undefined,
		});
		await settled();
		const handlers = w.warming.hooks![0]!.handlers as Partial<GenerationHooks>;
		// A stand-in of Durable's per-invocation runtime, holding what its agent would (the turn's tools).
		let api: HookApi | undefined = { conversationId: C, models: w.models, tools: [{}] } as unknown as HookApi;
		const ref = new WeakRef(api);
		await handlers.beforeRequest!({ messages: SENT }, api, context);
		await handlers.afterResponse!(message, api, context);
		await handlers.onRunEnd!(ANSWERED, api as never, context);
		api = undefined;
		assert.ok(await collected([ref]), "a hook's api let go once its call returned");
		assert.equal(w.busy, 1, "warmed on, idle");
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 1, "refreshed through the host's Models");
	});
});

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
	] as const) {
		it(`sends no refresh once ${why}, and the run ends`, async () => {
			await answered(response());
			change();
			await after(SHORT_DELAY);
			assert.equal(w.refreshes.length, 0, `a refresh sent although ${why}`);
			assert.equal(w.busy, 0);
		});
	}

	it("sends none for a conversation that isn't top-level (a subagent's) whose run ended, and the run ends", async () => {
		w.owner = "task";
		await answered(response());
		await ended();
		assert.equal(w.busy, 0, "a subagent's run that ended is done: nobody answers it");
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 0, "a refresh sent although it idles where it isn't top-level (a subagent's)");
	});

	it("stops idling after half an hour, letting the worker go there", async () => {
		await answered(response());
		await ended();
		// Six refreshes, the last at 27 minutes; the next would come after the half hour.
		for (let i = 0; i < 6; i++) await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 6);
		await after(CACHE_WARMING_MAX_IDLE_AGE_MS - 6 * SHORT_DELAY);
		assert.equal(w.refreshes.length, 6);
		assert.equal(w.busy, 0);
	});

	it("sends none that doesn't pay off: a small prompt while idle", async () => {
		await answered({ ...response(), usage: usage(1000) });
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 0);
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

	it("close aborts a refresh in flight and publishes nothing (the host's busy count went with its object)", async () => {
		const signals = stalled();
		await answered(response());
		await after(SHORT_DELAY);
		assert.equal(signals.length, 1, "the refresh is in flight");
		w.warming.close();
		await settled();
		assert.equal(signals[0]!.aborted, true);
		assert.equal(w.busy, 1, "nothing published at or after the close");
	});

	it("ends a run whose response came back twice: the request is read once", async () => {
		const message = response();
		await answered(message);
		assert.equal(w.busy, 1);
		await responded(message);
		assert.equal(w.busy, 0, "the second hook found no request: no run");
	});
});

describe("what a refresh costs", () => {
	it("sends none past the entry's safe deadline: a timer firing late", async () => {
		await answered(response());
		await after(301_000);
		assert.equal(w.refreshes.length, 0);
		assert.equal(w.busy, 0);
	});

	it("ends the run when a refresh fails, with no retry after the entry expired", async () => {
		answering({ ...response("error"), usage: usage(0) });
		await answered(response());
		await after(SHORT_DELAY);
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 1);
		assert.equal(w.busy, 0);
	});

	for (const reason of ["error", "aborted"] as const) {
		it(`records the spend of a refresh that answered ${reason}`, async () => {
			answering({ ...response(reason), usage: usage(500_000) });
			await answered(response());
			await after(SHORT_DELAY);
			assert.equal(w.usage.models["anthropic/m"]?.cacheRead, 500_000);
		});
	}

	it("records a refresh's spend once it answers after the run was replaced, and never in a replacing harness", async () => {
		const release = Promise.withResolvers<AssistantMessage>();
		const sent: number[] = [];
		w.models.completeSimple = (async () => {
			sent.push(Date.now());
			return release.promise;
		}) as unknown as Models["completeSimple"];
		await answered(response());
		await after(SHORT_DELAY);
		assert.equal(sent.length, 1);
		await answered(response());
		release.resolve(response());
		await settled();
		assert.equal(w.usage.models["anthropic/m"]?.cacheRead, 500_000, "recorded once, in the harness it started in");
		// A refresh answering after the harness was replaced records nothing.
		const late = Promise.withResolvers<AssistantMessage>();
		w.models.completeSimple = (async () => late.promise) as unknown as Models["completeSimple"];
		await after(SHORT_DELAY);
		w.harness = { ...w.harness } as Harness;
		late.resolve(response());
		await settled();
		assert.equal(w.usage.models["anthropic/m"]?.cacheRead, 500_000);
	});

	it("aborts a refresh still in flight at its entry's end, and ends the run", async () => {
		w.live = { run: {} };
		const signals = stalled();
		await answered(response());
		await after(SHORT_DELAY);
		assert.equal(signals.length, 1);
		assert.equal(signals[0]!.aborted, false);
		await after(300_000 - SHORT_DELAY);
		assert.equal(signals[0]!.aborted, true);
		assert.equal(w.busy, 0);
	});

	it("arms none for a prompt whose refresh doesn't pay off even while its run goes on", async () => {
		await answered({ ...response(), usage: usage(1000) });
		assert.equal(w.busy, 0);
	});
});

describe("how long a run keeps the worker", () => {
	it("an hour's entry of a conversation whose run ended: let go at once (its refresh would come past the half hour)", async () => {
		w.live = { run: {} };
		await answered(response(), { cacheRetention: "long" });
		assert.equal(w.busy, 1);
		w.live = {};
		await ended();
		assert.equal(w.busy, 0);
		await after(3_240_000);
		assert.equal(w.refreshes.length, 0);
	});

	it("a subagent's conversation stops warming as soon as its run ends: nobody answers it", async () => {
		w.owner = "task";
		w.live = { run: {} };
		await answered(response());
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 1, "warmed while its run goes on");
		w.live = {};
		await ended();
		assert.equal(w.busy, 0, "agent run settled");
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 1);
	});

	it("a top-level conversation goes idle when its run ends: warmed on until the half hour after its request", async () => {
		w.live = { run: {} };
		await answered(response());
		await after(SHORT_DELAY);
		w.live = {};
		await ended();
		assert.equal(w.busy, 1, "idle, warmed on");
		for (let i = 1; i < 6; i++) await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 6, "the last at 27 minutes");
		assert.equal(w.busy, 0, "the next would come past the half hour");
	});

	it("an hour's entry refreshed at 54 minutes arms none past the hour", async () => {
		w.live = { run: {} };
		await answered(response(), { cacheRetention: "long" });
		// At the half hour the run goes on: its timer goes on to 54 minutes.
		await after(CACHE_WARMING_MAX_IDLE_AGE_MS);
		assert.equal(w.busy, 1);
		await after(3_240_000 - CACHE_WARMING_MAX_IDLE_AGE_MS);
		assert.equal(w.refreshes.length, 1);
		assert.equal(w.busy, 0, "the next refresh would come after the hour");
	});

	it("ends at once when warming is turned off, the provider is no longer usable, or the harness goes", async () => {
		for (const change of [
			() => {
				w.warm = false;
			},
			() => {
				w.harness = undefined;
			},
		]) {
			const harness = w.harness;
			await answered(response());
			assert.equal(w.busy, 1);
			change();
			w.warming.reconcile();
			assert.equal(w.busy, 0);
			w.warm = true;
			w.harness = harness;
		}
	});
});

describe("never beside a request of its conversation", () => {
	it("the conversation's next request ends the run and aborts its refresh in flight", async () => {
		const signals = stalled();
		await answered(response());
		await after(SHORT_DELAY);
		assert.equal(signals.length, 1);
		await requested();
		assert.equal(signals[0]!.aborted, true);
		assert.equal(w.busy, 0);
	});

	for (const [why, change] of [
		[
			"a request starts",
			() => {
				w.live = { generation: {}, run: {} };
			},
		],
		[
			"warming is turned off",
			() => {
				w.warm = false;
			},
		],
	] as const) {
		it(`sends none when ${why} while the refresh is prepared`, async () => {
			await answered(response());
			w.duringReads = change;
			await after(SHORT_DELAY);
			assert.equal(w.refreshes.length, 0);
			assert.equal(w.busy, 0);
		});
	}

	it("sends none once an edit keeps a message's role and time but changes it", async () => {
		await answered(response());
		w.context = [{ role: "user", content: "changed", timestamp: 1 }];
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 0);
	});
});

describe("the conversation's run ending", () => {
	for (const reason of ["answer", "aborted", "turn_limit", "reset"] as const) {
		const end: RunEnd =
			reason === "answer" ? ANSWERED : { kind: "unanswered", reason, taskId: 1 as never, last: 2 as never };
		for (const child of [true, false]) {
			it(`${reason}, ${child ? "a subagent's" : "top-level"}: the warming ends or idles as it should`, async () => {
				if (child) w.owner = "task";
				w.live = { run: {} };
				await answered(response());
				if (reason === "reset") w.context = [];
				w.live = {};
				await ended(end);
				assert.equal(w.busy, child ? 0 : 1);
				await after(SHORT_DELAY);
				assert.equal(w.refreshes.length, child || reason === "reset" ? 0 : 1);
			});
		}
	}

	it("sees a subagent's run end when the next starts in the same commit (a queued input)", async () => {
		w.owner = "task";
		w.live = { run: {} };
		await answered(response());
		assert.equal(w.busy, 1);
		// Durable reports the end before the next run, already in `pi.live`, asks any hook.
		w.live = { run: {} };
		await ended();
		assert.equal(w.busy, 0, "ended before the next run's first request");
	});

	it("goes on streaming while the run goes on, whatever its live doc shows, until its end", async () => {
		w.live = { run: {} };
		await answered(response());
		// Seven refreshes, the last at 31.5 minutes: past the half hour, so still streaming.
		for (let i = 0; i < 7; i++) await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 7);
		assert.equal(w.busy, 1);
		await ended();
		assert.equal(w.busy, 0, "idle past the half hour: let go");
	});

	it("a later run never makes an idle one streaming again: the half hour stays its limit", async () => {
		await answered(response());
		await ended();
		w.live = { run: {} };
		for (let i = 0; i < 6; i++) await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 6);
		assert.equal(w.busy, 0, "the next would come past the half hour");
	});

	it("a second end (a later run's that sent no request) leaves an idle run as it is", async () => {
		await answered(response());
		await ended();
		await ended({ kind: "unanswered", reason: "nothing_to_answer", taskId: 3 as never, last: 2 as never });
		assert.equal(w.busy, 1);
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 1);
	});
});

describe("a run's end, whatever is under way", () => {
	it("lets the worker go at the hour though its last refresh, sent late, is still in flight", async () => {
		w.live = { run: {} };
		await answered(response());
		// Each timer 7 s late, within the 15 s margin: twelve refreshes at 277 s intervals.
		for (let i = 0; i < 12; i++) await after(277_000);
		assert.equal(w.refreshes.length, 12);
		const signals = stalled();
		await after(SHORT_DELAY);
		assert.equal(signals.length, 1);
		// The hour after the request; the entry itself would last until 3624 s.
		await after(6001);
		assert.deepEqual({ busy: w.busy, aborted: signals[0]!.aborted }, { busy: 0, aborted: true });
	});

	it("lets the worker go at the entry's end though its refresh never answers the abort, and records it once it does", async () => {
		const reply = Promise.withResolvers<AssistantMessage>();
		let signal: AbortSignal | undefined;
		w.models.completeSimple = (async (_model: Model<Api>, _context: unknown, options: SimpleStreamOptions) => {
			signal = options.signal;
			return reply.promise;
		}) as Models["completeSimple"];
		w.live = { run: {} };
		await answered(response());
		await after(SHORT_DELAY);
		await after(300_000 - SHORT_DELAY);
		assert.equal(signal!.aborted, true);
		assert.equal(w.busy, 0);
		reply.resolve(response("aborted"));
		await settled();
		assert.equal(w.usage.models["anthropic/m"]?.cacheRead, 500_000);
	});
});

describe("never beside a compaction", () => {
	it("sends none while a compaction of the conversation is under way", async () => {
		await answered(response());
		w.live = { compactions: [{ taskId: 3, attempt: 1, trigger: "manual", blocking: false }] };
		await after(SHORT_DELAY);
		assert.equal(w.refreshes.length, 0);
		assert.equal(w.busy, 0);
	});

	it("a compaction of the conversation ends its run before its summary is requested, aborting a refresh in flight", async () => {
		const signals = stalled();
		await answered(response());
		await after(SHORT_DELAY);
		const handlers = w.warming.hooks![1]!.handlers as Partial<CompactionHooks>;
		await handlers.beforeCompact!(
			{ reason: "manual", entries: [], messages: [], firstKept: "e" } as never,
			{ conversationId: C } as unknown as HookApi,
			context,
		);
		assert.equal(signals[0]!.aborted, true);
		assert.equal(w.busy, 0);
	});
});

describe("a refresh's dispatch, after its auth", () => {
	/**
	 * Refreshes through a real held provider and pi-ai's `Models`: its auth waits for `gate`, its model is `current.model`
	 * as defined at dispatch, each dispatch is recorded (its time since the start and its model's short tier).
	 */
	function throughHeldProvider(beforeCode?: () => void) {
		const gate = Promise.withResolvers<void>();
		let waiting = false;
		const dispatches: { at: number; short: number | undefined }[] = [];
		const current = { model: MODEL };
		const held = {
			thing: P,
			kind: "test.recording",
			ref: {
				info: { value: { providerName: "Recording" } },
				promptCache: { value: { retention: "short", warm: true } },
				authorize: async () => {
					waiting = true;
					await gate.promise;
					return { auth: { apiKey: "faux" } };
				},
			},
		} as unknown as InterfaceHeld<typeof ModelProviderV5>;
		const faux = fauxProvider({ provider: "recording", models: [{ id: "m" }] });
		const provider = heldProvider(held, {
			...modelsSource(() => [current.model]),
			code: async () => {
				beforeCode?.();
				return {
					...faux.provider,
					streamSimple: (model, context, options) => {
						dispatches.push({ at: Date.now() - 1_000_000, short: model.promptCache?.short });
						faux.setResponses([fauxAssistantMessage("ok")]);
						return faux.provider.streamSimple(model, context, options);
					},
				};
			},
			sent: (stream, request) => w.warming.sent(stream, request),
			dispatchable: (signal, model, bound) => w.warming.dispatchable(signal, model, bound),
		});
		const models = createModels();
		models.setProvider(provider);
		// The harness's `Models` from now on, also for a run armed before.
		w.models.completeSimple = models.completeSimple.bind(models);
		return { gate, dispatches, current, waiting: () => waiting };
	}

	for (const child of [true, false])
		it(`dispatches no refresh once the run ended during its auth (${child ? "a subagent's" : "top-level, not paying off idle"})`, async () => {
			let ended = false;
			const { gate, dispatches } = throughHeldProvider(() => {
				// The run's end comes one microtask before the provider's last check, right before its dispatch.
				queueMicrotask(() => {
					w.live = {};
					const handlers = w.warming.hooks![0]!.handlers as Partial<GenerationHooks>;
					void handlers.onRunEnd!(ANSWERED, { conversationId: C, models: w.models } as never, context);
					ended = true;
				});
			});
			if (child) w.owner = "task";
			w.live = { run: {} };
			await answered({ ...response(), usage: usage(child ? 500_000 : 50_000) });
			gate.resolve();
			await after(SHORT_DELAY);
			assert.ok(ended);
			assert.deepEqual(dispatches, []);
		});

	for (const late of [20_000, 31_000]) {
		it(`sends no refresh whose auth answered ${late / 1000} s after the timer woke (past the safe deadline)`, async () => {
			const { gate, dispatches, waiting } = throughHeldProvider();
			await answered(response());
			await after(SHORT_DELAY);
			assert.ok(waiting());
			// A slow auth; or a clock jump (a resume from sleep) with the auth ready before the timers run.
			if (late === 20_000) await after(late);
			else mock.timers.setTime(Date.now() + late);
			gate.resolve();
			await settled();
			assert.deepEqual(dispatches, []);
		});
	}

	for (const moved of [false, true]) {
		it(`${moved ? "sends no" : "sends a"} refresh of a bound request whose fresh auth goes ${moved ? "to another" : "to its"} address`, async () => {
			// A bound kind (the providers plugin's own): its auth's address may move with no new revision (a sign-in
			// again on another account, Copilot's per-credential endpoint).
			const dispatches: string[] = [];
			const held = {
				thing: P,
				kind: "pi.providers.anthropic",
				ref: {
					info: { value: { providerName: "Anthropic", status: "signedIn" } },
					promptCache: { value: { retention: "short", warm: true } },
					authorize: async () => ({
						auth: { apiKey: "k", baseUrl: moved ? "https://two.invalid" : "https://one.invalid" },
					}),
				},
			} as unknown as InterfaceHeld<typeof ModelProviderV5>;
			const faux = fauxProvider({ provider: "recording", models: [{ id: "m" }] });
			const provider = heldProvider(held, {
				...modelsSource(() => [MODEL]),
				definition: () => ({ kind: "bound" as const, model: MODEL, revision: "r1", headers: undefined }),
				code: async () => ({
					...faux.provider,
					chatApis: [MODEL.api],
					streamSimple: (model, context, options) => {
						dispatches.push(model.baseUrl);
						faux.setResponses([fauxAssistantMessage("ok")]);
						return faux.provider.streamSimple(model, context, options);
					},
				}),
				sent: (stream, request) => w.warming.sent(stream, request),
				dispatchable: (signal, model, bound) => w.warming.dispatchable(signal, model, bound),
			});
			const models = createModels();
			models.setProvider(provider);
			w.models.completeSimple = models.completeSimple.bind(models);
			await answered(response(), {}, P, { at: { revision: "r1", destination: "https://one.invalid" } });
			await after(SHORT_DELAY);
			assert.deepEqual(dispatches, moved ? [] : ["https://one.invalid"]);
		});
	}

	it("sends an on-time refresh through the held provider", async () => {
		const { gate, dispatches } = throughHeldProvider();
		await answered(response());
		gate.resolve();
		await after(SHORT_DELAY);
		assert.deepEqual(dispatches, [{ at: SHORT_DELAY, short: 300 }]);
	});

	it("sends no refresh whose model's tier was shortened during its auth, and ends the run", async () => {
		const { gate, dispatches, current, waiting } = throughHeldProvider();
		await answered(response());
		await after(SHORT_DELAY);
		assert.ok(waiting());
		current.model = { ...MODEL, promptCache: { short: 120 } };
		gate.resolve();
		await settled();
		await after(SHORT_DELAY);
		assert.deepEqual(dispatches, []);
		assert.equal(w.busy, 0);
	});

	it("sends no refresh once its model's provider dropped the tier", async () => {
		const { gate, dispatches, current } = throughHeldProvider();
		await answered(response());
		current.model = { ...MODEL, promptCache: undefined };
		gate.resolve();
		for (let i = 0; i < 6; i++) await after(SHORT_DELAY);
		assert.deepEqual(dispatches, []);
		assert.equal(w.busy, 0);
	});

	it("sends no refresh whose auth answered past the run's hour, the entry still good", async () => {
		w.live = { run: {} };
		await answered(response());
		// Each timer 7 s late: twelve refreshes at 277 s intervals.
		for (let i = 0; i < 12; i++) await after(277_000);
		assert.equal(w.refreshes.length, 12);
		const { gate, dispatches, waiting } = throughHeldProvider();
		await after(SHORT_DELAY);
		assert.ok(waiting());
		// 3601 s, before the run's end timer runs; the entry itself is safe until 3609 s.
		mock.timers.setTime(Date.now() + 7000);
		gate.resolve();
		await settled();
		assert.deepEqual(dispatches, []);
	});

	it("sends no refresh that stopped paying off when the run settled during its auth", async () => {
		const { gate, dispatches, waiting } = throughHeldProvider();
		w.live = { run: {} };
		// A prompt whose refresh pays off only while the run goes on.
		await answered({ ...response(), usage: usage(50_000) });
		await after(SHORT_DELAY);
		assert.ok(waiting());
		w.live = {};
		await ended();
		gate.resolve();
		await settled();
		assert.deepEqual(dispatches, []);
	});
});
