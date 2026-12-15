// Prompt cache warming on a session's worker: before the cache entry a conversation's last request wrote expires, that
// request is sent again with a one-token cap, while pi-ai's policy says it pays off. The request is remembered by its
// response because only a byte-identical prompt hits the cache; a refresh goes through the harness's current `Models`,
// so it takes the provider's auth at that moment and Use taken back refuses it. Nothing is durable: a reload or the
// worker's stop ends every run, and the next response starts warming again.
//
// Every time is counted from the entry: a request's entry is written when it is sent, and a refresh's when the refresh
// is sent, only once it answered. A refresh is sent before the entry's safe deadline (pi-ai's delay plus half the margin
// left to the entry's end, for a timer that fires late) or not at all, since a refresh past the entry's end writes the
// whole prompt again; it is aborted at the entry's end; a failed one ends the run. A warmed conversation's live doc is
// followed until its run ends there: a subagent's conversation (not top-level) stops warming then, nobody answers it; a
// top-level one goes idle. A run never keeps the worker past the hour after its request, nor past the half hour once
// idle: its timer never fires beyond either. A request of the conversation ends its run before it is sent (Durable's
// `beforeRequest`), so a refresh never overlaps it.

import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT, type Context, reportError, withCancel } from "@earendil-works/p4/v1";
import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	CACHE_WARMING_MAX_AGE_MS,
	CACHE_WARMING_MAX_IDLE_AGE_MS,
	type CacheWarmingPhase,
	type ConversationId,
	type Extension,
	evaluateCacheWarming,
	GenerationTask,
	getCacheWarmingDelayMs,
	getCacheWarmingRequestOptions,
	getPromptCacheTtlMs,
	type Harness,
	type HookApi,
	hook,
	isCacheWarmingReplayable,
	LiveDoc,
	type Message,
	type Model,
	recordUsage,
	type SimpleStreamOptions,
} from "@earendil-works/p4/v1/worker";
import { topLevel } from "@earendil-works/p4/v1/worker/harness";
import type { ProviderId } from "./contract.ts";

/**
 * A request as a held provider sent it: its model provider, its model (under the model provider's id, as `Models`
 * knows it), its messages and its options (with the auth `Models` laid over them).
 */
export type SentRequest = {
	readonly provider: ProviderId;
	readonly model: Model<Api>;
	readonly messages: readonly Message[];
	readonly options: SimpleStreamOptions | undefined;
};

/** What warming reads and does outside itself; the worker facet binds it to the held providers and the harness. */
export type WarmingHost = {
	/** Whether model provider `provider` is held with Use and its `promptCache.warm` is on now. */
	warm(provider: ProviderId): boolean;
	/** The session's Durable harness (`undefined`: not open, or closing). */
	harness(): Harness | undefined;
	/** Counts the conversations being warmed: a count keeps the worker alive. */
	busy(delta: number): void;
};

/** A request remembered until Durable's hook reads its response: the request, and when it was sent. */
type Sent = { readonly request: SentRequest; readonly at: number };

/** One conversation's warming: the request it repeats, its entry's times, and its timer. */
type Run = {
	readonly conversationId: ConversationId;
	readonly request: SentRequest;
	/** The harness the request was answered in: its spend is recorded there, and a refresh is sent only while it is. */
	readonly harness: Harness;
	/** The request's prompt size, as the provider reported it. */
	readonly promptTokens: number;
	readonly ttlMs: number;
	readonly delayMs: number;
	/** When the request was sent: the run's hour (half hour once idle) counts from here. */
	readonly startedAt: number;
	/** When the cache entry was last written: the request's send, then each answered refresh's. */
	entryAt: number;
	/**
	 * `streaming` until the conversation's run is seen to end (its live doc followed meanwhile), then `idle`: the half
	 * hour after the request is its limit from then on.
	 */
	phase: CacheWarmingPhase;
	/** The follow of the conversation's live doc: cancelled when the run ends. */
	readonly follow: { readonly context: Context; readonly cancel: () => void };
	/** Aborts the refresh in flight; aborted once the run ends. */
	readonly controller: AbortController;
	timer?: ReturnType<typeof setTimeout>;
};

/**
 * The prompt cache warming of a session's worker: one run per conversation, started by each response of a warming
 * provider (`hooks`), replaced by the next and ended by its conversation's next request; each refresh asks again
 * whether it is wanted. An armed run keeps the worker alive (`WarmingHost.busy`). See the file's head.
 */
export class CacheWarming {
	readonly #host: WarmingHost;
	readonly #requests = new WeakMap<AssistantMessage, Sent>();
	readonly #runs = new Map<ConversationId, Run>();
	/**
	 * The newest hook call's `HookApi`, whose `models` reads the harness's current `Models` at each access: one for the
	 * worker, so no run keeps a finished task's for its hour.
	 */
	#api: HookApi | undefined;
	#closed = false;
	/** Durable's hooks: each response starts its run, each request ends the one before (one array for every give). */
	readonly hooks: Extension["hooks"];

	/** Warming bound to `host`. */
	constructor(host: WarmingHost) {
		this.#host = host;
		this.hooks = [
			hook(GenerationTask, {
				// Durable marked `pi.live.generation` before this: a refresh starting from here on sees it.
				beforeRequest: (_request, api) => {
					this.#api = api;
					this.#end(api.conversationId);
					return undefined;
				},
				afterResponse: (message, api) => {
					this.#api = api;
					this.#start(api.conversationId, message);
				},
			}),
		];
	}

	/**
	 * Remembers `request` by `stream`'s response: told before Durable reads the response, so its hook finds it. Kept
	 * without the request's own signal, telemetry and payload hook (a host whose payload hooks rewrite the request gets
	 * no hits from a refresh), and without its auth (a refresh asks for its own).
	 */
	sent(stream: AssistantMessageEventStream, request: SentRequest): void {
		const at = Date.now();
		const {
			signal: _signal,
			telemetry: _telemetry,
			onPayload: _onPayload,
			apiKey: _apiKey,
			headers: _headers,
			env: _env,
			...options
		} = request.options ?? {};
		const kept = { request: { ...request, options }, at };
		void stream.result().then((message) => this.#requests.set(message, kept));
	}

	/**
	 * Ends the runs whose provider no longer warms (its setting turned off, Use taken back) or whose harness is no longer
	 * the session's open one (closing, replaced): told by the worker facet at each such change.
	 */
	reconcile(): void {
		const harness = this.#host.harness();
		for (const run of [...this.#runs.values()]) {
			if (run.harness !== harness || !this.#host.warm(run.request.provider)) this.#stop(run);
		}
	}

	/**
	 * Ends every run, and starts none from then on (the worker facet's object ends: a reload, the worker's stop). The
	 * host is told nothing: its busy count went with the object, and publishing to it would throw.
	 */
	close(): void {
		this.#closed = true;
		for (const run of this.#runs.values()) end(run);
		this.#runs.clear();
	}

	/** Warms the cache entry of `message`'s request in its conversation, replacing the run before. */
	#start(conversationId: ConversationId, message: AssistantMessage): void {
		this.#end(conversationId);
		const sent = this.#requests.get(message);
		// Read once: the entry would keep the request's messages for as long as the response lives.
		this.#requests.delete(message);
		// Another plugin's provider sent it, or it failed or was aborted: nothing to warm.
		if (sent === undefined || message.stopReason === "error" || message.stopReason === "aborted") return;
		// A response of a request under way when the object ended (its successor warms the next).
		if (this.#closed) return;
		const { request, at } = sent;
		const harness = this.#host.harness();
		if (harness === undefined || !this.#host.warm(request.provider)) return;
		if (!isCacheWarmingReplayable(request.model, request.options)) return;
		const ttlMs = getPromptCacheTtlMs(request.model, request.options);
		const delayMs = ttlMs === undefined ? undefined : getCacheWarmingDelayMs(ttlMs);
		if (ttlMs === undefined || delayMs === undefined) return;
		const { input, cacheRead, cacheWrite } = message.usage;
		const promptTokens = input + cacheRead + cacheWrite;
		// Not even while its run goes on (every request expected) does a refresh pay off: none ever will.
		if (evaluateCacheWarming(request.model, promptTokens, "streaming").action !== "warm") return;
		const run: Run = {
			conversationId,
			request,
			harness,
			promptTokens,
			ttlMs,
			delayMs,
			startedAt: at,
			entryAt: at,
			phase: "streaming",
			follow: withCancel(BACKGROUND_CONTEXT),
			controller: new AbortController(),
		};
		this.#runs.set(conversationId, run);
		this.#host.busy(1);
		this.#arm(run);
		void this.#follow(run);
	}

	/**
	 * Follows `run`'s conversation's live doc until its run ends there (`pi.live.run` gone), then settles `run`; a
	 * follow that can't be made ends `run` (its limit couldn't be kept).
	 */
	async #follow(run: Run): Promise<void> {
		try {
			const watch = await run.harness.watchDoc(LiveDoc, run.conversationId, run.follow.context);
			if (!this.#current(run)) return;
			if (watch?.value.run === undefined) return await this.#settled(run);
			watch.start(async (call) => {
				if (call.kind === "value" && call.value.run === undefined) {
					run.follow.cancel();
					await this.#settled(run);
				}
			});
		} catch (error) {
			if (run.follow.context.abortSignal?.aborted !== true && this.#host.harness() === run.harness)
				reportError("providers: following a warmed conversation", error, BACKGROUND_CONTEXT);
			this.#stop(run);
		}
	}

	/**
	 * `run`'s conversation's run ended: a conversation that isn't top-level (a subagent's) is done, nobody answers it,
	 * so its warming ends at once; a top-level one goes idle, its limit the half hour after its request, ending now when
	 * its next refresh would come after that.
	 */
	async #settled(run: Run): Promise<void> {
		const top = await topLevel(
			{ commit: run.harness.commit.bind(run.harness), conversationId: run.conversationId },
			BACKGROUND_CONTEXT,
		);
		if (!this.#current(run)) return;
		run.phase = "idle";
		if (!top || run.entryAt + run.delayMs > run.startedAt + CACHE_WARMING_MAX_IDLE_AGE_MS) this.#stop(run);
	}

	/**
	 * Arms `run`'s timer for its next refresh, at its delay after the entry was written; ends it when that is past its
	 * phase's limit (the hour after its request, the half hour once idle).
	 */
	#arm(run: Run): void {
		const refreshAt = run.entryAt + run.delayMs;
		const limit = run.phase === "idle" ? CACHE_WARMING_MAX_IDLE_AGE_MS : CACHE_WARMING_MAX_AGE_MS;
		if (refreshAt > run.startedAt + limit) {
			this.#stop(run);
			return;
		}
		run.timer = setTimeout(() => void this.#wake(run), Math.max(0, refreshAt - Date.now()));
	}

	/** `run`'s refresh is due. Any failure ends the run: nothing arms again after one. */
	async #wake(run: Run): Promise<void> {
		try {
			await this.#refresh(run);
		} catch (error) {
			// A harness closing refuses its reads: that ends the run, no failure.
			if (this.#host.harness() === run.harness)
				reportError("providers: a prompt cache refresh", error, BACKGROUND_CONTEXT);
			this.#stop(run);
		}
	}

	/** Sends `run`'s refresh when it is still wanted, records what it cost, and arms the next once it answered. */
	async #refresh(run: Run): Promise<void> {
		const phase = await this.#phase(run);
		if (!this.#current(run)) return;
		// After the reads: what changed meanwhile counts, and nothing is awaited between these checks and the send.
		if (phase === undefined || !this.#wanted(run, phase)) {
			this.#stop(run);
			return;
		}
		const sentAt = Date.now();
		// Past the entry's end the refresh would be a full write: aborted then, which also bounds a stalled request.
		const expiry = setTimeout(() => run.controller.abort(), run.entryAt + run.ttlMs - sentAt);
		let message: AssistantMessage | undefined;
		try {
			const { model, messages, options } = run.request;
			const models = this.#api?.models;
			message = await models?.completeSimple(
				model,
				{ messages: [...messages] },
				getCacheWarmingRequestOptions(options ?? {}, run.controller.signal),
			);
		} catch (error) {
			if (!run.controller.signal.aborted)
				reportError("providers: a prompt cache refresh", error, BACKGROUND_CONTEXT);
		} finally {
			clearTimeout(expiry);
		}
		// What the provider answered was charged, also an error, an abort or an answer after the run ended.
		if (message !== undefined) await this.#record(run, message);
		if (!this.#current(run)) return;
		// A refresh that didn't answer may have left the entry to expire: no retry, the next response warms again.
		if (message === undefined || message.stopReason === "error" || message.stopReason === "aborted") {
			this.#stop(run);
			return;
		}
		run.entryAt = sentAt;
		this.#arm(run);
	}

	/**
	 * Whether `run`'s refresh is wanted now, in `phase`: before the entry's safe deadline, within its phase's age, paying
	 * off, its provider warming and its harness still the session's.
	 */
	#wanted(run: Run, phase: CacheWarmingPhase): boolean {
		const now = Date.now();
		// Half the margin pi-ai leaves before the entry's end is for a late timer and the send; past it, none is sent.
		const safeUntil = run.entryAt + run.delayMs + Math.floor((run.ttlMs - run.delayMs) / 2);
		const maxAge = phase === "idle" ? CACHE_WARMING_MAX_IDLE_AGE_MS : CACHE_WARMING_MAX_AGE_MS;
		return (
			now <= safeUntil &&
			now <= run.startedAt + maxAge &&
			evaluateCacheWarming(run.request.model, run.promptTokens, phase).action === "warm" &&
			this.#host.warm(run.request.provider) &&
			this.#host.harness() === run.harness
		);
	}

	/**
	 * `streaming` while the conversation's run is under way, `idle` after it in a top-level conversation; `undefined`
	 * when warming it is pointless: another model, a context that no longer starts with the request's messages (a reset,
	 * a compaction, an edit), an idle conversation that isn't top-level (a subagent's work is usually done), or a request
	 * of it in flight, backing off or being polled. The live state is read last, so a request that starts while the
	 * others are read is seen.
	 */
	async #phase({ harness, conversationId, request }: Run): Promise<CacheWarmingPhase | undefined> {
		const context = BACKGROUND_CONTEXT;
		const conversation = await harness.conversation(conversationId, context);
		if (conversation === undefined) return undefined;
		const { model } = await conversation.agent(context);
		if (model?.provider !== request.provider || model.modelId !== request.model.id) return undefined;
		const current = (await conversation.context(context)).messages;
		if (!startsWith(current, request.messages)) return undefined;
		const top = await topLevel({ commit: harness.commit.bind(harness), conversationId }, context);
		const live = await harness.snapshot(LiveDoc, conversationId, context);
		if (live?.generation !== undefined) return undefined;
		if (live?.run !== undefined) return "streaming";
		return top ? "idle" : undefined;
	}

	/**
	 * Adds a refresh's spend to the conversation's usage, as Durable records a response's, in the harness the run
	 * started in while it is the session's (a closed or replaced one records nothing).
	 */
	async #record(run: Run, { provider, model, usage }: AssistantMessage): Promise<void> {
		if (this.#host.harness() !== run.harness) return;
		try {
			await run.harness.commit(
				(tx) => recordUsage(tx, run.conversationId, "models", `${provider}/${model}`, usage),
				BACKGROUND_CONTEXT,
			);
		} catch (error) {
			reportError("providers: recording a prompt cache refresh's spend", error, BACKGROUND_CONTEXT);
		}
	}

	/** Whether `run` is still its conversation's. */
	#current(run: Run): boolean {
		return this.#runs.get(run.conversationId) === run;
	}

	/** Ends the conversation's run, if any. */
	#end(conversationId: ConversationId): void {
		const run = this.#runs.get(conversationId);
		if (run !== undefined) this.#stop(run);
	}

	/** Ends `run` (its timer cleared, a refresh in flight aborted) and stops counting it. */
	#stop(run: Run): void {
		if (!this.#current(run)) return;
		this.#runs.delete(run.conversationId);
		end(run);
		this.#host.busy(-1);
	}
}

/** Ends `run`: its timer cleared, a refresh in flight aborted. */
function end(run: Run): void {
	clearTimeout(run.timer);
	run.controller.abort();
	run.follow.cancel();
}

/** Whether `current` starts with `sent`, message by message (an edit keeping a message's role and time is a change). */
function startsWith(current: readonly Message[], sent: readonly Message[]): boolean {
	return current.length >= sent.length && sent.every((message, at) => isDeepStrictEqual(current[at], message));
}
