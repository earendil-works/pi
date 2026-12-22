// Prompt cache warming on a real Durable harness (`cache-warming.ts` with `held-provider.ts`, MemoryStorage, a faux
// provider on mocked timers): a refresh never overlaps the conversation's compaction, whose summary is a request of the
// same model (a manual one, and an automatic blocking one before a queued follow-up); and a run that ends as the next
// starts in the same commit (a queued follow-up) is seen to end. A turn, its refresh and a compaction go out at the
// level the model has for the one saved, which stays as saved.

import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { type Api, BACKGROUND_CONTEXT as context, type Model } from "@earendil-works/pi-roam/v1";
import {
	createModels,
	createRegistry,
	defineExtension,
	fauxAssistantMessage,
	fauxProvider,
	Harness,
	LiveDoc,
	MemoryStorage,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import { CacheWarming } from "../cache-warming.ts";
import type { ModelProvider, ProviderId } from "../contract.ts";
import { heldProvider } from "../held-provider.ts";
import { modelsSource } from "./provider-source.ts";

/** What a case opens: the harness, its warming and the requests the model got, each as `answer`, `summarize` or `warm`. */
type World = {
	readonly harness: Harness;
	readonly warming: CacheWarming;
	readonly calls: string[];
	/** The thinking level each request went out at (`undefined`: none). */
	readonly levels: (string | undefined)[];
	busy(): number;
	/** Resolves once a refresh was sent. */
	readonly refreshed: Promise<void>;
	/** Resolves once the summary's request started; it answers once `release` is called. */
	readonly summarizing: Promise<void>;
	release(): void;
};

let opened: World | undefined;

afterEach(async () => {
	opened?.release();
	opened?.warming.close();
	await opened?.harness.close(context);
	opened = undefined;
	mock.timers.reset();
});

/**
 * A harness on a faux model with prompt cache entries of `short` seconds, prices at which warming pays off, compaction
 * settings `compaction`, and warming installed; the first request waits for `first` when given; the model reasons, at
 * `thinkingLevelMap`'s levels, when given.
 */
async function open(
	short: number,
	compaction: Record<string, unknown>,
	first?: { readonly started: PromiseWithResolvers<void>; readonly gate: Promise<void> },
	thinkingLevelMap?: Model<Api>["thinkingLevelMap"],
): Promise<World> {
	mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
	let harness: Harness | undefined;
	let busy = 0;
	const warming = new CacheWarming({
		warm: () => true,
		harness: () => harness,
		models: () => models,
		busy: (delta) => {
			busy += delta;
		},
	});
	const summary = Promise.withResolvers<void>();
	const summarizing = Promise.withResolvers<void>();
	const refreshed = Promise.withResolvers<void>();
	const calls: string[] = [];
	const levels: (string | undefined)[] = [];
	const cost = { input: 80_000, output: 1000, cacheRead: 1000, cacheWrite: 100_000 };
	const faux = fauxProvider({ models: [{ id: "m", contextWindow: 128_000, maxTokens: 4000, cost }] });
	faux.setResponses(
		Array.from(
			{ length: 6 },
			() =>
				async (
					_context: unknown,
					options?: { cacheRetention?: string; maxTokens?: number; reasoning?: string },
				) => {
					const kind =
						options?.cacheRetention === "none" ? "summarize" : options?.maxTokens === 1 ? "warm" : "answer";
					calls.push(kind);
					levels.push(options?.reasoning);
					if (kind === "warm") refreshed.resolve();
					if (kind === "summarize") {
						summarizing.resolve();
						await summary.promise;
					}
					if (calls.length === 1 && first !== undefined) {
						first.started.resolve();
						await first.gate;
					}
					return fauxAssistantMessage("a detailed answer to the question");
				},
		),
	);
	const model = {
		...faux.getModel(),
		provider: "P",
		promptCache: { short },
		...(thinkingLevelMap === undefined ? {} : { reasoning: true, thinkingLevelMap }),
	};
	const held = {
		thing: "P",
		kind: "test.recording",
		ref: {
			info: { value: { providerName: "Recording" } },
			promptCache: { value: { retention: "short", warm: true } },
			authorize: async () => ({ auth: { apiKey: "faux" } }),
		},
	} as unknown as InterfaceHeld<typeof ModelProvider>;
	const provider = heldProvider(held, {
		...modelsSource(() => [model]),
		code: async () => faux.provider,
		sent: (stream, request) => warming.sent(stream, request),
		dispatchable: (signal, model, bound) => warming.dispatchable(signal, model, bound),
	});
	const models = createModels();
	models.setProvider(provider);
	const registry = createRegistry();
	registry.install(defineExtension({ name: "cache", hooks: warming.hooks }));
	harness = await Harness.open(new MemoryStorage(), { models, registry, settings: { compaction } }, context);
	opened = {
		harness,
		warming,
		calls,
		levels,
		busy: () => busy,
		refreshed: refreshed.promise,
		summarizing: summarizing.promise,
		release: summary.resolve,
	};
	return opened;
}

/** Lets what came due run. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

const P = "P" as ProviderId;

describe("warming beside a compaction, on a real harness", () => {
	it("sends no refresh while a manual compaction's summary is requested", async () => {
		const w = await open(300, { keepRecentTokens: 1 });
		const root = await w.harness.root(context, { agent: { model: { provider: P, modelId: "m" } } });
		for (const content of ["first question", "second question"]) {
			assert.equal((await (await root.submit({ type: "input", content }, context)).wait(context)).status, "done");
		}
		assert.equal(w.busy(), 1);
		await root.compact(undefined, context);
		await w.summarizing;
		mock.timers.tick(270_000);
		await turn();
		assert.ok((await w.harness.snapshot(LiveDoc, root.id, context))?.compactions?.length);
		assert.deepEqual(w.calls, ["answer", "answer", "summarize"]);
		assert.equal(w.busy(), 0);
	});

	for (const short of [300, 3600]) {
		it(`sends no refresh while an automatic blocking compaction runs before a queued follow-up (${short} s entries)`, async () => {
			const first = { started: Promise.withResolvers<void>(), gate: Promise.withResolvers<void>() };
			const w = await open(
				short,
				{ keepRecentTokens: 1, reserveTokens: 127_999, enabled: true },
				{ started: first.started, gate: first.gate.promise },
			);
			const root = await w.harness.root(context, { agent: { model: { provider: P, modelId: "m" } } });
			const input = await root.submit({ type: "input", content: "first question" }, context);
			await first.started.promise;
			await root.submit({ type: "input", content: "second question", whenBusy: "followUp" }, context);
			first.gate.resolve();
			assert.equal((await input.wait(context)).status, "done");
			await w.summarizing;
			// The first run ended as the follow-up's began, in one commit: its warming ended with it.
			assert.equal(w.busy(), 0);
			mock.timers.tick(270_000);
			await turn();
			assert.deepEqual(w.calls, ["answer", "summarize"]);
		});
	}
});

// #13464
describe("the thinking level saved on a conversation its model lacks", () => {
	const DEEPSEEK = { off: null, minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" };
	for (const [saved, sent] of [
		["medium", "high"],
		["off", "low"],
	] as const)
		it(`${saved}: a turn, its refresh and a compaction go out at ${sent}, and it stays saved`, async () => {
			const w = await open(300, { keepRecentTokens: 1 }, undefined, DEEPSEEK);
			const root = await w.harness.root(context, {
				agent: { model: { provider: P, modelId: "m" }, thinkingLevel: saved },
			});
			for (const content of ["first question", "second question"])
				assert.equal((await (await root.submit({ type: "input", content }, context)).wait(context)).status, "done");
			mock.timers.tick(270_000);
			await w.refreshed;
			await root.compact(undefined, context);
			await w.summarizing;
			assert.deepEqual(w.calls, ["answer", "answer", "warm", "summarize"]);
			assert.deepEqual(w.levels, [sent, sent, sent, sent]);
			assert.equal((await root.agent(context)).thinkingLevel, saved);
		});
});
